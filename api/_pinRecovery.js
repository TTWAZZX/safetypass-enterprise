import {
  getAuthPinPepper, getSupabaseServiceConfig, isRateLimited, requireAdminUser, serviceRpc,
} from './_auth.js';
import { activateTemporaryPin } from './_adminPinReset.js';
import { renderPinResetNotice } from './_pinResetEmail.js';
import { emailLayout, MAIN_SYSTEM_LOGIN_URL, sendExternalRegistrationEmail } from './_externalRegistrationEmail.js';
import { pushLineNotification } from './_lineClient.js';
import { emailStatus, lineStatus, recordNotificationAudit } from './_notificationAudit.js';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validEmail = value => typeof value === 'string' && value.length <= 254
  && /^[a-z0-9_+.-]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i.test(value)
  && !/@safetypass\.com$/i.test(value) && !value.includes('..');

export function pinReviewNotices(requestId) {
  if (!uuid.test(requestId)) throw new Error('Invalid request reference');
  const url = new URL(MAIN_SYSTEM_LOGIN_URL);
  if (url.protocol !== 'https:') throw new Error('HTTPS required');
  url.searchParams.set('pinRequest', requestId);
  const title = 'คำขอรีเซต PIN #' + requestId.slice(0, 8).toUpperCase();
  const intro = 'กรุณาเข้าสู่ระบบด้วยบัญชีแอดมิน ตรวจสอบตัวตนผู้ขอและยืนยันอีเมลก่อนอนุมัติ คำขอมีอายุ 24 ชั่วโมง';
  const label = 'ตรวจสอบและอนุมัติ';
  return {
    email: {
      subject: '[TSH CTR GatePass] ' + title,
      text: title + '\n' + intro + '\n' + url.href,
      html: emailLayout({
        eyebrow: 'TSH CTR GatePass', title, intro,
        body: '<p>หลังอนุมัติ ระบบจะส่งผลให้ผู้ขอทางอีเมล และ PIN ชั่วคราวจะใช้ได้ 30 นาที</p>',
        action: { label, url: url.href },
      }),
    },
    line: {
      type: 'flex', altText: title,
      contents: {
        type: 'bubble',
        header: { type: 'box', layout: 'vertical', backgroundColor: '#102141', contents: [
          { type: 'text', text: 'TSH CTR GatePass', size: 'sm', color: '#93C5FD', weight: 'bold' },
          { type: 'text', text: title, size: 'lg', color: '#FFFFFF', weight: 'bold', wrap: true, margin: 'md' },
        ] },
        body: { type: 'box', layout: 'vertical', contents: [
          { type: 'text', text: intro, color: '#334155', wrap: true, size: 'sm' },
        ] },
        footer: { type: 'box', layout: 'vertical', contents: [
          { type: 'button', style: 'primary', color: '#1D4ED8', action: { type: 'uri', label, uri: url.href } },
        ] },
      },
    },
  };
}

async function notifyAdmins({ id, recipients }) {
  const emailEvent = { channel: 'EMAIL', flow: 'PIN_REQUEST', audience: 'ADMIN', request_id: id };
  const lineEvent = { channel: 'LINE', flow: 'PIN_REQUEST', audience: 'GROUP', request_id: id };
  let notices;
  try {
    notices = pinReviewNotices(id);
  } catch (error) {
    await recordNotificationAudit([{ ...emailEvent, status: 'FAILED' }, { ...lineEvent, status: 'FAILED' }]);
    throw error;
  }
  const { email, line } = notices;
  const accessToken = process.env.LINE_ACCESS_TOKEN?.trim();
  const group = process.env.LINE_GROUP_ID?.trim();
  const deliveries = await Promise.allSettled([
    ...recipients.map(to => sendExternalRegistrationEmail({ to, ...email })),
    ...(accessToken && group ? [pushLineNotification({
      accessToken, destinations: [{ kind: 'group', id: group }], flow: 'pin-request', message: line,
      fetchImpl: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(8000) }),
    })] : []),
  ]);
  const events = deliveries.slice(0, recipients.length).map(result => ({
    ...emailEvent, status: emailStatus(result.value, result.reason),
  }));
  if (!recipients.length) events.push({ ...emailEvent, status: 'FAILED' });
  const push = deliveries[recipients.length];
  events.push({ ...lineEvent, status: push ? lineStatus(push.value?.[0]) : 'FAILED' });
  if (events.some(event => event.status !== 'SUCCESS')) console.error('Incomplete PIN request notification', id);
  await recordNotificationAudit(events);
}

export async function handlePinRequest(req, res) {
  const { nationalId } = req.body;
  const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
  if (typeof nationalId !== 'string' || !/^\d{13}$/.test(nationalId) || !validEmail(email)
      || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')
      || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
    return res.status(400).json({ ok: false });
  }
  try {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (await isRateLimited(`pin-request:${ip}`, 5000)) return res.status(429).json({ ok: false });
    const request = await serviceRpc(getSupabaseServiceConfig(), 'service_request_pin_reset', {
      national_id_param: nationalId, email_param: email,
    });
    if (request) await notifyAdmins(request).catch(() => console.error('PIN request notification unavailable'));
    return res.status(202).json({ ok: true });
  } catch {
    return res.status(503).json({ ok: false });
  }
}

async function sendResult(config, params, flow) {
  const payload = await serviceRpc(config, 'service_pin_result_mail', { ...params, delivered_param: false });
  // No lease means no delivery attempt (e.g. a duplicate click).
  if (!payload) return false;
  let delivery;
  let failure;
  try {
    if (!validEmail(payload.email) || !(Date.parse(payload.expires_at) > Date.now())) return false;
    delivery = await sendExternalRegistrationEmail({
      to: payload.email, ...renderPinResetNotice({ expiresAt: payload.expires_at }),
    });
    if (delivery.accepted?.length !== 1) return false;
    const result = await serviceRpc(config, 'service_pin_result_mail', { ...params, delivered_param: true });
    return result?.sent === true;
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    // Capture SMTP acceptance independently from the confirmation write above.
    await recordNotificationAudit([{
      channel: 'EMAIL', flow, audience: 'APPLICANT', status: emailStatus(delivery, failure),
      actor_id: params.actor_id_param, request_id: params.request_id_param,
    }]);
  }
}

export async function handlePinReview(req, res) {
  const auth = await requireAdminUser(req, res);
  if (!auth) return;
  const { action, requestId, identityVerified } = req.body;
  try {
    const config = getSupabaseServiceConfig();
    if (action === 'list-pin-requests') {
      const requests = await serviceRpc(config, 'service_list_pin_requests', { actor_id_param: auth.user.id });
      if (!Array.isArray(requests)) throw new Error('Request list unavailable');
      return res.status(200).json({ requests });
    }
    const approve = action === 'approve-pin-request';
    if (typeof requestId !== 'string' || !uuid.test(requestId) || (approve && identityVerified !== true)) {
      return res.status(400).json({ ok: false });
    }
    const params = { actor_id_param: auth.user.id, request_id_param: requestId };
    if (action === 'resend-pin-result') {
      const emailSent = await sendResult(config, params, 'PIN_RESEND');
      return res.status(emailSent ? 200 : 409).json({ ok: emailSent, emailSent });
    }
    const pepper = approve ? getAuthPinPepper() : null;
    const decision = await serviceRpc(config, 'service_review_pin_request', { ...params, approve_param: approve });
    if (!decision) return res.status(409).json({ ok: false });
    if (!approve) return res.status(200).json({ ok: true });
    if (decision.state !== 'PROCESSING' || !decision.user_id) throw new Error('Invalid request state');
    const expiresAt = await activateTemporaryPin(config, pepper, auth.user.id, decision.user_id, decision.identity);
    const emailSent = await sendResult(config, params, 'PIN_RESULT').catch(() => false);
    return res.status(200).json({ ok: true, expiresAt, emailSent });
  } catch {
    return res.status(503).json({ ok: false });
  }
}
