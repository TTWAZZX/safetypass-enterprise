import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, RefreshCw } from 'lucide-react';
import { api } from '../services/supabaseApi';

type RequestRow = {
  id: string; name: string; vendor: string | null; maskedId: string; email: string;
  requestedAt: string; state: 'WAITING' | 'PROCESSING' | 'APPROVED'; expiresAt: string | null; busy: boolean;
};
type Action = 'approve-pin-request' | 'reject-pin-request' | 'resend-pin-result';
const formatTime = (value: string) => new Date(value).toLocaleString('th-TH', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok',
});
const reference = (id: string) => '#' + id.slice(0, 8).toUpperCase();

export default function AdminPinRequests() {
  const [linked, setLinked] = useState(() => new URLSearchParams(window.location.search).get('pinRequest'));
  const [open, setOpen] = useState(Boolean(linked));
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [verified, setVerified] = useState('');

  const refresh = useCallback(async ({ message = '', decisionError = '' } = {}) => {
    setBusy(true);
    setError(decisionError);
    setNotice(message);
    setVerified('');
    setRows([]);
    try {
      const result = await api.managePinRequests('list-pin-requests');
      setRows(result.requests);
    } catch {
      setError([decisionError, 'โหลดคำขอรีเซต PIN ไม่สำเร็จ กรุณาโหลดรายการใหม่'].filter(Boolean).join(' '));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  function toggleInbox() {
    if (!open && !busy) void refresh();
    setOpen(!open);
  }

  function clearLink() {
    if (!linked) return;
    const url = new URL(window.location.href);
    url.searchParams.delete('pinRequest');
    window.history.replaceState({}, '', url);
    setLinked(null);
  }

  async function decide(item: RequestRow, action: Action) {
    if (busy || (action === 'approve-pin-request' && verified !== item.id)) return;
    if (action === 'reject-pin-request' && !window.confirm('ปฏิเสธคำขอ ' + reference(item.id) + ' โดยคง PIN เดิมไว้หรือไม่?')) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api.managePinRequests(action, item.id, verified === item.id);
      let message: string;
      if (action === 'reject-pin-request') message = 'ปฏิเสธคำขอแล้ว PIN เดิมยังใช้ได้';
      else if (action === 'resend-pin-result') message = 'ส่งอีเมลแจ้งผลแล้ว เวลา PIN หมดอายุยังคงเดิม';
      else message = `อนุมัติแล้ว PIN หมดอายุ ${formatTime(result.expiresAt)} น. • ${result.emailSent
        ? 'ส่งอีเมลแจ้งผู้ขอแล้ว' : 'ยังยืนยันการส่งอีเมลไม่ได้ รอ 30 วินาทีแล้วโหลดรายการใหม่เพื่อส่งซ้ำ'}`;
      if (action !== 'approve-pin-request' || result.emailSent) clearLink();
      await refresh({ message: reference(item.id) + ' ' + message });
    } catch (err) {
      // Another admin may have decided the request, or the response was lost.
      // Reload the current state without repeating a reset or sending mail.
      const decisionError = err instanceof Error && !(err instanceof TypeError) ? err.message : 'ตรวจสอบผลไม่ได้ กรุณาตรวจสอบสถานะคำขอ';
      await refresh({ decisionError });
    }
  }

  const visible = linked ? rows.filter(item => item.id === linked) : rows;
  return <section className="mb-5 rounded-2xl border border-blue-200 bg-white p-4 text-sm text-slate-800 shadow-sm">
    <div className="flex items-center justify-between gap-2">
      <button type="button" aria-expanded={open} className="flex min-h-11 items-center gap-2 text-left font-bold text-blue-800"
        onClick={toggleInbox}>
        <KeyRound size={19} /> คำขอรีเซต PIN {busy ? '(…)' : `(${rows.length})`} {open ? '▴' : '▾'}
      </button>
      <button type="button" disabled={busy} aria-label="โหลดคำขอรีเซต PIN ใหม่" onClick={() => void refresh()}
        className="flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
        <RefreshCw size={17} className={busy ? 'animate-spin' : ''} />
      </button>
    </div>
    {error && <p role="alert" className="my-2 text-red-800">{error}</p>}
    {notice && <p role="status" className="my-2 rounded-xl bg-blue-50 p-3 font-bold text-blue-900">{notice}</p>}
    {open && <>
      {linked && <button className="min-h-11 font-bold text-blue-700 underline" onClick={clearLink}>ดูคำขอทั้งหมด</button>}
      {!busy && !error && visible.length === 0 && <p className="py-2">
        {linked ? 'คำขอนี้ดำเนินการแล้ว หมดอายุ หรือไม่พบในระบบ' : 'ไม่มีคำขอรอดำเนินการ'}
      </p>}
      {visible.map(item => <article key={item.id} className="mt-3 space-y-3 rounded-xl border border-slate-200 p-4">
        <div className="flex flex-wrap justify-between gap-1 text-xs text-slate-600">
          <strong>{reference(item.id)}</strong><span>ส่งเมื่อ {formatTime(item.requestedAt)} น.</span>
        </div>
        <p className="break-words font-bold">{item.name} • {item.vendor || 'ไม่ระบุบริษัท'}</p>
        <p>เลขบัตร {item.maskedId}</p>
        <p className="break-all">อีเมลรับผล <strong>{item.email}</strong></p>
        {item.state === 'APPROVED' ? <>
          <p className="text-amber-900">อนุมัติแล้ว แต่ยังไม่ยืนยันการส่งอีเมล PIN หมดอายุ {formatTime(item.expiresAt!)} น.</p>
          <button disabled={busy || item.busy} className="min-h-11 rounded-xl bg-blue-700 px-4 font-bold text-white disabled:opacity-60"
            onClick={() => decide(item, 'resend-pin-result')}>ส่งอีเมลแจ้งผลซ้ำ</button>
          {item.busy && <p>รอ 30 วินาทีแล้วโหลดรายการใหม่เพื่อส่งซ้ำ</p>}
        </> : item.busy ? <p>กำลังดำเนินการ หากยังไม่สำเร็จให้โหลดรายการใหม่ใน 2 นาที</p> : <>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-amber-50 p-3 text-amber-950">
            <input type="checkbox" disabled={busy} checked={verified === item.id} className="mt-1 h-5 w-5 shrink-0"
              onChange={event => setVerified(event.target.checked ? item.id : '')} />
            ตรวจตัวตนผู้ขอผ่านช่องทางที่เชื่อถือได้แล้ว และยืนยันว่าอีเมลนี้เป็นของผู้ขอ
          </label>
          <div className="flex flex-wrap gap-2">
            <button disabled={busy || verified !== item.id} className="min-h-11 flex-1 rounded-xl bg-blue-700 px-4 font-bold text-white disabled:bg-slate-500"
              onClick={() => decide(item, 'approve-pin-request')}>{item.state === 'PROCESSING' ? 'ลองรีเซตอีกครั้ง' : 'อนุมัติและรีเซต PIN'}</button>
            {item.state === 'WAITING' && <button disabled={busy} onClick={() => decide(item, 'reject-pin-request')}
              className="min-h-11 rounded-xl bg-red-50 px-4 font-bold text-red-800">ปฏิเสธ</button>}
          </div>
        </>}
      </article>)}
    </>}
  </section>;
}
