import { useEffect, useRef, useState } from 'react';
import {
  Activity, ArrowLeft, ArrowRight, Bell, CheckCircle2, History,
  KeyRound, RefreshCw, ShieldAlert, TriangleAlert,
} from 'lucide-react';
import AsyncState from './AsyncState';
import AuditDetailsPanel from './AuditDetailsPanel';
import AuditHistoryFilters from './AuditHistoryFilters';
import AuditHistoryRows from './AuditHistoryRows';
import {
  dailyFilters, defaultFilters, getAuditHistory, type AuditEvent,
  type AuditFilters, type AuditPage, type AuditPageSize,
} from '../services/adminAuditHistory';

const iconButton = 'inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';
const updatedTime = new Intl.DateTimeFormat('th-TH', { timeStyle: 'medium', timeZone: 'Asia/Bangkok' });

function DailySummary({ today, filters, onSelect }: {
  today?: AuditPage['today']; filters: AuditFilters; onSelect: (filters: AuditFilters) => void;
}) {
  const critical = Boolean(today?.critical);
  const clear = today?.attention === 0;
  const metrics = [
    { key: 'total', name: 'กิจกรรมวันนี้', Icon: Activity, color: 'bg-blue-50 text-blue-700' },
    { key: 'pin_requests', name: 'คำขอรีเซต PIN วันนี้', Icon: KeyRound, color: 'bg-violet-50 text-violet-700' },
    { key: 'notifications', name: 'การแจ้งเตือนวันนี้', Icon: Bell, color: 'bg-cyan-50 text-cyan-800' },
    { key: 'attention', name: 'รายการที่ควรตรวจสอบวันนี้', Icon: clear ? CheckCircle2 : critical ? ShieldAlert : TriangleAlert,
      color: clear ? 'bg-emerald-50 text-emerald-800' : critical ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-900' },
  ] as const;

  return <div className="grid grid-cols-2 gap-2 lg:grid-cols-4 lg:gap-3" role="group" aria-label="ภาพรวมวันนี้ของทั้งระบบ">
    {metrics.map(({ key, name, Icon, color }) => {
      const preset = dailyFilters(key);
      const active = filters.range === 'TODAY' && filters.category === preset.category
        && filters.attentionOnly === preset.attentionOnly && !filters.search && !filters.actor
        && !filters.person && filters.actorRole === 'ALL' && filters.status === 'ALL';
      return <button key={key} type="button" aria-label={name} aria-pressed={active} disabled={!today}
        title="ดูรายการวันนี้ของทั้งระบบ"
        aria-description={today ? today[key].toLocaleString('th-TH') + ' รายการ กดเพื่อดูรายการของวันนี้ทั้งระบบ' : undefined}
        onClick={() => onSelect(preset)}
        className={`relative flex min-w-0 items-center justify-between gap-1 rounded-2xl border p-2.5 text-left shadow-sm transition-colors hover:border-blue-400 sm:gap-2 sm:p-3 xl:px-4 ${active
          ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600' : 'border-slate-200 bg-white'}`}>
        <span className="flex flex-col gap-1">
          <span className="text-xs font-semibold leading-5 text-slate-700">
            {key === 'attention' ? <><span className="xl:hidden">ควรตรวจสอบวันนี้</span><span className="hidden xl:inline">{name}</span></> : name}
          </span>
          <span className="text-2xl font-black tabular-nums leading-7 text-slate-900">
            {today ? today[key].toLocaleString('th-TH') : '–'}
          </span>
        </span>
        <span className={`absolute bottom-2 right-2 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-xl xl:static xl:h-10 xl:w-10 ${color}`}>
          <Icon className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
        </span>
      </button>;
    })}
  </div>;
}

export default function AdminAuditHistory({ initialCategory = 'ALL' }: { initialCategory?: AuditFilters['category'] }) {
  const [filters, setFilters] = useState<AuditFilters>({ ...defaultFilters, category: initialCategory });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<AuditPageSize>(20);
  const [compact, setCompact] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const [results, setResults] = useState<AuditPage | null>(null);
  const [selected, setSelected] = useState<AuditEvent | null>(null);
  const [updated, setUpdated] = useState<Date | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const [stale, setStale] = useState(false);
  const listStart = useRef<HTMLDivElement>(null);
  const canRefresh = useRef(false);
  const refreshPage = useRef<() => void>(null);
  const invalidDates = filters.range === 'CUSTOM' && Boolean(filters.from && filters.to && filters.from > filters.to);

  useEffect(() => {
    if (!automatic || selected || invalidDates) return;
    canRefresh.current = true;
    const polling = window.setInterval(() => refreshPage.current?.(), 30000);
    return () => {
      canRefresh.current = false;
      window.clearInterval(polling);
    };
  }, [automatic, selected, invalidDates]);

  useEffect(() => {
    if (invalidDates) return;
    const controller = new AbortController();
    const { signal } = controller;
    setBusy(true);
    setFailed(false);
    setStale(false);
    let inFlight = false;
    async function load(background: boolean) {
      if (inFlight || signal.aborted) return;
      if (background && (!canRefresh.current || document.hidden)) return;
      inFlight = true;
      try {
        const data = await getAuditHistory(filters, page, signal, pageSize);
        if (signal.aborted || (background && (!canRefresh.current || document.hidden))) return;
        const last = Math.max(1, Math.ceil(data.total / data.page_size));
        if (page > last) {
          setPage(last);
          return;
        }
        setResults(data);
        setUpdated(new Date());
        setStale(false);
        setFailed(false);
      } catch (error) {
        if (signal.aborted) return;
        if (background && (error as { code?: string })?.code !== '42501') setStale(true);
        else {
          setResults(null);
          setFailed(true);
        }
      } finally {
        inFlight = false;
        if (!signal.aborted && !background) setBusy(false);
      }
    }
    const timer = window.setTimeout(() => void load(false), filters.search ? 275 : 0);
    refreshPage.current = () => void load(true);
    return () => {
      window.clearTimeout(timer);
      refreshPage.current = null;
      controller.abort();
    };
  }, [filters, invalidDates, page, pageSize, revision]);

  function update(values: Partial<AuditFilters>) {
    setFilters(current => ({ ...current, ...values }));
    setPage(1);
    setSelected(null);
  }

  function viewPerson(id: string, name: string) {
    update({ ...defaultFilters, person: { id, name } });
    window.requestAnimationFrame(() => {
      listStart.current?.focus({ preventScroll: true });
      listStart.current?.scrollIntoView({ block: 'start' });
    });
  }

  const reload = () => setRevision(value => value + 1);
  const pages = results ? Math.ceil(results.total / results.page_size) : 0;
  function turnPage(next: number) {
    setPage(next);
    listStart.current?.focus({ preventScroll: true });
    listStart.current?.scrollIntoView({ block: 'start' });
  }

  return <section data-audit-history aria-label="ประวัติกิจกรรมในระบบ" className="min-w-0 space-y-3 text-left text-sm text-slate-800 sm:space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-3">
        <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-900 text-white lg:flex">
          <History size={23} aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-2xl font-black text-slate-900">ประวัติระบบ</h2>
          <p className="mt-1 text-xs text-slate-600">เวลาไทย{updated && ' · อัปเดตล่าสุด ' + updatedTime.format(updated) + ' น.'}</p>
        </div>
      </div>
      <button type="button" className={iconButton + ' sm:order-last'} aria-label="รีเฟรชประวัติ" disabled={busy || invalidDates} onClick={reload}>
        <RefreshCw size={16} className={busy && !invalidDates ? 'animate-spin' : ''} aria-hidden="true" />
        <span className="hidden lg:inline">รีเฟรช</span>
      </button>
      <label className="flex min-h-8 cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 sm:ml-auto sm:mr-2">
        <input type="checkbox" className="h-4 w-4 accent-blue-700" checked={automatic} onChange={e => setAutomatic(e.target.checked)} />
        รีเฟรชอัตโนมัติทุก 30 วินาที
      </label>
    </div>
    {stale && !failed && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-amber-900">อัปเดตอัตโนมัติไม่สำเร็จ กำลังแสดงข้อมูลจากการอัปเดตครั้งล่าสุด</p>}
    <DailySummary today={failed ? undefined : results?.today} filters={filters} onSelect={update} />
    <AuditHistoryFilters filters={filters} actors={results?.actors ?? []} update={update} invalidDates={invalidDates}
      attentionCount={busy || failed || invalidDates ? undefined : results?.attention_count} />
    {!invalidDates && <div className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white shadow-sm" ref={listStart} tabIndex={-1}>
      {filters.person && <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-2xl border-b border-blue-100 bg-blue-50 px-4 py-3">
        <div className="min-w-0 break-words">
          <h3 className="font-bold text-blue-950">ประวัติของ {filters.person.name}</h3>
          <p className="text-xs leading-5 text-blue-800">รวมกิจกรรมที่ทำเองและรายการที่เกี่ยวข้องกับบัญชีนี้</p>
        </div>
        <button type="button" className={iconButton} onClick={() => update({ person: null })}>ยกเลิกการดูรายบุคคล</button>
      </div>}
      {busy ? <AsyncState compact variant="loading" title="กำลังโหลดประวัติ" description="กำลังค้นหารายการที่ตรงกับตัวกรอง" />
        : failed ? <AsyncState compact variant="error" title="โหลดประวัติไม่สำเร็จ" onRetry={reload} />
        : !results?.rows.length ? <AsyncState compact variant="empty" title="ไม่พบรายการ" description="ลองเปลี่ยนคำค้นหา ช่วงวันที่ หรือล้างตัวกรอง" />
        : <>
          <AuditHistoryRows data={results} compact={compact} onDetails={setSelected} onPerson={viewPerson}
            onCompact={() => setCompact(value => !value)} onPageSize={size => { setPageSize(size); setPage(1); }} />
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
    {selected && <AuditDetailsPanel item={selected} onClose={() => setSelected(null)} onPerson={viewPerson} />}
  </section>;
}
