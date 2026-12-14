import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import login from '../../api/auth-login.js';
import pin from '../../api/set-auth-pin.js';
import { sendExternalRegistrationEmail } from '../../api/_externalRegistrationEmail.js';

vi.mock('../../api/_externalRegistrationEmail.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../api/_externalRegistrationEmail.js')>(),
  sendExternalRegistrationEmail: vi.fn(),
}));

const nationalId = '1234567890123';
const userId = '10000000-0000-4000-8000-000000000099';
const user = { id: userId, email: nationalId + '@safetypass.com' };
const body = { action: 'forgot-pin', nationalId, email: 'new-address@example.org' };
const cookie = '__Host-safetypass-recovery=' + 'k'.repeat(43);
const context = { user_exists: true, is_active: true, user_id: userId, pin_version: 2 };
const session = { access_token: 'access', refresh_token: 'refresh', user };
const expiry = new Date(Date.now() + 1800000).toISOString();
const active = { reset_state: 'ACTIVE', expires_at: expiry };
const upstream = vi.fn();
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
let ip = 0;

async function invoke(handler: typeof pin, payload: object, token = '', headers = {}) {
  const req = {
    method: 'POST', body: payload,
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '192.0.2.' + (++ip), cookie: token, ...headers },
  };
  const res = {
    setHeader: vi.fn(), statusCode: 0, body: null as any,
    status(value: number) { this.statusCode = value; return this; },
    json(value: unknown) { this.body = value; return this; },
  };
  await handler(req, res);
  return res;
}

beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'test-public');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service');
  vi.stubEnv('AUTH_PIN_PEPPER', 'test-pepper-longer-than-32-characters');
  vi.stubEnv('SHARED_RATE_LIMIT_ENABLED', 'false');
  vi.stubGlobal('fetch', upstream);
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PIN recovery on a remembered device', () => {
  it('binds a temporary credential to the browser and orders notification after activation', async () => {
    upstream.mockResolvedValueOnce(reply(context)).mockResolvedValueOnce(reply(session))
      .mockResolvedValueOnce(reply(null)).mockResolvedValueOnce(reply(true));
    const enrolled = await invoke(login, { nationalId, pin: '381940', rememberForPinRecovery: true });
    expect(enrolled.body.deviceRegistered).toBe(true);
    const setCookie = enrolled.setHeader.mock.calls.find(([name]) => name === 'Set-Cookie')![1];
    expect(setCookie).toContain('HttpOnly; Secure; SameSite=Strict');
    const token = setCookie.split(';')[0];
    const saved = JSON.parse(upstream.mock.calls[3][1].body);
    expect(saved.device_hash_param).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(enrolled.body)).not.toContain(token.split('=')[1]);

    upstream.mockResolvedValueOnce(reply(userId)).mockResolvedValueOnce(reply(user)).mockResolvedValueOnce(reply(active));
    vi.mocked(sendExternalRegistrationEmail, { partial: true }).mockResolvedValueOnce({ accepted: [body.email] });
    const result = await invoke(pin, body, token);
    expect(result.body).toEqual({ ok: true, expiresAt: expiry, emailSent: true });
    expect(JSON.parse(upstream.mock.calls[4][1].body).device_hash_param).toEqual(saved.device_hash_param);
    expect(JSON.stringify(upstream.mock.calls)).not.toContain(body.email);
    const password = JSON.parse(upstream.mock.calls[5][1].body).password;
    const message = vi.mocked(sendExternalRegistrationEmail).mock.calls[0][0];
    expect(message.to).toBe(body.email);
    expect(message.html).toContain('รีเฟรช');
    expect(message.html).not.toContain(nationalId);
    expect(message.text).not.toContain(nationalId.slice(-6));

    const resetContext = { ...context, device_pin_reset: true, pin_reset_state: 'ACTIVE', pin_reset_expires_at: expiry };
    upstream.mockResolvedValueOnce(reply(resetContext));
    expect((await invoke(login, { nationalId, pin: '890123' })).statusCode).toBe(401);
    upstream.mockResolvedValueOnce(reply(resetContext)).mockResolvedValueOnce(reply(session)).mockResolvedValueOnce(reply(null));
    const temporary = await invoke(login, { nationalId, pin: '890123', rememberForPinRecovery: true }, token);
    expect(JSON.parse(upstream.mock.calls[9][1].body).password).toBe(password);
    expect(temporary.body.requiresPinUpgrade).toBe(true);
    expect(temporary.body.deviceRegistered).toBe(false);
  });

  it('does not trust arbitrary email, cross-site requests, or a stale device cookie', async () => {
    expect((await invoke(pin, body)).statusCode).toBe(403);
    expect((await invoke(pin, body, cookie, { 'sec-fetch-site': 'cross-site' })).statusCode).toBe(403);
    expect((await invoke(pin, { ...body, email: 'a@example.org,b@example.org' }, cookie)).statusCode).toBe(400);
    expect((await invoke(pin, { ...body, nationalId: '123' }, cookie)).statusCode).toBe(400);
    upstream.mockResolvedValueOnce(reply(null));
    expect((await invoke(pin, body, cookie)).statusCode).toBe(403);
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(sendExternalRegistrationEmail).not.toHaveBeenCalled();
  });

  it('cancels a rejected password update and does not send premature email', async () => {
    upstream.mockResolvedValueOnce(reply(userId)).mockResolvedValueOnce(reply({}, 422)).mockResolvedValueOnce(reply(null));
    expect((await invoke(pin, body, cookie)).statusCode).toBe(503);
    expect(JSON.parse(upstream.mock.calls[2][1].body).cancel_param).toBe(true);
    expect(sendExternalRegistrationEmail).not.toHaveBeenCalled();
  });

  it('finishes a pending device reset only after temporary sign-in succeeds', async () => {
    const pending = { ...context, device_pin_reset: true, pin_reset_state: 'PENDING', pin_reset_expires_at: expiry };
    upstream.mockResolvedValueOnce(reply(pending)).mockResolvedValueOnce(reply(session))
      .mockResolvedValueOnce(reply(active)).mockResolvedValueOnce(reply(null));
    const result = await invoke(login, { nationalId, pin: '890123' }, cookie);
    expect(result.body.requiresPinUpgrade).toBe(true);
    expect(upstream.mock.calls[2][0]).toContain('service_finish_device_pin_reset');
    expect(JSON.parse(upstream.mock.calls[2][1].body).cancel_param).toBe(false);
    expect(sendExternalRegistrationEmail).not.toHaveBeenCalled();
  });

  it('rejects an expired temporary PIN even with the recovery cookie', async () => {
    upstream.mockResolvedValueOnce(reply({
      ...context, device_pin_reset: true, pin_reset_state: 'ACTIVE',
      pin_reset_expires_at: new Date(Date.now() - 1000).toISOString(),
    }));
    expect((await invoke(login, { nationalId, pin: '890123' }, cookie)).statusCode).toBe(401);
    expect(upstream).toHaveBeenCalledTimes(1);
  });

  it('does not block login if the optional device registration is unavailable', async () => {
    upstream.mockResolvedValueOnce(reply(context)).mockResolvedValueOnce(reply(session))
      .mockResolvedValueOnce(reply(null)).mockResolvedValueOnce(reply(null, 503));
    const result = await invoke(login, { nationalId, pin: '381940', rememberForPinRecovery: true });
    expect(result.statusCode).toBe(200);
    expect(result.body.deviceRegistered).toBe(false);
    expect(result.setHeader).not.toHaveBeenCalledWith('Set-Cookie', expect.any(String));
  });

  it('preserves the successful reset when email delivery fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    upstream.mockResolvedValueOnce(reply(userId)).mockResolvedValueOnce(reply(user)).mockResolvedValueOnce(reply(active));
    vi.mocked(sendExternalRegistrationEmail).mockRejectedValueOnce(new Error('SMTP unavailable'));
    const result = await invoke(pin, body, cookie);
    expect(result.body).toEqual({ ok: true, expiresAt: expiry, emailSent: false });
  });

  it('revokes only the signed-in account, ignoring any target supplied in the body', async () => {
    const payload = { action: 'revoke-pin-device', userId: 'other' };
    expect((await invoke(pin, payload)).statusCode).toBe(401);
    upstream.mockResolvedValueOnce(reply(user)).mockResolvedValueOnce(reply(true));
    expect((await invoke(pin, payload, '', { authorization: 'Bearer token' })).statusCode).toBe(200);
    expect(JSON.parse(upstream.mock.calls[1][1].body)).toEqual({
      user_id_param: userId, national_id_param: nationalId, device_hash_param: null,
    });
  });
});
