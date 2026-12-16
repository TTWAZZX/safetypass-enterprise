import { ChevronRight, Rows3 } from 'lucide-react';
import type { AuditEvent, AuditPage, AuditPageSize } from '../services/adminAuditHistory';
import { presentAuditLog } from '../services/auditPresentation';
import { ActivityIcon, formatReference, reviewReasons, RoleBadge, StatusBadge, Timestamp } from './AuditEventMeta';

const columns = 'xl:grid xl:grid-cols-[7rem_minmax(0,1.45fr)_minmax(0,1fr)_minmax(0,1.1fr)_9rem] xl:items-center xl:gap-3';
type Actions = {
  compact: boolean;
  onPerson: (id: string, name: string) => void;
  onDetails: (row: AuditEvent) => void;
};

function Person({ id, name, onPerson }: { id: string | null; name: string; onPerson: Actions['onPerson'] }) {
  if (!id) return <span>{name}</span>;
  return <button type="button" aria-label={'ดูประวัติของ ' + name} title={'ดูประวัติของ ' + name}
    onClick={() => onPerson(id, name)}
    className="relative z-[1] min-h-6 text-left font-semibold text-blue-800 decoration-blue-300 underline-offset-4 hover:underline">
    {name}
  </button>;
}

function HistoryRow({ item, compact, onPerson, onDetails }: Actions & { item: AuditEvent }) {
  const { actorLabel, actionLabel, summary, targetLabel } = presentAuditLog(item);
  const reference = formatReference(item);
  const reason = item.attention_reason && reviewReasons[item.attention_reason];
  const message = item.category === 'LINE' || item.category === 'EMAIL';
  const caption = message && summary ? summary : reason?.[0];
  const actorIsTarget = item.target_id && item.target_id === item.actor_id && item.target_name && item.actor_name;
  return <li className={`relative flex flex-col px-3 hover:bg-blue-50/60 focus-within:bg-blue-50/60 sm:px-4 ${columns} ${compact ? 'gap-1 py-2 xl:py-1.5' : 'gap-2 py-3'}`}>
    <div><Timestamp value={item.created_at} stacked /></div>
    <div className="flex min-w-0 items-center gap-2.5">
      <ActivityIcon item={item} compact={compact} />
      <div className="min-w-0 break-words">
        <p className="font-bold leading-5 text-slate-900">{actionLabel}</p>
        {caption && <p className={`text-xs leading-5 ${reason ? 'font-semibold text-amber-900' : 'text-slate-600'}`}>{caption}</p>}
        {reference && <p className="font-mono text-xs font-semibold text-blue-800">{reference}</p>}
      </div>
    </div>
    <div className="min-w-0 break-words">
      <p className="text-xs text-slate-600 xl:sr-only">ผู้ดำเนินการ</p>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 xl:flex-col xl:items-start">
        {item.actor_role !== 'SYSTEM' && item.actor_role !== 'APPLICANT' &&
          <Person id={item.actor_name ? item.actor_id : null} name={actorLabel} onPerson={onPerson} />}
        <RoleBadge role={item.actor_role} />
      </div>
    </div>
    <div className="min-w-0 break-words">
      <p className="text-xs text-slate-600 xl:sr-only">เกี่ยวข้องกับ</p>
      {actorIsTarget ? <span className="text-slate-600">บัญชีตนเอง</span>
        : <Person id={item.target_name ? item.target_id : null} name={targetLabel} onPerson={onPerson} />}
      {item.vendor_name && item.vendor_name !== targetLabel && <p className="text-xs leading-5 text-slate-600">{item.vendor_name}</p>}
    </div>
    <div className="flex items-center justify-between gap-1">
      <StatusBadge status={item.status} />
      <button type="button" onClick={() => onDetails(item)}
        aria-haspopup="dialog" aria-label={`ดูรายละเอียด ${actionLabel} ${reference || targetLabel}`}
        className="inline-flex min-h-11 min-w-10 items-center justify-center gap-1 rounded-lg text-xs font-bold text-blue-800 after:absolute after:inset-0 hover:bg-blue-50 xl:min-w-8">
        <span className="xl:sr-only">ดูรายละเอียด</span><ChevronRight size={17} aria-hidden="true" />
      </button>
    </div>
  </li>;
}

type Props = Actions & {
  data: AuditPage;
  onCompact: () => void;
  onPageSize: (value: AuditPageSize) => void;
};

export default function AuditHistoryRows({ data, onCompact, onPageSize, ...actions }: Props) {
  const first = (data.page - 1) * data.page_size + 1;
  const last = first + data.rows.length - 1;
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2 sm:px-4">
      <p role="status" className="font-bold text-slate-900">กำลังแสดง {first.toLocaleString('th-TH')}–{last.toLocaleString('th-TH')} จาก {data.total.toLocaleString('th-TH')} รายการ</p>
      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-700 sm:gap-4">
        <button type="button" aria-pressed={actions.compact} onClick={onCompact}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 ${actions.compact ? 'bg-blue-100 text-blue-900' : 'hover:bg-slate-100'}`}>
          <Rows3 size={15} aria-hidden="true" />แบบกระชับ
        </button>
        <label className="inline-flex items-center gap-2">รายการต่อหน้า
          <select className="h-9 rounded-lg border border-slate-300 bg-white px-1.5" value={data.page_size}
            onChange={e => onPageSize(Number(e.target.value) as AuditPageSize)}>
            {[20, 50, 100].map(size => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
      </div>
    </div>
    <div aria-hidden="true" className={`sticky top-0 z-[2] hidden border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs font-bold text-slate-600 ${columns}`}>
      <span>วันที่และเวลา</span><span>กิจกรรม</span>
      <span>ผู้ดำเนินการ <span className="font-normal">· บทบาทปัจจุบัน</span></span>
      <span>เกี่ยวข้องกับ</span><span>ผลการดำเนินการ</span>
    </div>
    <ul className="divide-y divide-slate-100">
      {data.rows.map(item => <HistoryRow key={item.id} item={item} {...actions} />)}
    </ul>
  </>;
}
