import { getSupabaseServiceConfig } from './_auth.js';

const flows = new Set([
  'PIN_REQUEST', 'PIN_RESULT', 'PIN_RESEND', 'REGISTRATION_TEST',
  'INDUCTION', 'WORK_PERMIT', 'SUPPLIER_OUTSOURCE', 'ADMIN_NOTICE', 'ADMIN_SUPPLIER',
]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Record just the transport outcome. Never forward message bodies, addresses,
// provider responses, tokens, or arbitrary fields supplied by a client.
export async function recordNotificationAudit(events) {
  try {
    const batch = new Map();
    for (const event of events) {
      const { channel, audience, flow, status } = event;
      if (!flows.has(flow) || !['EMAIL', 'LINE'].includes(channel)
          || !['ADMIN', 'APPLICANT', 'GROUP', 'DIRECT', 'USER'].includes(audience)
          || !['SUCCESS', 'FAILED', 'UNKNOWN'].includes(status)) continue;
      const safe = { channel, audience, flow, status };
      for (const key of ['actor_id', 'user_id', 'request_id']) {
        if (typeof event[key] === 'string' && uuid.test(event[key])) safe[key] = event[key];
      }
      const key = JSON.stringify(safe);
      if (batch.has(key)) batch.get(key).count += 1;
      else batch.set(key, { ...safe, count: 1 });
    }
    if (!batch.size) return;
    const { url, serviceKey } = getSupabaseServiceConfig();
    const response = await fetch(url + '/rest/v1/rpc/service_record_notification_audit', {
      method: 'POST',
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ events_param: [...batch.values()] }),
      redirect: 'error',
      signal: AbortSignal.timeout(1500),
    });
    if (!response.ok) throw new Error();
  } catch {
    // A failed history write must never cause the notification to be resent.
    console.error('Notification audit unavailable');
  }
}

export function emailStatus(delivery, error) {
  if (delivery?.accepted?.length === 1) return 'SUCCESS';
  // A dropped connection after SMTP DATA can leave acceptance uncertain.
  if (['ETIMEDOUT', 'ECONNRESET', 'ESOCKET'].includes(error?.code)) return 'UNKNOWN';
  return 'FAILED';
}

export function lineStatus(result) {
  if (result?.ok) return 'SUCCESS';
  return result?.status == null ? 'UNKNOWN' : 'FAILED';
}

export function recordLineAudit(flow, userId, results) {
  const base = { channel: 'LINE', flow, actor_id: userId, user_id: userId };
  const events = (results || []).map(result => ({
    ...base, audience: result.kind.toUpperCase(), status: lineStatus(result),
  }));
  if (flow === 'ADMIN_NOTICE' || flow === 'ADMIN_SUPPLIER') {
    if (!events.length) events.push({ ...base, audience: 'ADMIN', status: 'FAILED' });
  } else {
    if (!events.some(event => event.audience === 'GROUP')) events.push({ ...base, audience: 'GROUP', status: 'FAILED' });
    if (flow === 'SUPPLIER_OUTSOURCE' && !events.some(event => event.audience === 'DIRECT')) {
      events.push({ ...base, audience: 'DIRECT', status: 'FAILED' });
    }
  }
  return recordNotificationAudit(events);
}
