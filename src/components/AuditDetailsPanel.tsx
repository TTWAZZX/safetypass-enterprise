import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowUpRight, Check, Copy, History, TriangleAlert, UserRound, X } from 'lucide-react';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { categories, pinTimeline, type AuditEvent } from '../services/adminAuditHistory';
import { presentAuditLog } from '../services/auditPresentation';
import { formatReference, reviewReasons, RoleBadge, StatusBadge, Timestamp } from './AuditEventMeta';

type Props = {
  item: AuditEvent;
  onClose: () => void;
  onPerson: (id: string, name: string) => void;
};

function CopyReference({ reference }: { reference: string }) {
  const textRef = useRef<HTMLElement>(null);
  const [result, setResult] = useState<'idle' | 'success' | 'failure'>('idle');

  useEffect(() => {
    if (result !== 'success') return;
    const timeout = window.setTimeout(() => setResult('idle'), 2500);
    return () => window.clearTimeout(timeout);
  }, [result]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(reference);
      setResult('success');
    } catch {
      // In-app browsers can disable the Clipboard API. Keep the text selectable.
      if (textRef.current) window.getSelection()?.selectAllChildren(textRef.current);
      setResult('failure');
    }
  };

  return <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
    <div className="flex flex-wrap items-center justify-between gap-x-2">
      <div className="min-w-0">
        <p className="text-xs text-slate-600">เลขอ้างอิง</p>
        <code ref={textRef} className="select-all break-all font-mono text-sm font-bold text-slate-900">{reference}</code>
      </div>
      <button type="button" aria-label="คัดลอกเลขอ้างอิง" onClick={copy}
        className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-bold text-blue-800 hover:bg-blue-100">
        {result === 'success' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
        {result === 'success' ? 'คัดลอกแล้ว' : 'คัดลอก'}
      </button>
    </div>
    <p role="status" className={result === 'failure' ? 'mt-2 text-xs font-medium text-amber-900' : 'sr-only'}>
      {result === 'success' && 'คัดลอกเลขอ้างอิงแล้ว'}
      {result === 'failure' && 'คัดลอกไม่ได้ กรุณาเลือกเลขอ้างอิงแล้วคัดลอกเอง'}
    </p>
  </div>;
}

function PinTimeline({ item }: { item: AuditEvent }) {
  const { pin } = item;
  if (!pin) return null;

  return <section className="border-t border-slate-200 pt-5">
    <h3 className="font-bold text-slate-900">ลำดับเหตุการณ์</h3>
    <ol className="mt-4 ml-1.5">
      {pinTimeline(pin, item.status).map((step, index) => (
        <li key={step.at + index} className="relative border-l-2 border-blue-100 pb-4 pl-5 last:border-transparent last:pb-0">
          <span className="absolute -left-1.5 top-1.5 h-2.5 w-2.5 rounded-full bg-blue-600 ring-4 ring-white" />
          <p className="font-semibold">{step.label}</p>
          <Timestamp value={step.at} />
        </li>
      ))}
    </ol>
    {pin.expires_at && !pin.mailed_at && !pin.mail_attempt_at && !pin.activity?.some(a => a.flow === 'PIN_RESULT' || a.flow === 'PIN_RESEND') &&
      <p className="mt-3 text-xs font-medium text-amber-900">ยังไม่มีบันทึกการส่งอีเมลแจ้งผล</p>}
  </section>;
}

export default function AuditDetailsPanel({ item, onClose, onPerson }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const { details, pin, actor_id, actor_name, target_id, target_name } = item;
  const { actionLabel, actorLabel, summary, targetLabel } = presentAuditLog(item);
  const reference = formatReference(item);
  const program = details.report || details.program_code;
  const notice = item.category === 'LINE' || item.category === 'EMAIL';
  const reason = item.attention_reason && reviewReasons[item.attention_reason];

  useDialogFocus(true, panel, onClose);
  useEffect(() => {
    const { documentElement, body } = document;
    const pageOverflow = documentElement.style.overflow;
    const bodyOverflow = body.style.overflow;
    documentElement.style.overflow = body.style.overflow = 'hidden';
    return () => {
      documentElement.style.overflow = pageOverflow;
      body.style.overflow = bodyOverflow;
    };
  }, []);

  return createPortal(
    <div className="fixed inset-0 z-[310] flex justify-end overflow-hidden bg-slate-950/50"
      onClick={event => { if (event.currentTarget === event.target) onClose(); }}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="flex h-full w-full flex-col overflow-hidden bg-white text-left text-slate-900 shadow-2xl outline-none sm:max-w-lg sm:transition-transform sm:duration-200 sm:ease-out sm:[@starting-style]:translate-x-full">
        <header className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:px-6">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-700">
            <History size={20} aria-hidden="true" />
          </span>
          <h2 id={titleId} className="flex-1 text-base font-bold sm:text-lg">รายละเอียดกิจกรรม</h2>
          <button type="button" aria-label="ปิดรายละเอียดกิจกรรม" onClick={onClose}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900">
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div tabIndex={0} role="region" aria-label="ข้อมูลกิจกรรม"
          className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain break-words px-5 py-5 text-sm leading-6 text-slate-700 [overflow-wrap:anywhere] focus-visible:-outline-offset-4 sm:px-6">
          <section className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-blue-800">{pin ? 'คำขอรีเซต PIN' : categories[item.category]}</span>
              <StatusBadge status={item.status} />
            </div>
            <h3 className="text-xl font-bold leading-8 text-slate-900">{actionLabel}</h3>
            <Timestamp value={item.created_at} />
            {summary && <p>{summary}</p>}
            {details.failed_attempts != null && <p>เข้าสู่ระบบไม่สำเร็จติดต่อกัน {details.failed_attempts} ครั้ง</p>}
            {details.locked_until && <p>ล็อกบัญชีถึง <Timestamp value={details.locked_until} /></p>}
            {details.expires_at && item.category === 'ACCESS' && <p>หมดอายุ <Timestamp value={details.expires_at} /></p>}
            {details.attempt != null && <p>การส่งครั้งที่ {details.attempt}</p>}
            {notice && item.status === 'SUCCESS' && <p className="text-xs leading-5 text-slate-600">ผู้ให้บริการรับข้อความแล้ว ยังยืนยันไม่ได้ว่าถึงผู้รับหรือเปิดอ่านแล้ว</p>}
            {program && <p>{details.report ? 'รายงาน' : 'หลักสูตร'} {program === 'CONTRACTOR' ? 'ผู้รับเหมา' : 'Supplier & Outsource'}</p>}
            {typeof details.target_count === 'number' && <p>จำนวน {details.target_count.toLocaleString('th-TH')} รายการ</p>}
          </section>

          {reason && <aside className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
            <TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-bold">{reason[0]}</p>
              <p className="mt-1">{reason[1]}</p>
            </div>
          </aside>}

          {reference && <CopyReference key={reference} reference={reference} />}

          <dl className="space-y-4">
            <div>
              <dt className="text-xs font-medium text-slate-600">ผู้ดำเนินการ{['ADMIN', 'USER'].includes(item.actor_role) && ' · บทบาทปัจจุบัน'}</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 font-bold text-slate-900">
                {actor_id && actor_name && actor_id !== target_id
                  ? <button type="button" onClick={() => onPerson(actor_id, actor_name)}
                      className="inline-flex min-h-11 max-w-full items-center gap-1 rounded-md text-left text-blue-800 hover:underline">
                      <span>{actorLabel}</span><ArrowUpRight size={16} className="shrink-0" aria-hidden="true" />
                    </button>
                  : item.actor_role !== 'SYSTEM' && item.actor_role !== 'APPLICANT' && <span>{actorLabel}</span>}
                <RoleBadge role={item.actor_role} />
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-600">เกี่ยวข้องกับ</dt>
              <dd className="mt-1">
                <p className="font-bold text-slate-900">{targetLabel}</p>
                {item.vendor_name && item.vendor_name !== targetLabel && <p className="text-slate-600">{item.vendor_name}</p>}
              </dd>
            </div>
          </dl>

          <PinTimeline item={item} />

          <details className="border-t border-slate-200 pt-1 text-xs leading-5 text-slate-600">
            <summary tabIndex={0} className="w-fit cursor-pointer rounded-md py-3 font-semibold">รหัสอ้างอิงในระบบ</summary>
            <p className="break-all">รหัสกิจกรรม {item.id}</p>
            {actor_id && <p className="mt-1">รหัสบัญชีผู้ดำเนินการ #{actor_id.slice(0, 8).toUpperCase()}</p>}
          </details>
        </div>

        <footer className="shrink-0 border-t border-slate-200 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4 sm:px-6">
          {target_id && target_name
            ? <button type="button" onClick={() => onPerson(target_id, target_name)}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800">
                <UserRound size={17} aria-hidden="true" className="shrink-0" />ดูประวัติทั้งหมดของผู้ใช้นี้
              </button>
            : <button type="button" onClick={onClose}
                className="min-h-11 w-full rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">
                ปิด
              </button>}
        </footer>
      </div>
    </div>,
    document.body,
  );
}
