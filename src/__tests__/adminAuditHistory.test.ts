import { describe, expect, it, vi } from 'vitest';
import { supabase } from '../services/supabaseClient';
import {
  auditDates, dailyFilters, defaultFilters, getAuditHistory, pinTimeline, type AuditEvent, type PinHistory,
} from '../services/adminAuditHistory';
import { matchingAuditActions, presentAuditLog } from '../services/auditPresentation';

vi.mock('../services/supabaseClient', () => ({ supabase: { rpc: vi.fn() } }));

const pin: PinHistory = {
  requested_at: '2026-12-15T03:00:00Z', reviewed_at: '2026-12-15T03:13:00Z',
  reviewer_name: 'ผู้อนุมัติคนที่หนึ่ง', state: 'CLOSED', expires_at: '2026-12-15T03:43:00Z',
  mail_attempt_at: '2026-12-15T03:13:01Z', mailed_at: '2026-12-15T03:13:02Z',
};
const event: AuditEvent = {
  actor_role: 'ADMIN', target_id: 'user',
  id: 'event', action: 'PIN_REQUEST_ACCEPTED', created_at: pin.reviewed_at!, status: 'APPROVED',
  actor_id: 'actor', actor_name: pin.reviewer_name, category: 'PIN', target_name: 'ผู้ขอ',
  vendor_name: 'บริษัททดสอบ', reference: 'DEADBEEF', details: {}, pin,
};

describe('admin audit history', () => {
  it('resolves the original reviewer and target independently', () => {
    expect(presentAuditLog(event)).toMatchObject({
      actorLabel: pin.reviewer_name, targetLabel: 'ผู้ขอ', actionLabel: 'อนุมัติคำขอรีเซต PIN',
    });
    expect(presentAuditLog({ ...event, actor_name: null }).actorLabel).toBe('ไม่พบชื่อผู้ดำเนินการ');
    expect(presentAuditLog({ ...event, actor_name: null, action: 'PIN_REQUEST_SUBMITTED' }).actorLabel).toBe('ผู้ยื่นคำขอ');
  });

  it('translates legacy codes and ignores unknown fields', () => {
    const old = { ...event, pin: null, details: { changed_fields: ['vendor_id', 'private_value'] } };
    expect(presentAuditLog({ ...old, action: 'EDIT_USER' })).toMatchObject({
      actionLabel: 'แก้ไขข้อมูลผู้ใช้งาน', summary: 'เปลี่ยนข้อมูลบริษัท',
    });
    expect(presentAuditLog({ ...old, action: 'VENDOR_APPROVED' }).actionLabel).toBe('อนุมัติบริษัท');
    expect(presentAuditLog({ ...old, action: 'BAN_USER' }).actionLabel).toBe('ระงับบัญชีผู้ใช้งาน');
    expect(presentAuditLog({ ...old, action: 'UNKNOWN' }).actionLabel).toBe('กิจกรรมอื่นในระบบ');
  });

  it('searches the Thai labels including legacy events in every page', () => {
    expect(matchingAuditActions(' รีเซตpin ')).toContain('PIN_REQUEST_ACCEPTED');
    expect(matchingAuditActions('แก้ไขข้อมูลผู้ใช้')).toEqual(expect.arrayContaining(['EDIT_USER', 'ADMIN_USER_UPDATED']));
    expect(matchingAuditActions('  ')).toEqual([]);
    expect(matchingAuditActions('#DEADBEEF')).toEqual([]);
  });

  it('keeps the reviewed deadline and mail receipt even after closure, without inferring a login', () => {
    const steps = pinTimeline(pin, event.status);
    expect(steps.map(s => s.at)).toEqual([pin.requested_at, pin.reviewed_at, pin.mailed_at, pin.expires_at]);
    expect(steps[1].label).toContain(pin.reviewer_name);
    expect(steps[2].label).toBe('ส่งอีเมลแจ้งผลแล้ว');
    expect(steps[3].label).toContain('กำหนดหมดอายุ');
  });

  it('distinguishes an unconfirmed mail attempt from successful sending', () => {
    const steps = pinTimeline({ ...pin, mailed_at: null }, 'APPROVED');
    expect(steps[2]).toEqual({ label: 'พยายามส่งอีเมล ยังไม่มีผลยืนยัน', at: pin.mail_attempt_at });
  });

  it('orders confirmed events and distinguishes reviewers and retries without duplicating the receipt', () => {
    const steps = pinTimeline({ ...pin, activity: [
      { at: '2026-12-15T03:20:00Z', action: 'PIN_CHANGED' },
      { at: '2026-12-15T03:00:01Z', action: 'EMAIL_SENT', flow: 'PIN_REQUEST', count: 2 },
      { at: '2026-12-15T03:00:02Z', action: 'LINE_UNCONFIRMED', flow: 'PIN_REQUEST' },
      { at: '2026-12-15T03:13:01Z', action: 'EMAIL_FAILED', flow: 'PIN_RESULT' },
      { at: '2026-12-15T03:15:00Z', action: 'EMAIL_SENT', flow: 'PIN_RESEND', actor: 'แอดมินอีกคน' },
      { at: '2026-12-15T03:19:00Z', action: 'AUTH_TEMP_PIN_SUCCEEDED' },
    ] }, 'APPROVED');
    expect(steps.map(step => step.label)).toEqual([
      'รับคำขอรีเซต PIN', 'ส่งอีเมลแจ้งแอดมินแล้ว 2 ราย', 'แจ้งกลุ่ม LINE ยังยืนยันผลไม่ได้',
      'อนุมัติโดย ผู้อนุมัติคนที่หนึ่ง', 'ส่งอีเมลแจ้งผลไม่สำเร็จ', 'ส่งอีเมลแจ้งผลซ้ำแล้ว โดย แอดมินอีกคน',
      'เข้าสู่ระบบด้วย PIN ชั่วคราวแล้ว', 'ตั้ง PIN ใหม่แล้ว', 'กำหนดหมดอายุ PIN ชั่วคราว',
    ]);
  });

  it('explains delivery, zero scores, question versions and settings using Thai labels', () => {
    const row = { ...event, pin: null, target_name: null, vendor_name: null };
    expect(presentAuditLog({ ...row, category: 'LINE', action: 'LINE_FAILED',
      details: { flow: 'PIN_REQUEST', audience: 'GROUP' } }).summary).toBe('คำขอรีเซต PIN ใหม่ · ผู้รับ กลุ่ม LINE');
    expect(presentAuditLog({ ...row, category: 'EXAMS', action: 'EXAM_FAILED',
      details: { exam_type: 'INDUCTION', score: 0, total_questions: 20 } }).summary).toContain('ได้ 0 จาก 20 คะแนน');
    expect(presentAuditLog({ ...row, category: 'QUESTIONS', action: 'QUESTION_PUBLISHED',
      details: { exam_type: 'WORK_PERMIT', revision_no: 2 } }).summary).toContain('ข้อสอบรุ่นที่ 2');
    expect(presentAuditLog({ ...row, category: 'SYSTEM', action: 'SYSTEM_SETTING_CHANGED',
      details: { setting_key: 'REGISTRATION_INVITATION_REQUIRED', enabled: false } }))
      .toMatchObject({ targetLabel: 'การใช้รหัสเชิญลงทะเบียน', summary: 'ปิดใช้งาน' });
    expect(matchingAuditActions('ล็อกบัญชี')).toContain('AUTH_ACCOUNT_LOCKED');
    expect(matchingAuditActions('ส่งอีเมล')).toContain('EMAIL_UNCONFIRMED');
  });

  it('shows only applicable events for pending, expired and rejected requests', () => {
    const waiting: PinHistory = {
      state: 'WAITING', requested_at: pin.requested_at, reviewer_name: null,
      reviewed_at: null, mail_attempt_at: null, mailed_at: null, expires_at: null,
    };
    expect(pinTimeline(waiting, 'WAITING')).toHaveLength(1);
    expect(pinTimeline(waiting, 'EXPIRED')[1].at).toBe('2026-12-16T03:00:00.000Z');
    const rejected = pinTimeline({ ...waiting, state: 'REJECTED', reviewer_name: 'กิตติ', reviewed_at: pin.reviewed_at }, 'REJECTED');
    expect(rejected).toHaveLength(2);
    expect(rejected[1].label).toBe('ปฏิเสธโดย กิตติ');
  });

  it('uses Bangkok midnight and counts the current date in all preset ranges', () => {
    const before = new Date('2026-12-31T16:59:59Z');
    const after = new Date('2026-12-31T17:00:00Z');
    const day = dailyFilters('total');
    expect(auditDates(day, before)).toEqual({ from: '2026-12-31', to: '2026-12-31' });
    expect(auditDates(day, after)).toEqual({ from: '2027-01-01', to: '2027-01-01' });
    expect(auditDates({ ...day, range: 'YESTERDAY' }, after)).toEqual(auditDates(day, before));
    expect(auditDates({ ...day, range: 'WEEK' }, after)).toEqual({ from: '2026-12-26', to: '2027-01-01' });
    expect(auditDates({ ...day, range: 'MONTH' }, after)).toEqual({ from: '2026-12-03', to: '2027-01-01' });
    expect(auditDates(defaultFilters)).toEqual({ from: '', to: '' });
  });

  it('matches all four daily cards to their complete daily queries', () => {
    const today = { ...defaultFilters, range: 'TODAY' };
    expect(dailyFilters('total')).toEqual(today);
    expect(dailyFilters('pin_requests')).toEqual({ ...today, category: 'PIN_REQUESTS' });
    expect(dailyFilters('notifications')).toEqual({ ...today, category: 'NOTIFICATIONS' });
    expect(dailyFilters('attention')).toEqual({ ...today, attentionOnly: true });
  });

  it('requests one server page with combined filters using IDs only and passes cancellation through', async () => {
    const data = { rows: [event], total: 51, page_size: 50, page: 2, actors: [], attention_count: 51,
      today: { date: '2026-12-16', total: 3, notifications: 2, pin_requests: 1, attention: 0 } };
    const abortSignal = vi.fn().mockResolvedValue({ data, error: null });
    vi.mocked(supabase.rpc).mockReturnValueOnce({ abortSignal } as unknown as ReturnType<typeof supabase.rpc>);
    const signal = new AbortController().signal;
    await expect(getAuditHistory({
      ...defaultFilters, actor: 'actor', status: 'APPROVED', category: 'PIN_REQUESTS', attentionOnly: true,
      person: { id: 'user', name: 'Same Name' }, actorRole: 'ADMIN',
      range: 'CUSTOM', from: '2026-12-14', to: '2026-12-16', search: '  อนุมัติ ',
    }, 2, signal, 50)).resolves.toEqual(data);
    expect(supabase.rpc).toHaveBeenCalledWith('admin_get_audit_history_v2', {
      person_param: 'user', actor_role_param: 'ADMIN',
      category_param: 'PIN_REQUESTS', actor_param: 'actor', status_param: 'APPROVED', attention_only_param: true,
      date_from_param: '2026-12-14', date_to_param: '2026-12-16',
      search_param: 'อนุมัติ', actions_param: expect.arrayContaining(['PIN_REQUEST_ACCEPTED']),
      page_param: 2, page_size_param: 50,
    });
    expect(abortSignal).toHaveBeenCalledWith(signal);
  });
});
