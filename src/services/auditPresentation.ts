import type { AuditLog } from '../types';
import type { AuditEvent } from './adminAuditHistory';

type AuditDetails = Record<string, unknown>;

export interface AuditPresentation {
  actionLabel: string;
  targetLabel: string;
  summary: string;
  actorLabel: string;
  technicalReference: string;
  tone: 'blue' | 'emerald' | 'amber' | 'red' | 'violet' | 'slate';
}

const ACTION_LABELS: Record<string, { label: string; tone: AuditPresentation['tone'] }> = {
  AUTH_LOGIN_SUCCEEDED: { label: 'เข้าสู่ระบบสำเร็จ', tone: 'emerald' },
  AUTH_LOGIN_FAILED: { label: 'เข้าสู่ระบบไม่สำเร็จ', tone: 'amber' },
  AUTH_ACCOUNT_LOCKED: { label: 'ระบบล็อกบัญชีชั่วคราว', tone: 'red' },
  AUTH_TEMP_PIN_SUCCEEDED: { label: 'เข้าสู่ระบบด้วย PIN ชั่วคราว', tone: 'blue' },
  PIN_CHANGED: { label: 'เปลี่ยน PIN แล้ว', tone: 'emerald' },
  PIN_SETUP_COMPLETED: { label: 'ตั้ง PIN ครั้งแรก', tone: 'emerald' },
  PIN_REQUEST_EXPIRED: { label: 'ปิดคำขอรีเซต PIN ที่หมดอายุ', tone: 'amber' },
  PIN_REQUEST_CLOSED: { label: 'ปิดคำขอรีเซต PIN', tone: 'slate' },
  EMAIL_SENT: { label: 'ส่งอีเมลสำเร็จ', tone: 'emerald' },
  EMAIL_FAILED: { label: 'ส่งอีเมลไม่สำเร็จ', tone: 'red' },
  EMAIL_UNCONFIRMED: { label: 'ยังยืนยันผลการส่งอีเมลไม่ได้', tone: 'amber' },
  LINE_SENT: { label: 'ส่งข้อความ LINE สำเร็จ', tone: 'emerald' },
  LINE_FAILED: { label: 'ส่งข้อความ LINE ไม่สำเร็จ', tone: 'red' },
  LINE_UNCONFIRMED: { label: 'ยังยืนยันผลการส่ง LINE ไม่ได้', tone: 'amber' },
  USER_REGISTRATION_COMPLETED: { label: 'ลงทะเบียนผู้ใช้สำเร็จ', tone: 'emerald' },
  USER_PROFILE_UPDATED: { label: 'ผู้ใช้แก้ไขข้อมูลส่วนตัว', tone: 'blue' },
  EXTERNAL_REGISTRATION_APPLICATION_SUBMITTED: { label: 'ยื่นคำขอลงทะเบียน', tone: 'blue' },
  EXTERNAL_REGISTRATION_APPLICATION_RESUBMITTED: { label: 'แก้ไขและส่งคำขอลงทะเบียนอีกครั้ง', tone: 'blue' },
  EXAM_STARTED: { label: 'เริ่มทำข้อสอบ', tone: 'blue' },
  EXAM_PASSED: { label: 'ส่งข้อสอบและสอบผ่าน', tone: 'emerald' },
  EXAM_FAILED: { label: 'ส่งข้อสอบและสอบไม่ผ่าน', tone: 'slate' },
  QUESTION_CREATED: { label: 'สร้างข้อสอบ', tone: 'emerald' },
  QUESTION_SAVED: { label: 'แก้ไขข้อสอบ', tone: 'blue' },
  QUESTION_PUBLISHED: { label: 'เผยแพร่ข้อสอบ', tone: 'emerald' },
  QUESTION_UNPUBLISHED: { label: 'ยกเลิกการเผยแพร่ข้อสอบ', tone: 'amber' },
  QUESTION_RESTORED: { label: 'คืนค่าข้อสอบจากรุ่นก่อน', tone: 'blue' },
  QUESTION_DELETED: { label: 'ลบข้อสอบ', tone: 'red' },
  WORK_PERMIT_ISSUED: { label: 'ออกใบอนุญาตทำงาน', tone: 'emerald' },
  WORK_PERMIT_EXPIRED: { label: 'ใบอนุญาตทำงานหมดอายุ', tone: 'slate' },
  WORK_PERMIT_REVOKED: { label: 'เพิกถอนใบอนุญาตทำงาน', tone: 'red' },
  SUPPLIER_PASS_ISSUED: { label: 'ออกบัตร Supplier Pass', tone: 'emerald' },
  SUPPLIER_PASS_REVOKED: { label: 'เพิกถอนบัตร Supplier Pass', tone: 'red' },
  SYSTEM_SETTING_CHANGED: { label: 'เปลี่ยนการตั้งค่าระบบ', tone: 'amber' },
  PIN_REQUEST_SUBMITTED: { label: 'ส่งคำขอรีเซต PIN', tone: 'blue' },
  PIN_REQUEST_ACCEPTED: { label: 'อนุมัติคำขอรีเซต PIN', tone: 'emerald' },
  PIN_REQUEST_REJECTED: { label: 'ปฏิเสธคำขอรีเซต PIN', tone: 'red' },
  ADMIN_PIN_RESET_ACTIVATION_RECOVERED: { label: 'ดำเนินการรีเซต PIN ที่ค้างไว้สำเร็จ', tone: 'emerald' },
  USER_PIN_RESET: { label: 'ผู้ใช้รีเซต PIN ด้วยตนเอง', tone: 'violet' },
  ADMIN_REGISTRATION_INVITATION_ISSUED: { label: 'ออกรหัสเชิญลงทะเบียน', tone: 'blue' },
  ADMIN_AUTH_PROFILE_RELINKED: { label: 'แอดมินเชื่อมบัญชีผู้ใช้กับข้อมูลเข้าสู่ระบบอีกครั้ง', tone: 'violet' },
  LEGACY_AUTH_PROFILE_RELINKED: { label: 'เชื่อมบัญชีเดิมกับข้อมูลเข้าสู่ระบบอีกครั้ง', tone: 'violet' },
  EDIT_USER: { label: 'แก้ไขข้อมูลผู้ใช้งาน', tone: 'blue' },
  DELETE_USER: { label: 'ลบข้อมูลผู้ใช้งาน', tone: 'red' },
  CREATE_USER: { label: 'เพิ่มผู้ใช้งานใหม่', tone: 'emerald' },
  BAN_USER: { label: 'ระงับบัญชีผู้ใช้งาน', tone: 'red' },
  UNBAN_USER: { label: 'ยกเลิกการระงับบัญชี', tone: 'emerald' },
  RESET_TRAINING: { label: 'รีเซตสถานะการอบรม', tone: 'amber' },
  CREATE_VENDOR: { label: 'เพิ่มบริษัทใหม่', tone: 'emerald' },
  EDIT_VENDOR: { label: 'แก้ไขข้อมูลบริษัท', tone: 'blue' },
  DELETE_VENDOR: { label: 'ลบข้อมูลบริษัท', tone: 'red' },
  VENDOR_APPROVED: { label: 'อนุมัติบริษัท', tone: 'emerald' },
  VENDOR_REJECTED: { label: 'ปฏิเสธคำขอของบริษัท', tone: 'red' },
  EXPORT: { label: 'ส่งออกข้อมูล', tone: 'blue' },
  ADMIN_DIRECTORY_EXPORTED: { label: 'สร้างไฟล์ Excel ส่งออกข้อมูล', tone: 'blue' },
  ADMIN_USER_CREATED: { label: 'เพิ่มผู้ใช้งานใหม่', tone: 'emerald' },
  ADMIN_USER_DELETED: { label: 'ลบข้อมูลผู้ใช้งาน', tone: 'red' },
  ADMIN_USER_ARCHIVED: { label: 'ระงับบัญชีผู้ใช้งาน', tone: 'red' },
  ADMIN_USER_REACTIVATED: { label: 'เปิดใช้งานบัญชีอีกครั้ง', tone: 'emerald' },
  ADMIN_USER_UPDATED: { label: 'แก้ไขข้อมูลผู้ใช้งาน', tone: 'blue' },
  ADMIN_INDUCTION_RESET: { label: 'รีเซตสถานะการอบรม', tone: 'amber' },
  ADMIN_PIN_RESET: { label: 'รีเซต PIN ผู้ใช้งาน', tone: 'violet' },
  ADMIN_USER360_UPDATED: { label: 'แก้ไขข้อมูล User 360', tone: 'blue' },
  ADMIN_USER360_FEATURE_TOGGLED: { label: 'เปลี่ยนสถานะ User 360', tone: 'amber' },
  ADMIN_TRAINING_PROGRAM_ADDED: { label: 'เพิ่มโปรแกรมอบรม', tone: 'emerald' },
  ADMIN_TRAINING_PROGRAM_REMOVED: { label: 'ถอดโปรแกรมอบรม', tone: 'red' },
  ADMIN_SUPPLIER_ACCESS_CHANGED: { label: 'แก้ไขสิทธิ์ Supplier / Outsource', tone: 'amber' },
  ADMIN_SUPPLIER_PASS_REVOKED: { label: 'เพิกถอน Supplier Pass เดิม', tone: 'red' },
  ADMIN_NATIONAL_ID_REVEAL_SUCCEEDED: { label: 'เปิดดูเลขบัตรประชาชน', tone: 'violet' },
  ADMIN_NATIONAL_ID_REVEAL_DENIED: { label: 'ปฏิเสธการเปิดดูเลขบัตร', tone: 'red' },
  ADMIN_NATIONAL_ID_EXPORT_SUCCEEDED: { label: 'ส่งออกเลขบัตรประชาชน', tone: 'violet' },
  ADMIN_NATIONAL_ID_EXPORT_DENIED: { label: 'ปฏิเสธการส่งออกเลขบัตร', tone: 'red' },
  ADMIN_NATIONAL_ID_CORRECTION_PREPARED: { label: 'เตรียมแก้เลขบัตรประชาชน', tone: 'amber' },
  ADMIN_NATIONAL_ID_CORRECTION_DENIED: { label: 'ปฏิเสธการแก้เลขบัตรประชาชน', tone: 'red' },
  ADMIN_NATIONAL_ID_CORRECTION_COMPLETED: { label: 'แก้เลขบัตรประชาชนสำเร็จ', tone: 'emerald' },
  ADMIN_NATIONAL_ID_CORRECTION_ROLLED_BACK: { label: 'ย้อนคืนการแก้เลขบัตร', tone: 'amber' },
  ADMIN_NATIONAL_ID_CORRECTION_RECOVERY_REQUIRED: { label: 'ต้องกู้คืนการแก้เลขบัตร', tone: 'red' },
  ADMIN_VENDOR_CREATED: { label: 'เพิ่มบริษัทใหม่', tone: 'emerald' },
  ADMIN_VENDOR_DELETED: { label: 'ลบข้อมูลบริษัท', tone: 'red' },
  ADMIN_VENDOR_ARCHIVED: { label: 'เก็บบริษัทออกจากรายการใช้งาน', tone: 'red' },
  ADMIN_VENDOR_UPDATED: { label: 'แก้ไขข้อมูลบริษัท', tone: 'blue' },
  EXTERNAL_REGISTRATION_EMAIL_RECIPIENT_ADDED: { label: 'เพิ่มผู้รับอีเมลแจ้งเตือน', tone: 'emerald' },
  EXTERNAL_REGISTRATION_EMAIL_RECIPIENT_UPDATED: { label: 'แก้ไขผู้รับอีเมลแจ้งเตือน', tone: 'blue' },
  EXTERNAL_REGISTRATION_EMAIL_RECIPIENT_DISABLED: { label: 'ปิดผู้รับอีเมลแจ้งเตือน', tone: 'red' },
  EXTERNAL_REGISTRATION_FEATURE_TOGGLED: { label: 'เปลี่ยนสถานะระบบรับสมัครภายนอก', tone: 'amber' },
  EXTERNAL_REGISTRATION_APPLICATION_UNDER_REVIEW: { label: 'รับคำขอไว้ตรวจสอบ', tone: 'blue' },
  EXTERNAL_REGISTRATION_APPLICATION_NEED_MORE_INFO: { label: 'ขอข้อมูลเพิ่มเติม', tone: 'amber' },
  EXTERNAL_REGISTRATION_APPLICATION_APPROVED: { label: 'อนุมัติคำขอลงทะเบียน', tone: 'emerald' },
  EXTERNAL_REGISTRATION_APPLICATION_REJECTED: { label: 'ปฏิเสธคำขอลงทะเบียน', tone: 'red' },
  EXTERNAL_REGISTRATION_APPLICATION_CANCELLED: { label: 'ยกเลิกคำขอลงทะเบียน', tone: 'red' },
  EXTERNAL_REGISTRATION_APPLICATION_DELETED: { label: 'นำคำขอออกจากรายการ', tone: 'red' },
  ORPHANED_AUTH_PROFILE_REPAIRED: { label: 'ซ่อมแซมบัญชีที่เชื่อมต่อไม่สมบูรณ์', tone: 'violet' },
  DUPLICATE_AUTH_PROFILE_ARCHIVED: { label: 'จัดเก็บบัญชีซ้ำ', tone: 'amber' },
};

const FIELD_LABELS: Record<string, string> = {
  avatar_url: 'รูปโปรไฟล์',
  name: 'ชื่อ',
  age: 'อายุ',
  date_of_birth: 'วันเกิด',
  nationality: 'สัญชาติ',
  vendor_id: 'บริษัท',
  role: 'สิทธิ์การใช้งาน',
  is_active: 'สถานะบัญชี',
  induction_expiry: 'วันหมดอายุการอบรม',
  pdpa_agreed: 'การยอมรับ PDPA',
  status: 'สถานะ',
  programs: 'โปรแกรมอบรม',
  participant_type: 'ประเภทผู้เข้าร่วม',
  work_type: 'ประเภทงาน',
  access_start_date: 'วันเริ่มสิทธิ์',
  access_end_date: 'วันสิ้นสุดสิทธิ์',
  program_code: 'โปรแกรมอบรม',
  national_id: 'เลขบัตรประชาชน',
  email: 'อีเมล',
  phone: 'เบอร์โทรศัพท์',
  is_enabled: 'สถานะการเปิดใช้งาน',
  is_archived: 'สถานะการจัดเก็บ',
  archived_at: 'การเก็บข้อมูล',
  expires_at: 'เวลาหมดอายุ',
  passed_at: 'เวลาที่ผ่านการอบรม',
  granted_at: 'เวลาที่ให้สิทธิ์',
  revoked_at: 'เวลาที่ถอนสิทธิ์',
  reason: 'เหตุผล',
};

const SETTINGS: Record<string, string> = {
  PASSING_SCORE_INDUCTION: 'เกณฑ์ผ่านการอบรมความปลอดภัย',
  PASSING_SCORE_WORK_PERMIT: 'เกณฑ์ผ่านการสอบใบอนุญาตทำงาน',
  PASSING_SCORE_SUPPLIER_OUTSOURCE: 'เกณฑ์ผ่านการสอบ Supplier / Outsource',
  SUPPLIER_OUTSOURCE_VALIDITY_DAYS: 'อายุบัตร Supplier Pass',
  SUPPLIER_OUTSOURCE_ENABLED: 'ระบบ Supplier / Outsource',
  REGISTRATION_INVITATION_REQUIRED: 'การใช้รหัสเชิญลงทะเบียน',
  manual_url: 'ลิงก์คู่มือการใช้งาน',
  support_url: 'ลิงก์แจ้งปัญหา',
};

const COURSES: Record<string, string> = {
  INDUCTION: 'อบรมความปลอดภัยเบื้องต้น', WORK_PERMIT: 'ใบอนุญาตทำงาน', SUPPLIER_OUTSOURCE: 'Supplier / Outsource',
};
const FLOWS: Record<string, string> = {
  ...COURSES, PIN_REQUEST: 'คำขอรีเซต PIN ใหม่', PIN_RESULT: 'ผลการรีเซต PIN', PIN_RESEND: 'ส่งผลการรีเซต PIN ซ้ำ',
  ADMIN_NOTICE: 'แจ้งเตือนแอดมิน', ADMIN_SUPPLIER: 'แจ้งสิทธิ์ Supplier / Outsource',
  REGISTRATION_ADMIN: 'คำขอลงทะเบียนใหม่', REGISTRATION_RECEIVED: 'ยืนยันการรับคำขอลงทะเบียน',
  REGISTRATION_RESULT: 'ผลการพิจารณาลงทะเบียน', REGISTRATION_TEST: 'ทดสอบการส่งอีเมลลงทะเบียน',
};
const AUDIENCES: Record<string, string> = {
  GROUP: 'กลุ่ม LINE', DIRECT: 'ผู้ใช้ทาง LINE ส่วนตัว', ADMIN: 'แอดมิน', APPLICANT: 'ผู้ยื่นคำขอ', USER: 'ผู้ใช้',
};

// Match the same Thai labels the administrator sees, across every server page.
export const matchingAuditActions = (term: string) => {
  const query = term.toLowerCase().replace(/\s/g, '');
  if (!query) return [];
  return Object.keys(ACTION_LABELS).filter(key => {
    const label = ACTION_LABELS[key].label + (key === 'ADMIN_USER_UPDATED' ? ' เปลี่ยนสิทธิ์ผู้ใช้งาน' : '');
    return label.toLowerCase().replace(/\s/g, '').includes(query);
  });
};

const parseDetails = (value: AuditLog['details'] | AuditEvent['details']): AuditDetails => {
  if (!value) return {};
  if (typeof value === 'object') return value as unknown as AuditDetails;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed as AuditDetails : {};
  } catch {
    return {};
  }
};

const getTargetLabel = (log: AuditLog | AuditEvent) => {
  if ('target_name' in log) {
    const { setting_key, exam_type, flow, section } = log.details;
    if (section === 'VENDORS') return 'รายชื่อบริษัท';
    if (section === 'USERS') return 'รายชื่อผู้ใช้';
    if (section === 'SELECTED_USERS') return 'รายชื่อผู้ใช้ที่เลือก';
    if (setting_key && Object.hasOwn(SETTINGS, setting_key)) return SETTINGS[setting_key];
    if (log.target_name) return log.target_name;
    if (log.vendor_name) return log.vendor_name;
    if (flow && Object.hasOwn(FLOWS, flow)) return FLOWS[flow];
    if (exam_type && Object.hasOwn(COURSES, exam_type)) return COURSES[exam_type];
    if (log.category === 'QUESTIONS') return 'คลังข้อสอบ';
    if (log.category === 'AUTH' || log.category === 'PIN') return 'บัญชีผู้ใช้งาน';
    if (log.action.startsWith('EXTERNAL_REGISTRATION_APPLICATION_')) return 'คำขอลงทะเบียน';
  } else if (log.action.startsWith('EXTERNAL_REGISTRATION_APPLICATION_')) return `คำขอ ${log.target}`;
  if (log.action.includes('EMAIL_RECIPIENT')) return 'ผู้รับอีเมลแจ้งเตือน';
  if (log.action === 'EXTERNAL_REGISTRATION_FEATURE_TOGGLED') return 'ระบบรับสมัครบุคคลภายนอก';
  if (log.action === 'ADMIN_USER360_FEATURE_TOGGLED') return 'ระบบ Admin User 360';
  if (log.action.includes('NATIONAL_ID_')) return 'ข้อมูลระบุตัวตนที่ได้รับการคุ้มครอง';
  if (log.action.includes('TRAINING') || log.action.includes('SUPPLIER_') || log.action.includes('INDUCTION')) return 'สิทธิ์และประวัติการอบรม';
  if (log.action.includes('VENDOR')) return 'ข้อมูลบริษัท';
  if (log.action.includes('USER') || log.action.includes('PIN_RESET') || log.action.startsWith('PIN_REQUEST_')) return 'ข้อมูลผู้ใช้งาน';
  if (log.action.includes('AUTH_PROFILE')) return 'บัญชีผู้ใช้งาน';
  return 'รายการระบบ';
};

const getSummary = (log: AuditLog | AuditEvent, details: AuditDetails) => {
  if ('category' in log) {
    const { flow, audience, exam_type, score, total_questions, revision_no, enabled } = log.details;
    if (flow && Object.hasOwn(FLOWS, flow)) {
      return FLOWS[flow] + (audience && Object.hasOwn(AUDIENCES, audience) ? ' · ผู้รับ ' + AUDIENCES[audience] : '');
    }
    if (log.category === 'QUESTIONS' || log.category === 'EXAMS') {
      const parts = [];
      if (exam_type && Object.hasOwn(COURSES, exam_type)) parts.push(COURSES[exam_type]);
      if (revision_no) parts.push('ข้อสอบรุ่นที่ ' + revision_no);
      if (typeof score === 'number' && total_questions) parts.push('ได้ ' + score + ' จาก ' + total_questions + ' คะแนน');
      return parts.join(' · ');
    }
    if (log.action === 'SYSTEM_SETTING_CHANGED' && typeof enabled === 'boolean') return enabled ? 'เปิดใช้งาน' : 'ปิดใช้งาน';
  }
  const fields = Array.isArray(details.changed_fields)
    ? details.changed_fields.filter((field): field is string => typeof field === 'string' && field !== 'record_created' && field !== 'record_deleted')
    : [];
  if (log.action === 'ADMIN_USER_UPDATED' && fields.includes('role')) return 'เปลี่ยนสิทธิ์ระหว่างผู้ใช้งานทั่วไปและผู้ดูแลระบบ';
  const labels = fields.filter(field => Object.hasOwn(FIELD_LABELS, field)).map(field => FIELD_LABELS[field]);
  if (labels.length > 0) return `เปลี่ยนข้อมูล${new Intl.ListFormat('th').format(labels)}`;
  if (log.action === 'EXTERNAL_REGISTRATION_FEATURE_TOGGLED' && typeof details.enabled === 'boolean') return details.enabled ? 'เปิดรับคำขอลงทะเบียนจากบุคคลภายนอก' : 'ปิดรับคำขอลงทะเบียนจากบุคคลภายนอก';
  if (log.action === 'ADMIN_USER360_FEATURE_TOGGLED' && typeof details.enabled === 'boolean') return details.enabled ? 'เปิดใช้งาน Admin User 360' : 'ปิดใช้งานและกลับไปใช้ Edit Profile เดิม';
  if (log.action === 'ADMIN_REGISTRATION_INVITATION_ISSUED' && details.expires_in_hours === 24) return 'รหัสเชิญมีอายุ 24 ชั่วโมง';
  if (log.action.startsWith('ADMIN_PIN_RESET') && typeof details.expires_at === 'string' && Number.isFinite(Date.parse(details.expires_at))) return `PIN ชั่วคราวใช้ได้ถึง ${new Date(details.expires_at).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })} น.`;
  if ('pin' in log && log.pin) {
    if (log.pin.state === 'REJECTED') return 'ปฏิเสธคำขอโดยไม่ได้เปลี่ยน PIN';
    if (log.pin.expires_at) return 'ออก PIN ชั่วคราวแล้ว ดูกำหนดหมดอายุในลำดับเหตุการณ์';
    if (log.status === 'PROCESSING') return 'แอดมินอนุมัติแล้ว ระบบยังไม่ได้ยืนยันการรีเซต PIN';
    if (log.status === 'WAITING') return 'รอแอดมินตรวจสอบคำขอ';
    if (log.status === 'EXPIRED') return 'คำขอเกินกำหนด 24 ชั่วโมง';
    if (log.status === 'CLOSED') return 'ปิดคำขอแล้ว ระบบไม่ได้บันทึกเหตุผลที่ปิด';
  }
  return '';
};

export const presentAuditLog = (log: AuditLog | AuditEvent): AuditPresentation => {
  const details = parseDetails(log.details);
  const mapped = Object.hasOwn(ACTION_LABELS, log.action) ? ACTION_LABELS[log.action] : { label: 'กิจกรรมอื่นในระบบ', tone: 'slate' as const };
  const roleChanged = log.action === 'ADMIN_USER_UPDATED'
    && Array.isArray(details.changed_fields)
    && details.changed_fields.includes('role');
  return {
    actionLabel: roleChanged ? 'เปลี่ยนสิทธิ์ผู้ใช้งาน' : mapped.label,
    targetLabel: getTargetLabel(log),
    summary: getSummary(log, details),
    actorLabel: 'actor_name' in log
      ? log.actor_name || (log.action === 'PIN_REQUEST_SUBMITTED' ? 'ผู้ยื่นคำขอ' : 'ไม่พบชื่อผู้ดำเนินการ')
      : log.admin_email === 'system@migration.local' ? 'ระบบอัตโนมัติ' : log.admin_email,
    technicalReference: `${log.action} · ${'target' in log ? log.target : log.id}`,
    tone: roleChanged ? 'violet' : mapped.tone,
  };
};
