import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Loader2, Mail } from 'lucide-react';
import { api } from '../services/supabaseApi';

type Props = { initialId: string; onBack: (nationalId: string) => void };

export default function ForgotPin({ initialId, onBack }: Props) {
  const [nationalId, setNationalId] = useState(initialId);
  const [email, setEmail] = useState('');
  const [result, setResult] = useState<{ expiresAt: string; emailSent: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function reset(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      setResult(await api.resetForgottenPin(nationalId, email));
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
      {result ? <CheckCircle2 className="mx-auto mb-3 text-emerald-600" size={40} /> : <KeyRound className="mx-auto mb-3 text-blue-600" size={36} />}
      <h2 className="text-xl font-black text-slate-900" aria-live="polite">{result ? 'รีเซต PIN สำเร็จแล้ว' : 'ลืม PIN'}</h2>
    </div>
    {result ? <>
      <div className="space-y-2 rounded-2xl bg-emerald-50 p-4 text-emerald-900" role="status">
        <p>ใช้<strong>เลขท้ายบัตรประชาชน 6 หลัก</strong> เป็น PIN ชั่วคราวได้ภายใน 30 นาที</p>
        <p className="font-bold">หมดอายุ {new Date(result.expiresAt).toLocaleString('th-TH', {
          timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short',
        })} น. (เวลาไทย)</p>
      </div>
      <p className={result.emailSent ? 'text-slate-700' : 'text-amber-800'}>
        {result.emailSent ? 'ส่งรายละเอียดไปยังอีเมลที่ระบุแล้ว' : 'ส่งอีเมลไม่สำเร็จ แต่ใช้ PIN ชั่วคราวได้เลย ไม่ต้องรีเซตซ้ำ'}
      </p>
      <p>ใช้เบราว์เซอร์เดิมบนเครื่องนี้ หากเปิดหน้าเข้าสู่ระบบค้างไว้ ให้รีเฟรช 1 ครั้งก่อนกรอกข้อมูล แล้วตั้ง PIN ใหม่หลังเข้าสู่ระบบ</p>
      <p className="text-xs text-slate-600">หากต้องการกู้ PIN ได้อีก ให้เลือกจำเครื่องอีกครั้งเมื่อเข้าสู่ระบบด้วย PIN ใหม่</p>
      <button className={primary} onClick={() => onBack(nationalId)}>กลับไปเข้าสู่ระบบ</button>
    </> : <form onSubmit={reset} className="space-y-4">
      <p className="rounded-2xl bg-blue-50 p-4 text-blue-900">ใช้เบราว์เซอร์ที่เคยเลือก “จำเครื่องนี้ไว้กู้ PIN” หากยังไม่ได้เปิดไว้ ไม่มีอีเมล หรือเปลี่ยนเครื่อง กรุณาติดต่อเจ้าหน้าที่ Safety เพื่อรีเซต PIN</p>
      <label className="block font-bold">เลขบัตรประชาชน 13 หลัก
        <input className={input} required inputMode="numeric" pattern="[0-9]{13}" maxLength={13} autoComplete="off"
          disabled={busy} value={nationalId} onChange={e => setNationalId(e.target.value.replace(/\D/g, ''))} />
      </label>
      <label className="block font-bold">อีเมลสำหรับรับแจ้งผล
        <input className={input} required type="email" maxLength={254} autoComplete="email" placeholder="name@example.com"
          disabled={busy} aria-describedby="pin-email-hint" value={email} onChange={e => setEmail(e.target.value)} />
      </label>
      <p id="pin-email-hint" className="flex items-start gap-2 text-xs text-slate-600"><Mail size={16} className="shrink-0" />ใช้เพื่อแจ้งผลครั้งนี้เท่านั้น ไม่ผูกกับบัญชี</p>
      {error && <p className="rounded-xl bg-red-50 p-3 text-red-800" role="alert">{error}</p>}
      <button className={primary} disabled={busy}>
        {busy && <Loader2 size={18} className="animate-spin" />}{busy ? 'กำลังรีเซต PIN…' : 'รีเซต PIN'}
      </button>
      <button type="button" disabled={busy} onClick={() => onBack(nationalId)}
        className="flex min-h-11 w-full items-center justify-center gap-2 font-bold text-blue-700">
        <ArrowLeft size={16} /> กลับไปเข้าสู่ระบบ
      </button>
    </form>}
  </section>;
}
