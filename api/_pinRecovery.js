import {
  getAuthPinPepper, getSupabaseServiceConfig, isRateLimited, requireAuthenticatedUser, serviceRpc,
} from './_auth.js';
import {
  deviceHash, devicePassword, finishDeviceReset, readRecoveryDevice, setRecoveryCookie, setRecoveryDevice,
} from './_pinDevice.js';
import { renderPinResetNotice } from './_pinResetEmail.js';
import { sendExternalRegistrationEmail } from './_externalRegistrationEmail.js';

export async function handleRevokePinDevice(req, res) {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  const nationalId = auth.user?.email?.match(/^(\d{13})@safetypass\.com$/)?.[1];
  if (!nationalId || !auth.user.id) return res.status(403).json({ ok: false });
  try {
    const ok = await setRecoveryDevice(getSupabaseServiceConfig(), res, auth.user.id, nationalId, null, false);
    return res.status(ok ? 200 : 403).json({ ok });
  } catch {
    return res.status(503).json({ ok: false });
  }
}

export async function handleForgotPin(req, res) {
  const { nationalId } = req.body;
  const email = typeof req.body.email === 'string' ? req.body.email.trim() : '';
  if (typeof nationalId !== 'string' || !/^\d{13}$/.test(nationalId)
      || email.length > 254 || !/^[a-z0-9_+.-]{1,64}@[a-z0-9.-]+\.[a-z]{2,}$/i.test(email)
      || /@safetypass\.com$/i.test(email) || email.includes('..')) {
    return res.status(400).json({ ok: false });
  }
  const rejectDevice = () => res.status(403).json({ ok: false });
  const device = readRecoveryDevice(req);
  if (!device || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')
      || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
    return rejectDevice();
  }

  try {
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (await isRateLimited(`forgot-pin:${ip}`, 1500)) return res.status(429).json({ ok: false });
    const config = getSupabaseServiceConfig();
    const pepper = getAuthPinPepper();
    const hash = deviceHash(nationalId, device, pepper);
    const userId = await serviceRpc(config, 'service_begin_device_pin_reset', {
      national_id_param: nationalId, device_hash_param: hash,
    });
    if (!userId || !/^[a-f0-9-]{36}$/i.test(userId)) return rejectDevice();

    const updated = await fetch(`${config.url}/auth/v1/admin/users/${userId}`, {
      method: 'PUT',
      headers: {
        apikey: config.serviceKey, Authorization: `Bearer ${config.serviceKey}`, 'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        password: devicePassword(nationalId, device, pepper),
        user_metadata: { password_scheme: 'pin-v2-device-reset', must_change_pin: true },
      }),
    });
    if (!updated.ok) {
      if (updated.status < 500) await finishDeviceReset(config, userId, hash, true);
      return res.status(503).json({ ok: false });
    }
    const result = await finishDeviceReset(config, userId, hash);
    if (result?.reset_state !== 'ACTIVE' || !(Date.parse(result.expires_at) > Date.now())) {
      return res.status(503).json({ ok: false });
    }

    // This address is notification-only. Never store it on the account.
    const expiresAt = result.expires_at;
    setRecoveryCookie(res, device, 1800);
    let emailSent = false;
    try {
      const notice = renderPinResetNotice({ expiresAt });
      const delivery = await sendExternalRegistrationEmail({ to: email, ...notice });
      emailSent = delivery.accepted?.length === 1;
    } catch {
      // The PIN has already changed. Do not invite another reset or log the recipient.
      console.error('PIN reset notification could not be delivered');
    }
    return res.status(200).json({ ok: true, expiresAt, emailSent });
  } catch {
    return res.status(503).json({ ok: false });
  }
}
