import { matchingAuditActions } from './auditPresentation';
import { supabase } from './supabaseClient';

export const categories = {
  ALL: 'ทุกหมวดหมู่',
  DIRECTORY: 'ผู้ใช้และบริษัททั้งหมด',
  PIN_REQUESTS: 'คำขอรีเซต PIN',
  PIN: 'กิจกรรม PIN ทั้งหมด',
  AUTH: 'การเข้าสู่ระบบ',
  NOTIFICATIONS: 'อีเมลและ LINE',
  EMAIL: 'การส่งอีเมล',
  LINE: 'การส่ง LINE',
  EXAMS: 'การสอบ',
  QUESTIONS: 'คลังข้อสอบ',
  USERS: 'บัญชีผู้ใช้',
  VENDORS: 'บริษัท',
  REGISTRATION: 'การลงทะเบียน',
  ACCESS: 'การอบรมและสิทธิ์เข้าใช้',
  PRIVACY: 'ข้อมูลส่วนบุคคลและการส่งออก',
  SYSTEM: 'ระบบและการตั้งค่า',
} as const;

export const statuses = {
  ALL: 'ทุกผลการดำเนินการ',
  APPROVED: 'อนุมัติแล้ว',
  REJECTED: 'ปฏิเสธแล้ว',
  WAITING: 'รอดำเนินการ',
  PROCESSING: 'กำลังดำเนินการ',
  SUCCESS: 'สำเร็จ',
  FAILED: 'ไม่สำเร็จ',
  UNCONFIRMED: 'ยังไม่ยืนยัน',
  LOCKED: 'ล็อกบัญชี',
  PASSED: 'สอบผ่าน',
  NOT_PASSED: 'สอบไม่ผ่าน',
  EXPIRED: 'หมดอายุ',
  CLOSED: 'ปิดรายการ',
  UNKNOWN: 'ไม่ระบุผล',
} as const;

export const actorRoles = {
  ALL: 'ทุกประเภท',
  ADMIN: 'แอดมิน',
  USER: 'ผู้ใช้ทั่วไป',
  SYSTEM: 'ระบบอัตโนมัติ',
  APPLICANT: 'ผู้ยื่นคำขอ',
  UNKNOWN: 'ไม่ทราบผู้ดำเนินการ',
} as const;

export const dateRanges = {
  ALL: 'ทั้งหมด', TODAY: 'วันนี้', YESTERDAY: 'เมื่อวาน',
  WEEK: '7 วันที่ผ่านมา', MONTH: '30 วันที่ผ่านมา', CUSTOM: 'กำหนดเอง',
} as const;

export type AuditFilters = {
  search: string;
  category: keyof typeof categories;
  actor: string;
  actorRole: keyof typeof actorRoles;
  person: { id: string; name: string } | null;
  range: keyof typeof dateRanges;
  status: keyof typeof statuses;
  attentionOnly: boolean;
  from: string;
  to: string;
};

export type PinHistory = {
  requested_at: string;
  reviewed_at: string | null;
  reviewer_name: string | null;
  expires_at: string | null;
  mail_attempt_at: string | null;
  mailed_at: string | null;
  state: 'WAITING' | 'PROCESSING' | 'APPROVED' | 'REJECTED' | 'CLOSED';
  activity?: {
    at: string;
    action: string;
    actor?: string;
    flow?: 'PIN_REQUEST' | 'PIN_RESULT' | 'PIN_RESEND';
    count?: number;
  }[];
};

export type AuditEvent = {
  id: string;
  action: string;
  created_at: string;
  category: Exclude<AuditFilters['category'], 'ALL' | 'DIRECTORY' | 'PIN_REQUESTS' | 'NOTIFICATIONS'>;
  status: Exclude<AuditFilters['status'], 'ALL'>;
  actor_id: string | null;
  actor_name: string | null;
  actor_role: Exclude<AuditFilters['actorRole'], 'ALL'>;
  target_id: string | null;
  target_name: string | null;
  vendor_name: string | null;
  reference: string | null;
  attention_reason?: string | null;
  details: {
    flow?: string;
    audience?: string;
    attempt?: number;
    failed_attempts?: number;
    locked_until?: string;
    exam_type?: string;
    score?: number;
    total_questions?: number;
    revision_no?: number;
    setting_key?: string;
    section?: 'VENDORS' | 'USERS' | 'SELECTED_USERS';
    changed_fields?: string[];
    enabled?: boolean;
    expires_at?: string;
    program_code?: string;
    report?: string;
    target_count?: number;
    expires_in_hours?: number;
  };
  pin: PinHistory | null;
};

export type AuditPage = {
  today: { date: string; total: number; pin_requests: number; notifications: number; attention: number; critical?: number };
  actors: { id: string; name: string }[];
  rows: AuditEvent[];
  total: number;
  attention_count: number;
  page: number;
  page_size: number;
};

export const defaultFilters: AuditFilters = {
  search: '', category: 'ALL', actor: '', status: 'ALL', from: '', to: '', attentionOnly: false,
  actorRole: 'ALL', person: null, range: 'ALL',
};

export type DailyMetric = 'total' | 'pin_requests' | 'notifications' | 'attention';
export const dailyFilters = (metric: DailyMetric): AuditFilters => ({
  ...defaultFilters, range: 'TODAY',
  category: metric === 'pin_requests' ? 'PIN_REQUESTS' : metric === 'notifications' ? 'NOTIFICATIONS' : 'ALL',
  attentionOnly: metric === 'attention',
});

// Resolve relative dates on each request, including manual refresh after Bangkok midnight.
const bangkokCalendar = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
});
export function auditDates(filters: AuditFilters, now = new Date()) {
  if (filters.range === 'CUSTOM') return { from: filters.from, to: filters.to };
  if (filters.range === 'ALL') return { from: '', to: '' };
  const today = bangkokCalendar.format(now);
  const offset = { TODAY: 0, YESTERDAY: 1, WEEK: 6, MONTH: 29 }[filters.range];
  const from = new Date(Date.parse(today + 'T00:00:00Z') - offset * 86400000).toISOString().slice(0, 10);
  return { from, to: filters.range === 'YESTERDAY' ? from : today };
}

export type AuditPageSize = 20 | 50 | 100;
export async function getAuditHistory(filters: AuditFilters, page: number, signal: AbortSignal, pageSize: AuditPageSize = 20): Promise<AuditPage> {
  const search = filters.search.trim();
  const actions = matchingAuditActions(search);
  const { from, to } = auditDates(filters);
  const { data, error } = await supabase.rpc('admin_get_audit_history_v2', {
    search_param: search,
    category_param: filters.category,
    actor_param: filters.actor || null,
    actor_role_param: filters.actorRole,
    person_param: filters.person?.id || null,
    date_from_param: from || null,
    date_to_param: to || null,
    status_param: filters.status,
    attention_only_param: filters.attentionOnly,
    actions_param: actions.length ? actions : null,
    page_param: page,
    page_size_param: pageSize,
  }).abortSignal(signal);
  if (error) throw error;
  if (!Array.isArray(data?.rows) || !Array.isArray(data?.actors) || !Number.isInteger(data.total)
    || !Number.isInteger(data.attention_count) || data.attention_count < 0 || data.attention_count > data.total
    || !/^\d{4}-\d{2}-\d{2}$/.test(data.today?.date)
    || !['total', 'pin_requests', 'notifications', 'attention'].every(key => Number.isInteger(data.today[key]) && data.today[key] >= 0)
    || data.page_size !== pageSize || data.page !== page) {
    throw new Error('Invalid audit response');
  }
  return data as AuditPage;
}

// Historical requests are read from saved timestamps. A missing receipt does
// not prove failure, and a closed record does not prove a successful login.
export function pinTimeline(pin: PinHistory, status: AuditEvent['status']) {
  const steps = [{ label: 'รับคำขอรีเซต PIN', at: pin.requested_at }];
  if (pin.reviewed_at) {
    const verb = pin.state === 'REJECTED' ? 'ปฏิเสธ' : 'อนุมัติ';
    steps.push({
      label: pin.reviewer_name ? verb + 'โดย ' + pin.reviewer_name : verb + 'คำขอแล้ว (ไม่พบชื่อผู้ดำเนินการ)',
      at: pin.reviewed_at,
    });
  }
  const activity = pin.activity ?? [];
  const resultMail = activity.filter(item => item.flow === 'PIN_RESULT' || item.flow === 'PIN_RESEND');
  if (pin.mailed_at && !resultMail.some(item => item.action === 'EMAIL_SENT')) {
    steps.push({ label: 'ส่งอีเมลแจ้งผลแล้ว', at: pin.mailed_at });
  } else if (!pin.mailed_at && pin.mail_attempt_at && !resultMail.length) {
    steps.push({ label: 'พยายามส่งอีเมล ยังไม่มีผลยืนยัน', at: pin.mail_attempt_at });
  }
  for (const item of activity) {
    let label = '';
    switch (item.action) {
      case 'AUTH_TEMP_PIN_SUCCEEDED': label = 'เข้าสู่ระบบด้วย PIN ชั่วคราวแล้ว'; break;
      case 'PIN_CHANGED': label = 'ตั้ง PIN ใหม่แล้ว'; break;
      case 'PIN_REQUEST_EXPIRED': label = 'ระบบปิดคำขอที่หมดอายุ'; break;
      case 'PIN_REQUEST_CLOSED': label = 'ระบบปิดคำขอ'; break;
      default: {
        if (!item.flow || !/^(LINE|EMAIL)_(SENT|FAILED|UNCONFIRMED)$/.test(item.action)) continue;
        const verb = item.action.startsWith('LINE_') ? 'แจ้งกลุ่ม LINE'
          : item.flow === 'PIN_REQUEST' ? 'ส่งอีเมลแจ้งแอดมิน'
          : item.flow === 'PIN_RESEND' ? 'ส่งอีเมลแจ้งผลซ้ำ' : 'ส่งอีเมลแจ้งผล';
        const outcome = item.action.endsWith('_SENT') ? 'แล้ว'
          : item.action.endsWith('_FAILED') ? 'ไม่สำเร็จ' : ' ยังยืนยันผลไม่ได้';
        const recipients = item.flow === 'PIN_REQUEST' && item.action.startsWith('EMAIL_') && item.count
          ? ' ' + item.count + ' ราย' : '';
        label = verb + outcome + recipients + (item.flow === 'PIN_RESEND' && item.actor ? ' โดย ' + item.actor : '');
      }
    }
    steps.push({ label, at: item.at });
  }
  if (pin.expires_at) steps.push({ label: 'กำหนดหมดอายุ PIN ชั่วคราว', at: pin.expires_at });
  if (status === 'EXPIRED' && !pin.reviewed_at && Number.isFinite(Date.parse(pin.requested_at))) {
    steps.push({ label: 'คำขอหมดอายุโดยไม่มีผู้อนุมัติ', at: new Date(Date.parse(pin.requested_at) + 86400000).toISOString() });
  }
  return steps.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
