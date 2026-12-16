import {
  BookOpen, Building2, ClipboardCheck, ClipboardList, GraduationCap, KeyRound,
  LockKeyhole, LogIn, Mail, MessageCircle, Settings, TriangleAlert, UserRound,
} from 'lucide-react';
import { actorRoles, statuses, type AuditEvent } from '../services/adminAuditHistory';

const day = new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeZone: 'Asia/Bangkok' });
const clock = new Intl.DateTimeFormat('th-TH', { timeStyle: 'medium', timeZone: 'Asia/Bangkok' });
const icons = {
  PIN: KeyRound, USERS: UserRound, VENDORS: Building2, REGISTRATION: ClipboardList,
  ACCESS: GraduationCap, PRIVACY: LockKeyhole, SYSTEM: Settings,
  AUTH: LogIn, EMAIL: Mail, LINE: MessageCircle, EXAMS: ClipboardCheck, QUESTIONS: BookOpen,
};
const statusColors = {
  APPROVED: 'text-emerald-800 bg-emerald-50', SUCCESS: 'text-emerald-800 bg-emerald-50',
  WAITING: 'text-amber-900 bg-amber-50', PROCESSING: 'text-blue-800 bg-blue-50',
  REJECTED: 'text-rose-800 bg-rose-50', FAILED: 'text-rose-800 bg-rose-50',
  LOCKED: 'text-rose-800 bg-rose-50', UNCONFIRMED: 'text-amber-900 bg-amber-50',
  PASSED: 'text-emerald-800 bg-emerald-50', NOT_PASSED: 'text-slate-700 bg-slate-100',
  CLOSED: 'text-slate-700 bg-slate-100', EXPIRED: 'text-slate-700 bg-slate-100', UNKNOWN: 'text-slate-700 bg-slate-100',
};
export const reviewReasons: Record<string, [string, string]> = {
  ACCOUNT_LOCKED: ['บัญชีถูกล็อก', 'ตรวจสอบการเข้าสู่ระบบก่อนถูกล็อก และยืนยันตัวตนผู้ใช้ก่อนช่วยรีเซต PIN'],
  REPEATED_FAILURE: ['เข้าสู่ระบบไม่สำเร็จหลายครั้ง', 'ตรวจสอบเหตุการณ์ถัดไปของบัญชีนี้ว่าผู้ใช้เข้าสู่ระบบได้แล้วหรือยัง'],
  DELIVERY_FAILED: ['ส่งไม่สำเร็จ', 'ตรวจสอบประวัติการส่งครั้งถัดไปและช่องทางติดต่อก่อนส่งซ้ำ'],
  DELIVERY_UNKNOWN: ['ยังยืนยันการส่งไม่ได้', 'ผู้รับอาจได้รับข้อความแล้ว ควรตรวจสอบก่อนส่งซ้ำ'],
  RECOVERY: ['การแก้ไขข้อมูลขัดข้อง', 'ตรวจสอบสถานะข้อมูลล่าสุดและประวัติการกู้คืนก่อนแก้ไขอีกครั้ง'],
  ACCESS_DENIED: ['ระบบปฏิเสธการเข้าถึงข้อมูล', 'ตรวจสอบสิทธิ์และวัตถุประสงค์ของผู้ดำเนินการ'],
  PIN_STALLED: ['รีเซต PIN ค้างเกิน 2 นาที', 'เปิดหน้าคำขอรีเซต PIN เพื่อตรวจสอบสถานะล่าสุด'],
  PIN_UNSENT: ['ยังไม่มีผลยืนยันอีเมลแจ้ง PIN', 'ตรวจสอบประวัติการส่งและเวลาหมดอายุของ PIN ก่อนส่งอีเมลซ้ำ'],
};

export function Timestamp({ value, stacked = false }: { value: string; stacked?: boolean }) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return <span>ไม่พบเวลา</span>;
  return <time dateTime={value} className="text-xs leading-5 text-slate-600">
    {day.format(date)} <span className={stacked ? 'tabular-nums xl:block' : 'tabular-nums'}>{clock.format(date)} น.</span>
  </time>;
}


export function formatReference(item: AuditEvent) {
  if (!item.reference) return '';
  return /^[0-9A-F]{8}$/.test(item.reference) ? '#' + item.reference : item.reference;
}

const roleColors = {
  ADMIN: 'text-violet-800 bg-violet-50', USER: 'text-blue-800 bg-blue-50',
  SYSTEM: 'text-slate-700 bg-slate-100', APPLICANT: 'text-teal-800 bg-teal-50',
  UNKNOWN: 'text-amber-900 bg-amber-50',
};

export function RoleBadge({ role }: { role: AuditEvent['actor_role'] }) {
  const current = role === 'ADMIN' || role === 'USER';
  return <span title={current ? 'บทบาทปัจจุบันของบัญชี' : undefined}
    className={`inline-flex w-fit rounded-md px-1.5 py-0.5 text-[11px] font-semibold leading-4 ${roleColors[role]}`}>
    {actorRoles[role]}
  </span>;
}

export function StatusBadge({ status }: { status: AuditEvent['status'] }) {
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${statusColors[status]}`}>
    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />{statuses[status]}
  </span>;
}

const categoryColors = {
  AUTH: 'bg-blue-50 text-blue-700',
  PIN: 'bg-violet-50 text-violet-700', PRIVACY: 'bg-violet-50 text-violet-700',
  EMAIL: 'bg-sky-50 text-sky-700', LINE: 'bg-cyan-50 text-cyan-800',
  ACCESS: 'bg-emerald-50 text-emerald-700', EXAMS: 'bg-emerald-50 text-emerald-700',
  REGISTRATION: 'bg-blue-50 text-blue-700', SYSTEM: 'bg-slate-100 text-slate-700',
  USERS: 'bg-orange-50 text-orange-800', VENDORS: 'bg-orange-50 text-orange-800',
  QUESTIONS: 'bg-orange-50 text-orange-800',
};

export function ActivityIcon({ item, compact }: { item: AuditEvent; compact: boolean }) {
  const flagged = item.attention_reason;
  const Icon = flagged ? TriangleAlert : icons[item.category] || Settings;
  const tone = flagged ? (flagged === 'ACCOUNT_LOCKED' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-800')
    : categoryColors[item.category];
  return <span className={`inline-flex shrink-0 items-center justify-center rounded-xl ${compact ? 'h-7 w-7' : 'h-9 w-9'} ${tone}`}>
    <Icon size={compact ? 15 : 18} aria-hidden="true" />
  </span>;
}
