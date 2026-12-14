import {
  cleanText, getAuthPinPepper, getSupabaseConfig, getSupabaseServiceConfig, isPinV2Enforced,
  isRateLimited, serviceRpc as rpc,
} from './_auth.js';
import { createSecurePinPassword } from './_pin.js';
import {
  deviceHash, devicePassword, finishDeviceReset, readRecoveryDevice, setRecoveryDevice,
} from './_pinDevice.js';

const safeJson = async (response) => response.json().catch(() => null);

const signIn = async (config, email, password) => {
  const response = await fetch(`${config.url}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: {
      apikey: config.anonKey,
      Authorization: `Bearer ${config.anonKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });
  return { ok: response.ok, data: await safeJson(response) };
};

const recoverBootstrapIdentity = async (config, userId, legacyPassword) => {
  if (!/^[0-9a-f-]{36}$/i.test(String(userId || ''))) return false;
  const headers = {
    apikey: config.serviceKey,
    Authorization: `Bearer ${config.serviceKey}`,
    'Content-Type': 'application/json',
  };
  const userResponse = await fetch(`${config.url}/auth/v1/admin/users/${userId}`, { headers });
  const authUser = await safeJson(userResponse);
  if (!userResponse.ok || authUser?.user_metadata?.password_scheme !== 'bootstrap-v2') return false;
  const updateResponse = await fetch(`${config.url}/auth/v1/admin/users/${userId}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      password: legacyPassword,
      user_metadata: {
        ...(authUser.user_metadata || {}),
        password_scheme: 'pin-v1-recovered',
        must_change_pin: true,
      },
    }),
  });
  return updateResponse.ok;
};

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ message: 'Method Not Allowed' });

  const nationalId = cleanText(req.body?.nationalId, 13);
  const pin = cleanText(req.body?.pin, 6);
  if (!nationalId || !/^\d{13}$/.test(nationalId) || !pin || !/^\d{4}(?:\d{2})?$/.test(pin)) {
    return res.status(400).json({ message: 'Invalid credentials' });
  }

  const forwardedFor = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  if (await isRateLimited(`auth-login:${forwardedFor || 'unknown'}:${nationalId}`, 750)) {
    return res.status(429).json({ message: 'Please wait before trying again' });
  }

  let publicConfig;
  let serviceConfig;
  let pinPepper;
  try {
    publicConfig = getSupabaseConfig();
    serviceConfig = getSupabaseServiceConfig();
    pinPepper = getAuthPinPepper();
  } catch {
    return res.status(503).json({ message: 'Authentication service is not configured' });
  }

  try {
    const context = await rpc(serviceConfig, 'get_auth_login_context', { national_id_param: nationalId });
    if (!context?.user_exists) return res.status(401).json({ message: 'Invalid credentials' });
    if (!context.is_active) return res.status(403).json({ message: 'Account is suspended' });
    if (context.locked_until && new Date(context.locked_until).getTime() > Date.now()) {
      return res.status(429).json({ message: 'Account is temporarily locked', lockedUntil: context.locked_until });
    }

    const pinVersion = Number(context.pin_version || 1);
    const invitationRequired = context.registration_invitation_required === true;
    const isSecurePin = pin.length === 6;
    const resetState = String(context.pin_reset_state || 'NONE');
    const resetExpiresAt = context.pin_reset_expires_at ? new Date(context.pin_reset_expires_at) : null;
    const resetHasTimeRemaining = Boolean(
      resetExpiresAt && resetExpiresAt.getTime() > Date.now(),
    );
    const resetIsCurrent = resetState === 'ACTIVE'
      && resetHasTimeRemaining;
    const pendingResetRecovery = resetState === 'PENDING'
      && resetHasTimeRemaining
      && isSecurePin
      && pin === nationalId.slice(-6);
    const isTemporaryResetPin = Boolean(
      (resetIsCurrent && isSecurePin && pin === nationalId.slice(-6)) || pendingResetRecovery,
    );

    if (resetState === 'PENDING' && resetHasTimeRemaining && !pendingResetRecovery) {
      return res.status(503).json({ message: 'PIN reset is being prepared; please try again shortly' });
    }
    if (resetState === 'PENDING' && !resetHasTimeRemaining) {
      return res.status(401).json({ message: 'Temporary PIN has expired; contact an administrator' });
    }
    if (resetState === 'ACTIVE' && !resetIsCurrent) {
      return res.status(401).json({ message: 'Temporary PIN has expired; contact an administrator' });
    }
    if (resetIsCurrent && !isTemporaryResetPin) {
      await rpc(serviceConfig, 'record_auth_login_failure', { national_id_param: nationalId });
      return res.status(401).json({ message: 'Invalid credentials' });
    }
    if (!isSecurePin && (pinVersion >= 2 || pin !== nationalId.slice(-4))) {
      await rpc(serviceConfig, 'record_auth_login_failure', { national_id_param: nationalId });
      return res.status(401).json({ message: 'Invalid credentials' });
    }

    const deviceReset = isTemporaryResetPin && context.device_pin_reset === true;
    const device = deviceReset ? readRecoveryDevice(req) : null;
    if (deviceReset && !device) {
      return res.status(401).json({ message: 'Use the browser that reset this PIN' });
    }
    const email = `${nationalId}@safetypass.com`;
    const passwords = isSecurePin
      ? [device ? devicePassword(nationalId, device, pinPepper) : createSecurePinPassword(nationalId, pin, pinPepper)]
      : [`SafetyPass-${nationalId}-${pin}`, nationalId];
    let login = null;
    for (const password of passwords) {
      const result = await signIn(publicConfig, email, password);
      if (result.ok && result.data?.access_token && result.data?.refresh_token) {
        login = result.data;
        break;
      }
    }

    // A new registration can be committed immediately before its final PIN
    // update. If that last network call was interrupted, recover only accounts
    // explicitly marked with the random bootstrap scheme, then force PIN v2.
    if (!login && !isSecurePin && pinVersion < 2) {
      const recovered = !invitationRequired
        && await recoverBootstrapIdentity(serviceConfig, context.user_id, passwords[0]);
      if (recovered) {
        const result = await signIn(publicConfig, email, passwords[0]);
        if (result.ok && result.data?.access_token && result.data?.refresh_token) login = result.data;
      }
    }

    if (!login && pendingResetRecovery) {
      return res.status(503).json({ message: 'PIN reset is being prepared; please try again shortly' });
    }

    if (!login) {
      const failure = await rpc(serviceConfig, 'record_auth_login_failure', { national_id_param: nationalId });
      return res.status(failure?.locked_until ? 429 : 401).json({
        message: failure?.locked_until ? 'Account is temporarily locked' : 'Invalid credentials',
        lockedUntil: failure?.locked_until || null,
      });
    }

    if (pendingResetRecovery) {
      const recoveredReset = device
        ? await finishDeviceReset(serviceConfig, context.user_id, deviceHash(nationalId, device, pinPepper))
        : await rpc(serviceConfig, 'service_recover_prepared_pin_reset', { user_id_param: context.user_id });
      if (recoveredReset?.reset_state !== 'ACTIVE') {
        return res.status(503).json({ message: 'PIN reset activation could not be recovered' });
      }
    }

    await rpc(serviceConfig, 'record_auth_login_success', {
      national_id_param: nationalId,
      pin_version_param: isSecurePin ? 2 : 1,
    });

    const authenticatedUserId = String(login.user?.id || '');
    const profileUserId = String(context.user_id || '');
    let requiresProfileRepair = /^[0-9a-f-]{36}$/i.test(authenticatedUserId)
      && /^[0-9a-f-]{36}$/i.test(profileUserId)
      && authenticatedUserId !== profileUserId;
    let profileRepaired = false;
    if (requiresProfileRepair && invitationRequired) {
      profileRepaired = await rpc(serviceConfig, 'service_repair_verified_registration', {
        auth_user_id_param: authenticatedUserId,
      }) === true;
      if (!profileRepaired) return res.status(409).json({ message: 'Profile needs administrator review' });
      requiresProfileRepair = false;
    }

    const remember = req.body.rememberForPinRecovery === true;
    let deviceRegistered = false;
    if (remember && authenticatedUserId && authenticatedUserId === profileUserId
        && resetState === 'NONE' && isSecurePin && pin !== nationalId.slice(-6)
        && !context.pin_setup_required && req.headers['sec-fetch-site'] !== 'cross-site') {
      // Optional enrollment failures must not prevent a verified login.
      deviceRegistered = await setRecoveryDevice(
        serviceConfig, res, authenticatedUserId, nationalId, pinPepper, true,
      ).catch(() => false);
    }
    return res.status(200).json({
      ...(remember ? { deviceRegistered } : {}),
      accessToken: login.access_token,
      refreshToken: login.refresh_token,
      requiresPinUpgrade: isTemporaryResetPin || context.pin_setup_required === true
        || (!isSecurePin && (isPinV2Enforced() || invitationRequired || profileRepaired)),
      ...(requiresProfileRepair ? { requiresProfileRepair: true } : {}),
    });
  } catch {
    return res.status(503).json({ message: 'Authentication service is unavailable' });
  }
}
