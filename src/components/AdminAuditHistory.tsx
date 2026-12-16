import React, { useEffect, useId, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, Building2, ChevronDown, ClipboardCheck, ClipboardList, GraduationCap, History,
  BookOpen, LogIn, Mail, MessageCircle, TriangleAlert,
  KeyRound, LockKeyhole, RefreshCw, Search, Settings, SlidersHorizontal, UserRound, X,
} from 'lucide-react';
import AsyncState from './AsyncState';
import {
  categories, defaultFilters, getAuditHistory, pinTimeline, statuses,
  type AuditEvent, type AuditFilters, type AuditPage,
} from '../services/adminAuditHistory';
import { presentAuditLog } from '../services/auditPresentation';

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
const reviewReasons: Record<string, [string, string]> = {
  ACCOUNT_LOCKED: ['บัญชีถูกล็อก', 'ตรวจสอบการเข้าสู่ระบบก่อนถูกล็อก และยืนยันตัวตนผู้ใช้ก่อนช่วยรีเซต PIN'],
  REPEATED_FAILURE: ['เข้าสู่ระบบไม่สำเร็จหลายครั้ง', 'ตรวจสอบเหตุการณ์ถัดไปของบัญชีนี้ว่าผู้ใช้เข้าสู่ระบบได้แล้วหรือยัง'],
  DELIVERY_FAILED: ['ส่งไม่สำเร็จ', 'ตรวจสอบประวัติการส่งครั้งถัดไปและช่องทางติดต่อก่อนส่งซ้ำ'],
  DELIVERY_UNKNOWN: ['ยังยืนยันการส่งไม่ได้', 'ผู้รับอาจได้รับข้อความแล้ว ควรตรวจสอบก่อนส่งซ้ำ'],
  RECOVERY: ['การแก้ไขข้อมูลขัดข้อง', 'ตรวจสอบสถานะข้อมูลล่าสุดและประวัติการกู้คืนก่อนแก้ไขอีกครั้ง'],
  ACCESS_DENIED: ['ระบบปฏิเสธการเข้าถึงข้อมูล', 'ตรวจสอบสิทธิ์และวัตถุประสงค์ของผู้ดำเนินการ'],
  PIN_STALLED: ['รีเซต PIN ค้างเกิน 2 นาที', 'เปิดหน้าคำขอรีเซต PIN เพื่อตรวจสอบสถานะล่าสุด'],
  PIN_UNSENT: ['ยังไม่มีผลยืนยันอีเมลแจ้ง PIN', 'ตรวจสอบประวัติการส่งและเวลาหมดอายุของ PIN ก่อนส่งอีเมลซ้ำ'],
};
const columns = 'xl:grid xl:grid-cols-[8rem_minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)_10rem] xl:items-center xl:gap-4';
const control = 'mt-1.5 h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-blue-600';
const iconButton = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

function Timestamp({ value, stacked = false }: { value: string; stacked?: boolean }) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return <span>ไม่พบเวลา</span>;
  return <time dateTime={value} className="text-xs leading-5 text-slate-600">
    {day.format(date)} <span className={stacked ? 'tabular-nums xl:block' : 'tabular-nums'}>{clock.format(date)} น.</span>
  </time>;
}

function EventDetails({ item, summary }: { item: AuditEvent; summary: string }) {
  const { details, pin } = item;
  const program = details.report || details.program_code;
  const notice = item.category === 'LINE' || item.category === 'EMAIL';
  const reason = item.attention_reason && reviewReasons[item.attention_reason];
  return <div className="grid gap-4 rounded-xl border border-blue-100 bg-white p-4 text-sm text-slate-700 lg:grid-cols-2">
    <div className="space-y-2">
      <h3 className="font-bold text-slate-900">รายละเอียดกิจกรรม</h3>
      <p>{pin ? 'คำขอรีเซต PIN' : categories[item.category]} · <Timestamp value={item.created_at} /></p>
      {summary && <p>{summary}</p>}
      {details.failed_attempts && <p>เข้าสู่ระบบไม่สำเร็จติดต่อกัน {details.failed_attempts} ครั้ง</p>}
      {details.locked_until && <p>ล็อกบัญชีถึง <Timestamp value={details.locked_until} /></p>}
      {details.expires_at && item.category === 'ACCESS' && <p>หมดอายุ <Timestamp value={details.expires_at} /></p>}
      {details.attempt && <p>การส่งครั้งที่ {details.attempt}</p>}
      {notice && item.status === 'SUCCESS' && <p className="text-xs text-slate-600">ผู้ให้บริการรับข้อความแล้ว ยังยืนยันไม่ได้ว่าถึงผู้รับหรือเปิดอ่านแล้ว</p>}
      {program && <p>{details.report ? 'รายงาน' : 'หลักสูตร'} {program === 'CONTRACTOR' ? 'ผู้รับเหมา' : 'Supplier & Outsource'}</p>}
      {typeof details.target_count === 'number' && <p>จำนวน {details.target_count.toLocaleString('th-TH')} รายการ</p>}
      <details className="text-xs text-slate-600">
        <summary className="w-fit cursor-pointer py-2 font-semibold">รหัสอ้างอิงในระบบ</summary>
        <p className="break-all">รหัสกิจกรรม {item.id}</p>
        {item.actor_id && <p className="mt-1">รหัสบัญชีผู้ดำเนินการ #{item.actor_id.slice(0, 8).toUpperCase()}</p>}
      </details>
      {reason && <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
        <p className="font-bold">{reason[0]}</p>
        <p className="mt-1">{reason[1]}</p>
      </div>}
    </div>
    {pin && <div>
      <h3 className="font-bold text-slate-900">ลำดับเหตุการณ์</h3>
      <ol className="mt-3 ml-1 border-l-2 border-blue-100">
        {pinTimeline(pin, item.status).map((step, index) => (
          <li key={step.at + index} className="relative pb-3 pl-4 last:pb-0">
            <span className="absolute -left-1.5 top-1 h-2.5 w-2.5 rounded-full bg-blue-600 ring-4 ring-white" />
            <p className="break-words font-semibold">{step.label}</p>
            <Timestamp value={step.at} />
          </li>
        ))}
      </ol>
      {pin.expires_at && !pin.mailed_at && !pin.mail_attempt_at && !pin.activity?.some(a => a.flow === 'PIN_RESULT' || a.flow === 'PIN_RESEND') &&
        <p className="mt-3 text-xs font-medium text-amber-900">ยังไม่มีบันทึกการส่งอีเมลแจ้งผล</p>}
    </div>}
  </div>;
}

function HistoryRow({ item, expanded, onToggle }: { item: AuditEvent; expanded: boolean; onToggle: () => void }) {
  const id = useId();
  const detailRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (expanded) detailRef.current?.scrollIntoView({ block: 'nearest' });
  }, [expanded]);
  const { actorLabel, actionLabel, summary, targetLabel } = presentAuditLog(item);
  const Icon = icons[item.category] || History;
  const reference = item.reference && (/^[0-9A-F]{8}$/.test(item.reference) ? '#' + item.reference : item.reference);
  const reason = item.attention_reason && reviewReasons[item.attention_reason];
  const message = item.category === 'LINE' || item.category === 'EMAIL';
  const label = expanded ? 'ซ่อนรายละเอียด' : 'ดูรายละเอียด';
  return <li className={expanded ? 'bg-blue-50/60' : 'bg-white'}>
    <div className={`relative flex flex-col gap-2.5 px-4 py-4 hover:bg-blue-50/50 sm:px-5 ${columns}`}>
      <div><Timestamp value={item.created_at} stacked /></div>
      <div className="flex min-w-0 items-center gap-3">
        <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 sm:flex">
          <Icon size={17} aria-hidden="true" />
        </span>
        <div className="min-w-0 break-words">
          <p className="font-bold text-slate-900">{actionLabel}</p>
          {reason && <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-amber-900">
            <TriangleAlert size={14} className="shrink-0" aria-hidden="true" />
            {message && summary ? summary : reason[0]}
          </p>}
          {!reason && message && summary && <p className="mt-1 text-xs text-slate-600">{summary}</p>}
          {reference && <p className="mt-1 font-mono text-xs font-semibold text-blue-800">{reference}</p>}
        </div>
      </div>
      <div className="min-w-0 break-words">
        <p className="text-xs text-slate-600 xl:sr-only">ผู้ดำเนินการ</p>
        <p className="font-semibold text-slate-900">{actorLabel}</p>
      </div>
      <div className="min-w-0 break-words">
        <p className="text-xs text-slate-600 xl:sr-only">เกี่ยวข้องกับ</p>
        <p>{targetLabel}</p>
        {item.vendor_name && item.vendor_name !== targetLabel && <p className="text-xs text-slate-600">{item.vendor_name}</p>}
      </div>
      <div className="flex min-w-0 items-center justify-between gap-1">
        <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1.5 text-xs font-bold ${statusColors[item.status]}`}>
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" />{statuses[item.status]}
        </span>
        <button type="button" onClick={onToggle} aria-label={`${label} ${actionLabel} ${reference || targetLabel}`}
          aria-expanded={expanded} aria-controls={expanded ? id : undefined}
          className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-lg text-xs font-bold text-blue-800 after:absolute after:inset-0 hover:bg-blue-50">
          <span className="xl:sr-only">{label}</span>
          <ChevronDown size={17} className={expanded ? 'rotate-180' : ''} aria-hidden="true" />
        </button>
      </div>
    </div>
    {expanded && <div ref={detailRef} id={id} className="scroll-mb-24 px-3 pb-4 sm:px-5 md:scroll-mb-2"><EventDetails item={item} summary={summary} /></div>}
  </li>;
}

function HistoryFilters({ filters, actors, update, invalidDates, attentionCount }: {
  filters: AuditFilters; actors: AuditPage['actors']; update: (values: Partial<AuditFilters>) => void; invalidDates: boolean;
  attentionCount?: number;
}) {
  const pinOnly = filters.category === 'PIN_REQUESTS';
  const [showMore, setShowMore] = useState(false);
  const optionsId = useId();
  const activeCount = [filters.category !== 'ALL', filters.actor, filters.status !== 'ALL', filters.from, filters.to, filters.attentionOnly].filter(Boolean).length;
  const names = new Set<string>();
  const repeated = new Set<string>();
  for (const actor of actors) {
    if (names.has(actor.name)) repeated.add(actor.name);
    names.add(actor.name);
  }
  return <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
      <div className="relative w-full xl:w-auto xl:flex-1">
        <Search className="absolute left-3.5 top-3 text-slate-500" size={19} aria-hidden="true" />
        <input type="search" aria-label="ค้นหาประวัติ" autoComplete="off" placeholder="ชื่อ บริษัท กิจกรรม หรือเลขคำขอ"
          className="h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 pl-10 pr-3 text-base placeholder:text-sm placeholder:text-slate-600 focus:bg-white"
          value={filters.search} maxLength={160} onChange={e => update({ search: e.target.value })} />
      </div>
      <button type="button" aria-pressed={filters.attentionOnly} onClick={() => update({ attentionOnly: !filters.attentionOnly })}
        className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-2 text-xs font-bold sm:px-3 sm:text-sm ${filters.attentionOnly
          ? 'border-amber-900 bg-amber-900 text-white' : 'border-amber-200 bg-amber-50 text-amber-950 hover:bg-amber-100'}`}>
        <TriangleAlert size={16} aria-hidden="true" />รายการที่ควรตรวจสอบ
        {typeof attentionCount === 'number' && <span>({attentionCount.toLocaleString('th-TH')})</span>}
      </button>
      <button type="button" aria-pressed={pinOnly} onClick={() => update({ category: pinOnly ? 'ALL' : 'PIN_REQUESTS' })}
        className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-2 text-xs font-bold sm:px-3 sm:text-sm ${pinOnly
          ? 'border-blue-700 bg-blue-700 text-white' : 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'}`}>
        <KeyRound size={16} aria-hidden="true" />เฉพาะคำขอรีเซต PIN
      </button>
      <button type="button" aria-expanded={showMore} aria-controls={optionsId} onClick={() => setShowMore(!showMore)}
        className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-slate-100 px-2 text-xs font-bold sm:hidden">
        <SlidersHorizontal size={14} aria-hidden="true" />ตัวกรอง{activeCount ? ' (' + activeCount + ')' : ''}
      </button>
      <button type="button" onClick={() => update(defaultFilters)}
        className={`${showMore || activeCount || filters.search ? 'inline-flex' : 'hidden'} min-h-11 items-center gap-1 px-1 text-xs font-semibold text-slate-600 hover:text-blue-800 sm:inline-flex sm:text-sm`}>
        <X size={15} aria-hidden="true" />ล้างตัวกรอง
      </button>
    </div>
    <div id={optionsId} className={`${showMore ? 'grid' : 'hidden'} min-w-0 gap-3 text-xs font-bold text-slate-700 sm:grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-[1.25fr_1.2fr_1.15fr_1fr_1fr]`}>
      <label className="min-w-0">หมวดหมู่
        <select className={control} value={filters.category} onChange={e => update({ category: e.target.value as AuditFilters['category'] })}>
          {Object.entries(categories).map(([key, caption]) => <option key={key} value={key}>{caption}</option>)}
        </select>
      </label>
      <label className="min-w-0">ผู้ดำเนินการ
        <select className={control} value={filters.actor} onChange={e => update({ actor: e.target.value })}>
          <option value="">ทุกคน</option>
          {actors.map(actor => <option key={actor.id} value={actor.id}>
            {actor.name}{repeated.has(actor.name) ? ' #' + actor.id.slice(0, 8).toUpperCase() : ''}
          </option>)}
        </select>
      </label>
      <label className="min-w-0">ผลการดำเนินการ
        <select className={control} value={filters.status} onChange={e => update({ status: e.target.value as AuditFilters['status'] })}>
          {Object.entries(statuses).map(([key, caption]) => <option key={key} value={key}>{caption}</option>)}
        </select>
      </label>
      <div className="grid min-w-0 grid-cols-1 gap-3 min-[380px]:grid-cols-2 sm:col-span-2 xl:contents">
        <label className="min-w-0">ตั้งแต่วันที่
          <input type="date" className={control} value={filters.from} aria-invalid={invalidDates}
            onChange={e => update({ from: e.target.value })} />
        </label>
        <label className="min-w-0">ถึงวันที่
          <input type="date" className={control} value={filters.to} aria-invalid={invalidDates}
            onChange={e => update({ to: e.target.value })} />
        </label>
      </div>
    </div>
    {invalidDates && <p role="alert" className="text-sm font-semibold text-red-800">วันที่เริ่มต้นต้องไม่อยู่หลังวันที่สิ้นสุด</p>}
    {filters.attentionOnly && <p className="text-xs leading-5 text-amber-900">แสดงเหตุการณ์ที่ควรตรวจสอบตามตัวกรอง รวมถึงรายการที่อาจแก้ไขแล้ว เปิดรายละเอียดเพื่อดูคำแนะนำ</p>}
  </div>;
}

export default function AdminAuditHistory({ initialCategory = 'ALL' }: { initialCategory?: AuditFilters['category'] }) {
  const [filters, setFilters] = useState<AuditFilters>({ ...defaultFilters, category: initialCategory });
  const [page, setPage] = useState(1);
  const [results, setResults] = useState<AuditPage | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const listStart = useRef<HTMLDivElement>(null);
  const invalidDates = Boolean(filters.from && filters.to && filters.from > filters.to);

  useEffect(() => {
    if (invalidDates) return;
    const controller = new AbortController();
    const { signal } = controller;
    setBusy(true);
    setFailed(false);
    setExpanded(null);
    const timer = window.setTimeout(async () => {
      try {
        const data = await getAuditHistory(filters, page, signal);
        if (signal.aborted) return;
        const last = Math.max(1, Math.ceil(data.total / data.page_size));
        if (page > last) setPage(last);
        else setResults(data);
      } catch {
        if (!signal.aborted) setFailed(true);
      } finally {
        if (!signal.aborted) setBusy(false);
      }
    }, filters.search ? 275 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [filters, invalidDates, page, revision]);

  function update(values: Partial<AuditFilters>) {
    setFilters(current => ({ ...current, ...values }));
    setPage(1);
  }

  const reload = () => setRevision(value => value + 1);
  const pages = results ? Math.ceil(results.total / results.page_size) : 0;
  function turnPage(next: number) {
    setPage(next);
    listStart.current?.focus({ preventScroll: true });
    listStart.current?.scrollIntoView({ block: 'start' });
  }

  return <section aria-label="ประวัติกิจกรรมในระบบ" className="min-w-0 space-y-4 text-left text-sm text-slate-800">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-3">
        <span className="hidden h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-white sm:flex">
          <History size={23} aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-black text-slate-900">ประวัติระบบ</h2>
          <p className="mt-1 text-xs text-slate-600">เรียงจากรายการล่าสุด · เวลาไทย</p>
        </div>
      </div>
      <button type="button" className={iconButton} aria-label="รีเฟรชประวัติ" disabled={busy || invalidDates} onClick={reload}>
        <RefreshCw size={16} className={busy && !invalidDates ? 'animate-spin' : ''} aria-hidden="true" />
        <span className="hidden sm:inline">รีเฟรช</span>
      </button>
    </div>
    <HistoryFilters filters={filters} actors={results?.actors ?? []} update={update} invalidDates={invalidDates}
      attentionCount={busy || failed || invalidDates ? undefined : results?.attention_count} />
    {!invalidDates && <div className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white shadow-sm" ref={listStart} tabIndex={-1}>
      {busy ? <AsyncState compact variant="loading" title="กำลังโหลดประวัติ" description="กำลังค้นหารายการที่ตรงกับตัวกรอง" />
        : failed ? <AsyncState compact variant="error" title="โหลดประวัติไม่สำเร็จ" onRetry={reload} />
        : !results?.rows.length ? <AsyncState compact variant="empty" title="ไม่พบรายการ" description="ลองเปลี่ยนคำค้นหา ช่วงวันที่ หรือล้างตัวกรอง" />
        : <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-2xl border-b border-slate-100 px-4 py-3 sm:px-5">
            <p role="status" className="font-bold text-slate-900">พบ {results.total.toLocaleString('th-TH')} รายการ</p>
            <p className="text-xs text-slate-600">เลือกรายการเพื่อดูรายละเอียด</p>
          </div>
          <div aria-hidden="true" className={`hidden bg-slate-50 px-5 py-3 text-xs font-bold text-slate-600 ${columns}`}>
            <span>วันที่และเวลา</span><span>กิจกรรม</span><span>ผู้ดำเนินการ</span><span>เกี่ยวข้องกับ</span><span>ผลการดำเนินการ</span>
          </div>
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-b-2xl">
            {results.rows.map(item => <HistoryRow key={item.id} item={item} expanded={expanded === item.id}
              onToggle={() => setExpanded(current => current === item.id ? null : item.id)} />)}
          </ul>
          {pages > 1 && <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 p-3 sm:px-5">
            <button type="button" aria-label="หน้าก่อนหน้า" className={iconButton} disabled={page === 1} onClick={() => turnPage(page - 1)}>
              <ArrowLeft size={16} aria-hidden="true" /><span className="hidden sm:inline">ก่อนหน้า</span>
            </button>
            <span className="font-semibold">หน้า {page} จาก {pages}</span>
            <button type="button" aria-label="หน้าถัดไป" className={iconButton} disabled={page >= pages} onClick={() => turnPage(page + 1)}>
              <span className="hidden sm:inline">ถัดไป</span><ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>}
        </>}
    </div>}
  </section>;
}
