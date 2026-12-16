import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import notifyAdmin from '../../api/notify-admin.js';
import notifyAdminSupplier from '../../api/notify-admin-supplier-access.js';
import notifyInduction from '../../api/notify-induction.js';
import notifyWorkPermit from '../../api/notify-work-permit.js';
import notifySupplier from '../../api/notify-supplier-outsource.js';
import testEmail from '../../api/test-external-registration-email.js';
import { sendExternalRegistrationEmail } from '../../api/_externalRegistrationEmail.js';
import { recordNotificationAudit } from '../../api/_notificationAudit.js';

vi.mock('../../api/_externalRegistrationEmail.js', async importOriginal => ({
  ...await importOriginal<typeof import('../../api/_externalRegistrationEmail.js')>(),
  sendExternalRegistrationEmail: vi.fn(),
}));

const rpc = 'https://project.supabase.co/rest/v1/rpc/service_record_notification_audit';
const linePush = 'https://api.line.me/v2/bot/message/push';
const direct = 'U' + 'd'.repeat(32);
const group = 'C' + 'c'.repeat(32);
const audit = vi.fn();
const line = vi.fn();
const mail = vi.mocked(sendExternalRegistrationEmail, { partial: true });
const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
const batch = () => JSON.parse(audit.mock.calls[0][0].body).events_param;
let userId: string;
let nextUser = 0;
let linked: boolean;

async function invoke(handler: typeof notifyAdmin) {
  const res = {
    statusCode: 0,
    status(value: number) { this.statusCode = value; return this; },
    json(value: unknown) { return value; },
  };
  await handler({
    method: 'POST', headers: { authorization: 'Bearer session' },
    body: {
      vendorName: 'Private vendor', permitNo: '0000000001', recipientEmail: 'private@example.org',
      actor_id: '11111111-1111-4111-8111-111111111111',
    },
  }, res);
  return res.statusCode;
}

beforeEach(() => {
  userId = '10000000-0000-4000-8000-' + String(++nextUser).padStart(12, '0');
  linked = true;
  const now = new Date().toISOString();
  const expires = new Date(Date.now() + 86400000).toISOString();
  const token = '22222222-2222-4222-8222-222222222222';
  vi.stubEnv('SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'public-key');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'backend-only');
  vi.stubEnv('LINE_ACCESS_TOKEN', 'private-line-token');
  vi.stubEnv('LINE_GROUP_ID', group);
  vi.stubEnv('ADMIN_LINE_USER_ID', 'U' + 'a'.repeat(32));
  vi.stubEnv('SHARED_RATE_LIMIT_ENABLED', 'false');
  vi.stubEnv('LINE_VERIFIED_LINK_REQUIRED', 'true');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'info').mockImplementation(() => {});
  audit.mockResolvedValue(reply(true));
  line.mockImplementation(async () => reply({}));
  vi.stubGlobal('fetch', async (url: string, options: RequestInit) => {
    if (url === rpc) return audit(options);
    if (url === linePush) return line(options);
    if (url.endsWith('/auth/v1/user')) return reply({ id: userId });
    if (url.endsWith('/rpc/get_my_admin_status')) return reply(true);
    if (url.endsWith('/rpc/get_my_supplier_outsource_access_notification')) return reply([{
      name: 'Private Name', participant_type: 'supplier', work_type: 'Driver', access_start_date: now, access_end_date: expires,
    }]);
    if (url.includes('/users?')) return reply([{
      name: 'Private Name', line_user_id: direct, line_identity_verified_at: linked ? now : null,
      induction_verification_token: token, induction_expiry: expires,
    }]);
    if (url.includes('/work_permits?')) return reply([{ permit_no: '0000000001', verification_token: token }]);
    if (url.includes('/exam_history?')) return reply([{ score: 10, total_questions: 10, created_at: now }]);
    if (url.includes('/user_training_access?')) return reply([{ participant_type: 'supplier', work_type: 'Driver' }]);
    if (url.includes('/supplier_outsource_passes?')) return reply([{ verification_token: token, issued_at: now, expires_at: expires }]);
    throw new Error('Unexpected test request');
  });
});

afterEach(() => {
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('notification audit', () => {
  it('uses one bounded service request with a strict allowlist even when arbitrary fields are present', async () => {
    await recordNotificationAudit([
      { channel: 'EMAIL', audience: 'ADMIN', flow: 'PIN_REQUEST', status: 'SUCCESS', to: 'private@example.org', user_id: 'private', secret: true },
      { channel: 'EMAIL', audience: 'ADMIN', flow: 'arbitrary', status: 'SUCCESS' },
    ]);
    expect(audit).toHaveBeenCalledOnce();
    expect(audit.mock.calls[0][0]).toMatchObject({
      method: 'POST', signal: expect.any(AbortSignal), redirect: 'error',
      headers: { apikey: 'backend-only', Authorization: 'Bearer backend-only' },
    });
    expect(batch()).toEqual([{ channel: 'EMAIL', audience: 'ADMIN', flow: 'PIN_REQUEST', status: 'SUCCESS', count: 1 }]);
  });

  it.each([
    [notifyAdmin, 'ADMIN_NOTICE'], [notifyAdminSupplier, 'ADMIN_SUPPLIER'],
  ] as const)('audits the admin LINE destination for %s (%s) without changing delivery on audit failure', async (handler, flow) => {
    audit.mockResolvedValueOnce(reply({}, 503));
    expect(await invoke(handler)).toBe(200);
    expect(line).toHaveBeenCalledOnce();
    expect(batch()).toEqual([{
      channel: 'LINE', audience: 'ADMIN', flow, status: 'SUCCESS', user_id: userId, actor_id: userId, count: 1,
    }]);
  });

  it.each([
    [notifyInduction, 'INDUCTION'], [notifyWorkPermit, 'WORK_PERMIT'], [notifySupplier, 'SUPPLIER_OUTSOURCE'],
  ] as const)('separates group acceptance from direct rejections for %s (%s)', async (handler, flow) => {
    line.mockResolvedValueOnce(reply({})).mockResolvedValueOnce(reply({ message: 'Private Name' }, 429));
    expect(await invoke(handler)).toBe(502);
    expect(audit).toHaveBeenCalledOnce();
    expect(line).toHaveBeenCalledTimes(2);
    const base = { channel: 'LINE', flow, actor_id: userId, user_id: userId, count: 1 };
    expect(batch()).toEqual([
      { ...base, audience: 'GROUP', status: 'SUCCESS' },
      { ...base, audience: 'DIRECT', status: 'FAILED' },
    ]);
  });

  it('records a missing mandatory direct link without sending to an unverified account', async () => {
    linked = false;
    expect(await invoke(notifySupplier)).toBe(502);
    expect(line).toHaveBeenCalledOnce();
    expect(batch()[1]).toMatchObject({ audience: 'DIRECT', status: 'FAILED' });
  });

  it('does not report a missing optional link as an error', async () => {
    linked = false;
    expect(await invoke(notifyInduction)).toBe(200);
    expect(batch()).toHaveLength(1);
    expect(batch()[0]).toMatchObject({ audience: 'GROUP', status: 'SUCCESS' });
  });

  it('distinguishes transport uncertainty from explicit rejection and missing configuration', async () => {
    line.mockRejectedValueOnce(new Error('Lost connection'));
    expect(await invoke(notifyAdmin)).toBe(500);
    expect(batch()[0].status).toBe('UNKNOWN');
    audit.mockClear();
    vi.stubEnv('LINE_ACCESS_TOKEN', '');
    expect(await invoke(notifyWorkPermit)).toBe(500);
    expect(batch()[0]).toMatchObject({ audience: 'GROUP', status: 'FAILED' });
    expect(line).toHaveBeenCalledOnce();
  });

  it('records the authenticated sender of test email without its recipient address', async () => {
    mail.mockResolvedValueOnce({ accepted: ['private@example.org'] });
    expect(await invoke(testEmail)).toBe(200);
    expect(batch()).toEqual([{
      channel: 'EMAIL', flow: 'REGISTRATION_TEST', audience: 'ADMIN', status: 'SUCCESS', actor_id: userId, count: 1,
    }]);
  });

  it('keeps the SMTP error private in audit history when acceptance is uncertain', async () => {
    mail.mockRejectedValueOnce(Object.assign(new Error('Timeout for private@example.org'), { code: 'ETIMEDOUT' }));
    expect(await invoke(testEmail)).toBe(503);
    expect(batch()).toEqual([{
      channel: 'EMAIL', flow: 'REGISTRATION_TEST', audience: 'ADMIN', status: 'UNKNOWN', actor_id: userId, count: 1,
    }]);
  });

  it('keeps delivery working without falling back to a public or user key for the audit', async () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    expect(await invoke(notifyAdmin)).toBe(200);
    expect(line).toHaveBeenCalledOnce();
    expect(audit).not.toHaveBeenCalled();
  });
});
