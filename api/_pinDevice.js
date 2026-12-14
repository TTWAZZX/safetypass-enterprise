import { createHmac } from 'node:crypto';
import { createSecurePinPassword } from './_pin.js';
import { serviceRpc } from './_auth.js';

const cookieName = '__Host-safetypass-recovery';

export function readRecoveryDevice(req) {
  const cookie = String(req.headers.cookie || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(cookieName + '='));
  const token = cookie?.slice(cookieName.length + 1);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

export const deviceHash = (nationalId, token, pepper) => createHmac('sha256', pepper)
  .update(`pin-device:${nationalId}:${token}`).digest('hex');

// A person who knows the ID must not be able to use the temporary PIN
// in a different browser during the 30-minute recovery window.
export const devicePassword = (nationalId, token, pepper) =>
  createSecurePinPassword(nationalId, `device:${token}:${nationalId.slice(-6)}`, pepper);

export const finishDeviceReset = (config, userId, hash, cancel = false) =>
  serviceRpc(config, 'service_finish_device_pin_reset', {
    user_id_param: userId, device_hash_param: hash, cancel_param: cancel,
  });
