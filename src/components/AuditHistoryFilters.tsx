import { useId, useState } from 'react';
import { CalendarDays, KeyRound, Search, ShieldCheck, SlidersHorizontal, TriangleAlert, X } from 'lucide-react';
import {
  actorRoles, categories, dateRanges, defaultFilters, statuses,
  type AuditFilters, type AuditPage,
} from '../services/adminAuditHistory';

const control = 'mt-1.5 h-10 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2.5 text-sm font-medium text-slate-900 focus:border-blue-600';
const quick = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-bold xl:px-3 xl:text-sm';
const dateLabel = (value: string) => value.split('-').reverse().join('/');

type Props = {
  filters: AuditFilters;
  actors: AuditPage['actors'];
  update: (values: Partial<AuditFilters>) => void;
  invalidDates: boolean;
  attentionCount?: number;
};

export default function AuditHistoryFilters({ filters, actors, update, invalidDates, attentionCount }: Props) {
  const [showMore, setShowMore] = useState(false);
  const optionsId = useId();
  const pinOnly = filters.category === 'PIN_REQUESTS';
  const names = new Set<string>();
  const repeated = new Set<string>();
  for (const actor of actors) {
    if (names.has(actor.name)) repeated.add(actor.name);
    names.add(actor.name);
  }
  const actorLabel = (actor: AuditPage['actors'][number]) =>
    repeated.has(actor.name) ? actor.name + ' #' + actor.id.slice(0, 8).toUpperCase() : actor.name;
  const actor = actors.find(a => a.id === filters.actor);
  const chips: { caption: string; reset: Partial<AuditFilters> }[] = [];
  if (filters.person) chips.push({
    caption: 'ประวัติของ ' + filters.person.name + ' #' + filters.person.id.slice(0, 8).toUpperCase(), reset: { person: null },
  });
  if (filters.search) chips.push({ caption: 'ค้นหา “' + filters.search + '”', reset: { search: '' } });
  if (filters.range !== 'ALL') {
    const span = [filters.from ? 'ตั้งแต่ ' + dateLabel(filters.from) : '', filters.to ? 'ถึง ' + dateLabel(filters.to) : ''].filter(Boolean);
    chips.push({
      caption: filters.range === 'CUSTOM' && span.length ? span.join(' ') : dateRanges[filters.range],
      reset: { range: 'ALL', from: '', to: '' },
    });
  }
  if (filters.category !== 'ALL') chips.push({ caption: categories[filters.category], reset: { category: 'ALL' } });
  if (filters.actorRole !== 'ALL') chips.push({ caption: actorRoles[filters.actorRole], reset: { actorRole: 'ALL' } });
  if (filters.actor) chips.push({ caption: 'ดำเนินการโดย ' + (actor ? actorLabel(actor) : '#' + filters.actor.slice(0, 8)), reset: { actor: '' } });
  if (filters.status !== 'ALL') chips.push({ caption: statuses[filters.status], reset: { status: 'ALL' } });
  if (filters.attentionOnly) chips.push({ caption: 'ควรตรวจสอบ', reset: { attentionOnly: false } });

  return <div className="min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
      <div className="relative w-full lg:w-auto lg:flex-1">
        <Search className="absolute left-3 top-3 text-slate-500" size={18} aria-hidden="true" />
        <input type="search" aria-label="ค้นหาประวัติ" autoComplete="off" placeholder="ชื่อ บริษัท กิจกรรม หรือเลขคำขอ"
          className="h-11 w-full min-w-0 rounded-xl border border-slate-300 bg-slate-50 pl-10 pr-2 text-base placeholder:text-sm placeholder:text-slate-600 focus:bg-white"
          value={filters.search} maxLength={160} onChange={e => update({ search: e.target.value })} />
      </div>
      <button type="button" aria-label="เฉพาะคำขอรีเซต PIN" aria-pressed={pinOnly} onClick={() => update({ category: pinOnly ? 'ALL' : 'PIN_REQUESTS' })}
        className={`${quick} ${pinOnly ? 'border-violet-700 bg-violet-700 text-white' : 'border-violet-200 bg-violet-50 text-violet-800 hover:bg-violet-100'}`}>
        <KeyRound size={15} aria-hidden="true" /><span><span className="hidden xl:inline">เฉพาะ</span>คำขอรีเซต PIN</span>
      </button>
      <button type="button" aria-expanded={showMore} aria-controls={optionsId} onClick={() => setShowMore(!showMore)}
        className={`${quick} border-slate-200 bg-slate-100 lg:hidden`}>
        <SlidersHorizontal size={14} aria-hidden="true" />ตัวกรอง
      </button>
      <button type="button" aria-label="เฉพาะรายการที่ควรตรวจสอบ" aria-pressed={filters.attentionOnly}
        onClick={() => update({ attentionOnly: !filters.attentionOnly })}
        className={`${quick} ${filters.attentionOnly ? 'border-amber-900 bg-amber-900 text-white' : 'border-slate-200 text-slate-700 hover:bg-amber-50'}`}>
        <TriangleAlert size={15} aria-hidden="true" /><span><span className="hidden xl:inline">เฉพาะรายการที่</span>ควรตรวจสอบ</span>
        {typeof attentionCount === 'number' && <span>({attentionCount.toLocaleString('th-TH')})</span>}
      </button>
    </div>
    <div className="flex flex-wrap items-center gap-x-1 gap-y-1" role="group" aria-label="ช่วงเวลา">
      <span className="mr-2 hidden items-center gap-1.5 text-xs font-semibold text-slate-600 xl:inline-flex">
        <CalendarDays size={15} aria-hidden="true" />ช่วงเวลา
      </span>
      {Object.entries(dateRanges).map(([key, label]) =>
        <button type="button" key={key} aria-pressed={filters.range === key}
          onClick={() => update({ range: key as AuditFilters['range'], from: '', to: '' })}
          className={`min-h-9 rounded-lg px-2 text-xs font-semibold transition-colors xl:px-3 ${filters.range === key
            ? 'bg-blue-700 text-white' : 'bg-slate-50 text-slate-700 hover:bg-blue-50'}`}>
          {label}
        </button>)}
      <button type="button" aria-pressed={filters.actorRole === 'ADMIN'}
        onClick={() => update({ actorRole: filters.actorRole === 'ADMIN' ? 'ALL' : 'ADMIN' })}
        className={`inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold sm:ml-auto sm:px-3 ${filters.actorRole === 'ADMIN'
          ? 'bg-violet-700 text-white' : 'bg-violet-50 text-violet-900 hover:bg-violet-100'}`}>
        <ShieldCheck size={15} aria-hidden="true" />เฉพาะแอดมิน
      </button>
    </div>
    {filters.range === 'CUSTOM' && <div className="grid min-w-0 gap-3 text-xs font-bold text-slate-700 min-[390px]:grid-cols-2 lg:max-w-lg">
      <label className="min-w-0">ตั้งแต่วันที่
        <input type="date" className={control} value={filters.from} aria-invalid={invalidDates}
          onChange={e => update({ from: e.target.value })} />
      </label>
      <label className="min-w-0">ถึงวันที่
        <input type="date" className={control} value={filters.to} aria-invalid={invalidDates}
          onChange={e => update({ to: e.target.value })} />
      </label>
    </div>}
    {invalidDates && <p role="alert" className="text-sm font-semibold text-red-800">วันที่เริ่มต้นต้องไม่อยู่หลังวันที่สิ้นสุด</p>}
    <div id={optionsId} className={`${showMore ? 'grid' : 'hidden'} min-w-0 gap-3 text-xs font-bold text-slate-700 sm:grid-cols-2 lg:grid lg:grid-cols-4`}>
      <label className="min-w-0">หมวดหมู่
        <select className={control} value={filters.category} onChange={e => update({ category: e.target.value as AuditFilters['category'] })}>
          {Object.entries(categories).map(([key, caption]) => <option key={key} value={key}>{caption}</option>)}
        </select>
      </label>
      <label className="min-w-0">ประเภทผู้ดำเนินการ
        <select className={control} value={filters.actorRole} onChange={e => update({ actorRole: e.target.value as AuditFilters['actorRole'] })}>
          {Object.entries(actorRoles).map(([key, caption]) => <option key={key} value={key}>{caption}</option>)}
        </select>
      </label>
      <label className="min-w-0">ผู้ดำเนินการ
        <select className={control} value={filters.actor} onChange={e => update({ actor: e.target.value })}>
          <option value="">ทุกคน</option>
          {actors.map(a => <option key={a.id} value={a.id}>{actorLabel(a)}</option>)}
        </select>
      </label>
      <label className="min-w-0">ผลการดำเนินการ
        <select className={control} value={filters.status} onChange={e => update({ status: e.target.value as AuditFilters['status'] })}>
          {Object.entries(statuses).map(([key, caption]) => <option key={key} value={key}>{caption}</option>)}
        </select>
      </label>
    </div>
    {chips.length > 0 && <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2">
      {chips.map(({ caption, reset }) =>
        <button type="button" key={Object.keys(reset)[0]} aria-label={'ลบตัวกรอง ' + caption} onClick={() => update(reset)}
          className="inline-flex min-h-8 min-w-0 max-w-full items-center gap-1.5 rounded-full bg-blue-50 px-3 text-xs font-semibold text-blue-900 hover:bg-blue-100">
          <span className="truncate">{caption}</span><X size={14} aria-hidden="true" className="shrink-0" />
        </button>)}
      <button type="button" onClick={() => update(defaultFilters)}
        className="min-h-9 px-1 text-xs font-bold text-slate-700 underline underline-offset-4 hover:text-blue-800">
        ล้างตัวกรอง
      </button>
    </div>}
    {filters.attentionOnly && <p className="text-xs leading-5 text-amber-900">รวมเหตุการณ์ที่อาจแก้ไขแล้ว เปิดรายละเอียดเพื่อดูคำแนะนำ</p>}
  </div>;
}
