import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Loader2, Mail } from 'lucide-react';
import { api } from '../services/supabaseApi';

type Props = { initialId: string; onBack: (nationalId: string) => void };

export default function ForgotPin({ initialId, onBack }: Props) {
  const [nationalId, setNationalId] = useState(initialId);
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function reset(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api.requestPinReset(nationalId, email);
      setSent(true);
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message
        : 'ไม่สามารถยืนยันผลได้ กรุณาตรวจสอบการเชื่อมต่อและอีเมล หรือติดต่อเจ้าหน้าที่ Safety');
    } finally {
      setBusy(false);
    }
  }

  const primary = 'flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-blue-600 px-4 py-3 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60';
  const input = 'mt-1.5 w-full rounded-2xl border border-slate-300 bg-slate-50 px-4 py-3 text-base text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-100';

  return <section className="relative z-10 space-y-5 text-left text-sm leading-relaxed text-slate-700">
    <div className="text-center">
      {sent ? <CheckCircle2 className="mx-auto mb-3 text-emerald-600" size={40} /> : <KeyRound className="mx-auto mb-3 text-blue-600" size={36} />}
      <h2 className="text-xl font-black text-slate-900" aria-live="polite">{sent ? 'ส่งคำขอแล้ว' : 'ลืม PIN'}</h2>
    </div>
    {sent ? <>
      <div className="space-y-2 rounded-2xl bg-blue-50 p-4 text-blue-900" role="status">
        <p>หากข้อมูลตรงกับบัญชี แอดมินจะตรวจสอบคำขอของคุณ</p>
        <p><strong>PIN เดิมยังใช้ได้จนกว่าแอดมินจะอนุมัติ</strong></p>
      </div>
      <p>เมื่ออนุมัติแล้ว ระบบจะส่งวิธีเข้าสู่ระบบและเวลาหมดอายุไปที่ <strong className="break-all">{email}</strong></p>
      <p>PIN ชั่วคราวใช้ได้ 30 นาทีหลังอนุมัติ หากไม่ได้รับอีเมล โปรดตรวจสอบจดหมายขยะหรือติดต่อเจ้าหน้าที่ Safety</p>
      <button className={primary} onClick={() => onBack(nationalId)}>กลับไปเข้าสู่ระบบ</button>
    </> : <form onSubmit={reset} className="space-y-4">
      <p className="rounded-2xl bg-blue-50 p-4 text-blue-900">กรอกข้อมูลเพื่อให้แอดมินตรวจสอบ เมื่ออนุมัติแล้ว คุณจะได้รับอีเมลแจ้งวิธีตั้ง PIN ใหม่ หากไม่มีอีเมล กรุณาติดต่อเจ้าหน้าที่ Safety</p>
      <label className="block font-bold">เลขบัตรประชาชน 13 หลัก
        <input className={input} required inputMode="numeric" pattern="[0-9]{13}" maxLength={13} autoComplete="off"
          disabled={busy} value={nationalId} onChange={e => setNationalId(e.target.value.replace(/\D/g, ''))} />
      </label>
      <label className="block font-bold">อีเมลสำหรับรับแจ้งผล
        <input className={input} required type="email" maxLength={254} autoComplete="email" placeholder="name@example.com"
          disabled={busy} aria-describedby="pin-email-hint" value={email} onChange={e => setEmail(e.target.value)} />
      </label>
      <p id="pin-email-hint" className="flex items-start gap-2 text-xs text-slate-600"><Mail size={16} className="shrink-0" />ใช้อีเมลที่คุณเปิดอ่านได้ ไม่ต้องผูกกับบัญชี</p>
      {error && <p className="rounded-xl bg-red-50 p-3 text-red-800" role="alert">{error}</p>}
      <button className={primary} disabled={busy}>
        {busy && <Loader2 size={18} className="animate-spin" />}{busy ? 'กำลังส่งคำขอ…' : 'ส่งคำขอรีเซต PIN'}
      </button>
      <button type="button" disabled={busy} onClick={() => onBack(nationalId)}
        className="flex min-h-11 w-full items-center justify-center gap-2 font-bold text-blue-700">
        <ArrowLeft size={16} /> กลับไปเข้าสู่ระบบ
      </button>
    </form>}
  </section>;
}
