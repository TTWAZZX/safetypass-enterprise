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
const body = { action: 'request-pin-reset', nationalId, email: 'new-address@example.org' };
const cookie = '__Host-safetypass-recovery=' + 'k'.repeat(43);
const context = { user_exists: true, is_active: true, user_id: userId, pin_version: 2 };
const session = { access_token: 'access', refresh_token: 'refresh', user };
const expiry = new Date(Date.now() + 1800000).toISOString();
const requestId = '12345678-1234-4abc-abcd-123456789000';
const admin = { authorization: 'Bearer admin-token' };
const approve = { action: 'approve-pin-request', requestId, identityVerified: true };
const mail = vi.mocked(sendExternalRegistrationEmail, { partial: true });
const adminId = '10000000-0000-4000-8000-000000000001';
const adminSession = () => upstream.mockResolvedValueOnce(reply({ id: adminId })).mockResolvedValueOnce(reply(true));
const active = { reset_state: 'ACTIVE', expires_at: expiry };
const upstream = vi.fn();
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const auditBatches = () => upstream.mock.calls.filter(([url]) => url.endsWith('/rpc/service_record_notification_audit'))
  .map(([, options]) => JSON.parse(options.body).events_param);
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

describe('PIN request approval', () => {
  it('accepts requests without prior enrollment and notifies only admins and the configured LINE group', async () => {
    vi.stubEnv('LINE_ACCESS_TOKEN', 'mock-line-token');
    vi.stubEnv('LINE_GROUP_ID', 'configured-group');
    const recipients = ['one@example.org', 'two@example.org'];
    upstream.mockResolvedValueOnce(reply({ id: requestId, recipients })).mockResolvedValueOnce(reply({}))
      .mockResolvedValueOnce(reply(true));
    mail.mockResolvedValue({ accepted: [recipients[0]] });
    const result = await invoke(pin, body);
    expect(result.statusCode).toBe(202);
    expect(result.body).toEqual({ ok: true });
    expect(upstream).toHaveBeenCalledTimes(3);
    expect(auditBatches()).toEqual([[
      { channel: 'EMAIL', audience: 'ADMIN', flow: 'PIN_REQUEST', status: 'SUCCESS', request_id: requestId, count: 2 },
      { channel: 'LINE', audience: 'GROUP', flow: 'PIN_REQUEST', status: 'SUCCESS', request_id: requestId, count: 1 },
    ]]);
    expect(upstream.mock.calls[0][0]).toContain('service_request_pin_reset');
    expect(mail.mock.calls.map(([message]) => message.to)).toEqual(recipients);
    const push = JSON.parse(upstream.mock.calls[1][1].body);
    expect(push.to).toBe('configured-group');
    const link = push.messages[0].contents.footer.contents[0].action.uri;
    expect(new URL(link).searchParams.get('pinRequest')).toBe(requestId);
    for (const [message] of mail.mock.calls) expect(message.html).toContain(link);
    expect(JSON.stringify([push,mail.mock.calls])).not.toContain(nationalId);
    expect(JSON.stringify([push,mail.mock.calls])).not.toContain(body.email);
  });

  it('records partial email results and missing LINE without disclosing them to the applicant', async () => {
    vi.stubEnv('LINE_ACCESS_TOKEN', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const recipients = ['one@example.org', 'two@example.org'];
    upstream.mockResolvedValueOnce(reply({ id: requestId, recipients })).mockResolvedValueOnce(reply(true));
    mail.mockResolvedValueOnce({ accepted: [recipients[0]] }).mockRejectedValueOnce(new Error(recipients[1]));
    expect((await invoke(pin, body)).body).toEqual({ ok: true });
    expect(auditBatches()).toEqual([[
      { channel: 'EMAIL', audience: 'ADMIN', flow: 'PIN_REQUEST', status: 'SUCCESS', request_id: requestId, count: 1 },
      { channel: 'EMAIL', audience: 'ADMIN', flow: 'PIN_REQUEST', status: 'FAILED', request_id: requestId, count: 1 },
      { channel: 'LINE', audience: 'GROUP', flow: 'PIN_REQUEST', status: 'FAILED', request_id: requestId, count: 1 },
    ]]);
  });

  it('returns the same receipt for duplicate or unknown accounts without alerting admins', async () => {
    upstream.mockResolvedValueOnce(reply(null));
    const result = await invoke(pin, body);
    expect(result.statusCode).toBe(202);
    expect(result.body).toEqual({ ok: true });
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(mail).not.toHaveBeenCalled();
  });

  it('records unavailable admin destinations without trying to send a PIN request notice', async () => {
    vi.stubEnv('LINE_GROUP_ID', '');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    upstream.mockResolvedValueOnce(reply({ id: requestId, recipients: [] })).mockResolvedValueOnce(reply(true));
    expect((await invoke(pin, body)).statusCode).toBe(202);
    expect(mail).not.toHaveBeenCalled();
    expect(auditBatches()).toEqual([[
      { channel: 'EMAIL', audience: 'ADMIN', flow: 'PIN_REQUEST', status: 'FAILED', request_id: requestId, count: 1 },
      { channel: 'LINE', audience: 'GROUP', flow: 'PIN_REQUEST', status: 'FAILED', request_id: requestId, count: 1 },
    ]]);
  });

  it('blocks malformed submissions and retired device reset requests', async () => {
    expect((await invoke(pin, { ...body, email: 'test@a.com,b@b.org' })).statusCode).toBe(400);
    expect((await invoke(pin, { ...body, nationalId: '123' })).statusCode).toBe(400);
    expect((await invoke(pin, body, '', { 'sec-fetch-site': 'cross-site' })).statusCode).toBe(400);
    expect((await invoke(pin, { ...body, action: 'forgot-pin' }, cookie)).statusCode).toBe(401);
    expect(upstream).not.toHaveBeenCalled();
  });

  it('rejects group links without admin access and decisions without explicit verification', async () => {
    for (const action of ['list-pin-requests','approve-pin-request','reject-pin-request','resend-pin-result']) {
      expect((await invoke(pin, { action, requestId })).statusCode).toBe(401);
    }
    upstream.mockResolvedValueOnce(reply(user)).mockResolvedValueOnce(reply(false));
    expect((await invoke(pin, approve, '', admin)).statusCode).toBe(403);
    adminSession();
    expect((await invoke(pin, { ...approve, identityVerified: false }, '', admin)).statusCode).toBe(400);
    expect(upstream).toHaveBeenCalledTimes(4);
  });

  it('rejects or ignores duplicate decisions without changing a PIN or sending mail', async () => {
    adminSession().mockResolvedValueOnce(reply({ state: 'REJECTED' }));
    expect((await invoke(pin, { action: 'reject-pin-request', requestId }, '', admin)).statusCode).toBe(200);
    adminSession().mockResolvedValueOnce(reply(null));
    expect((await invoke(pin, approve, '', admin)).statusCode).toBe(409);
    expect(upstream).toHaveBeenCalledTimes(6);
    expect(mail).not.toHaveBeenCalled();
  });

  it('notifies the stored applicant only after activation, never an address supplied during review', async () => {
    adminSession().mockResolvedValueOnce(reply({ state: 'PROCESSING', user_id: userId, identity: nationalId }))
      .mockResolvedValueOnce(reply(user)).mockResolvedValueOnce(reply(active))
      .mockResolvedValueOnce(reply({ email: body.email, expires_at: expiry })).mockResolvedValueOnce(reply({ sent: true }))
      .mockResolvedValueOnce(reply(true));
    mail.mockResolvedValueOnce({ accepted: [body.email] });
    const result = await invoke(pin, { ...approve, userId: 'other', email: 'other@example.org' }, '', admin);
    expect(result.body).toEqual({ ok: true, emailSent: true, expiresAt: expiry });
    expect(upstream.mock.calls[3][0]).toContain('/admin/users/' + userId);
    expect(upstream.mock.calls[4][0]).toContain('service_activate_admin_pin_reset');
    expect(upstream.mock.invocationCallOrder[4]).toBeLessThan(mail.mock.invocationCallOrder[0]);
    expect(mail.mock.calls[0][0].to).toBe(body.email);
    expect(mail.mock.calls[0][0].html).toContain('อนุมัติ');
    expect(mail.mock.calls[0][0].text).not.toContain(nationalId.slice(-6));
    expect(JSON.stringify(result.body)).not.toContain(nationalId);
    expect(auditBatches()).toEqual([[
      { channel: 'EMAIL', audience: 'APPLICANT', flow: 'PIN_RESULT', status: 'SUCCESS', request_id: requestId, actor_id: adminId, count: 1 },
    ]]);
  });

  it('never sends a success notice if activation fails', async () => {
    adminSession().mockResolvedValueOnce(reply({ state: 'PROCESSING', user_id: userId, identity: nationalId }))
      .mockResolvedValueOnce(reply(user)).mockResolvedValueOnce(reply({}, 503));
    expect((await invoke(pin, approve, '', admin)).statusCode).toBe(503);
    expect(mail).not.toHaveBeenCalled();
  });

  it('resends a failed notification without writing another password', async () => {
    adminSession().mockResolvedValueOnce(reply({ state: 'PROCESSING', user_id: userId, identity: nationalId }))
      .mockResolvedValueOnce(reply(user)).mockResolvedValueOnce(reply(active))
      .mockResolvedValueOnce(reply({ email: body.email, expires_at: expiry })).mockResolvedValueOnce(reply(true));
    mail.mockRejectedValueOnce(new Error('SMTP unavailable'));
    const result = await invoke(pin, approve, '', admin);
    expect(result.body).toEqual({ ok: true, emailSent: false, expiresAt: expiry });
    adminSession().mockResolvedValueOnce(reply({ email: body.email, expires_at: expiry })).mockResolvedValueOnce(reply({ sent: true }))
      .mockResolvedValueOnce(reply(true));
    mail.mockResolvedValueOnce({ accepted: [body.email] });
    expect((await invoke(pin, { action: 'resend-pin-result', requestId }, '', admin)).body.emailSent).toBe(true);
    expect(upstream.mock.calls.filter(([,options]) => options.method === 'PUT')).toHaveLength(1);
    const item = { channel: 'EMAIL', audience: 'APPLICANT', request_id: requestId, actor_id: adminId, count: 1 };
    expect(auditBatches()).toEqual([
      [{ ...item, flow: 'PIN_RESULT', status: 'FAILED' }],
      [{ ...item, flow: 'PIN_RESEND', status: 'SUCCESS' }],
    ]);
  });

  it('does not record a delivery when a resend cannot acquire a lease', async () => {
    adminSession().mockResolvedValueOnce(reply(null));
    expect((await invoke(pin, { action: 'resend-pin-result', requestId }, '', admin)).statusCode).toBe(409);
    expect(mail).not.toHaveBeenCalled();
    expect(auditBatches()).toEqual([]);
  });

  it('keeps an accepted result sent even if recording its transport audit fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    adminSession().mockResolvedValueOnce(reply({ email: body.email, expires_at: expiry })).mockResolvedValueOnce(reply({ sent: true }))
      .mockRejectedValueOnce(new Error('Audit timeout'));
    mail.mockResolvedValueOnce({ accepted: [body.email] });
    const response = await invoke(pin, { action: 'resend-pin-result', requestId }, '', admin);
    expect(response.body).toEqual({ ok: true, emailSent: true });
    expect(mail).toHaveBeenCalledTimes(1);
    expect(auditBatches()).toHaveLength(1);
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

});
