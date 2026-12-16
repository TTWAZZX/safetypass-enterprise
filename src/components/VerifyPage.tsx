import React, { useEffect, useState } from 'react';
import { supabase } from '../services/supabaseClient';
import RefreshButton from './RefreshButton';
import { 
  ShieldCheck, 
  ShieldAlert, 
  User, 
  Building2, 
  CalendarDays, 
  Loader2,
  AlertTriangle,
  Clock,
  Fingerprint,
  FileText
} from 'lucide-react';

const maskNationalId = (id: string): string => {
  if (!id || id.length < 13) return id;
  return `${id.slice(0, 1)}-${id.slice(1, 5)}-XXXXX-${id.slice(10, 12)}-${id.slice(12)}`;
};

const VerifyPage: React.FC = () => {
  // ✅ มีสถานะ EXPIRED แยกออกมาให้ชัดเจน
  const [status, setStatus] = useState<'LOADING' | 'VALID' | 'EXPIRED' | 'NOT_FOUND' | 'SUSPENDED' | 'ERROR'>('LOADING');
  const [userData, setUserData] = useState<any>(null);
  const [revision, setRevision] = useState(0);

  // ✅ เพิ่ม State สำหรับแยกว่ากำลังตรวจบัตรประเภทไหน และวันหมดอายุคือวันไหน
  const [verifyMode, setVerifyMode] = useState<'INDUCTION' | 'WORK_PERMIT' | 'SUPPLIER_OUTSOURCE'>('INDUCTION');
  const [verifiedExpiryDate, setVerifiedExpiryDate] = useState<string | null>(null);
  const [activePermitObj, setActivePermitObj] = useState<any>(null);

  const refresh = () => {
    if (status === 'LOADING') return;
    // Never keep showing an old authorization during a new verification.
    setStatus('LOADING');
    setUserData(null);
    setActivePermitObj(null);
    setVerifiedExpiryDate(null);
    setRevision(value => value + 1);
  };
  const refreshButton = <RefreshButton label="รีเฟรชสถานะบัตร" onRefresh={refresh} busy={status === 'LOADING'} />;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    try {
      const urlParams = new URLSearchParams(window.location.search);
      let userId = urlParams.get('id');
      const permitId = urlParams.get('permit'); 
      const supplierToken = urlParams.get('supplier');
      const inductionToken = urlParams.get('induction');
      const workPermitToken = urlParams.get('workPermit');

      if (!userId) {
        const pathParts = window.location.pathname.split('/');
        const potentialId = pathParts[pathParts.length - 1];
        if (potentialId && potentialId !== 'verify') {
          userId = potentialId;
        }
      }

      if (supplierToken) {
        void checkSupplierOutsourceStatus(signal, supplierToken);
      } else if (workPermitToken) {
        void checkPermitStatus(signal, workPermitToken, true);
      } else if (inductionToken) {
        void checkUserStatus(signal, inductionToken, true);
      } else if (permitId) {
        void checkPermitStatus(signal, permitId);
      } else if (userId) {
        void checkUserStatus(signal, decodeURIComponent(userId));
      } else {
        setStatus('NOT_FOUND');
      }
    } catch {
      setStatus('NOT_FOUND');
    }
    return () => controller.abort();
  }, [revision]);

  const checkSupplierOutsourceStatus = async (signal: AbortSignal, token: string) => {
    try {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)) {
        setStatus('NOT_FOUND');
        return;
      }
      const { data, error } = await supabase.rpc('verify_supplier_outsource_pass', { token_param: token }).abortSignal(signal);
      if (signal.aborted) return;
      if (error) throw error;
      const pass = data?.[0];
      if (!pass) {
        setStatus('NOT_FOUND');
        return;
      }
      setUserData({
        name: pass.name,
        vendors: { name: pass.vendor_name },
        participant_type: pass.participant_type,
        work_type: pass.work_type,
        score: pass.score,
        total_questions: pass.total_questions,
        test_date: pass.test_date,
      });
      setVerifyMode('SUPPLIER_OUTSOURCE');
      setVerifiedExpiryDate(pass.expires_at);
      setActivePermitObj(null);
      setStatus(pass.is_active ? 'VALID' : 'EXPIRED');
    } catch {
      if (!signal.aborted) setStatus('ERROR');
    }
  };

  const checkPermitStatus = async (signal: AbortSignal, value: string, isToken = false) => {
    try {
      const query = isToken
        ? supabase.rpc('verify_work_permit_token', { token_param: value })
        : supabase.rpc('verify_safety_pass', { permit_no_param: value });
      const { data, error } = await query.abortSignal(signal);
      if (signal.aborted) return;
      if (error) throw error;
      if (!data?.[0]) {
        setStatus('NOT_FOUND');
        return;
      }

      const pass = data[0];
      const permit = { permit_no: pass.permit_no, expire_date: pass.expire_date };
      setUserData({ name: pass.name, vendors: { name: pass.vendor_name }, national_id: '' });
      setVerifyMode('WORK_PERMIT');
      setVerifiedExpiryDate(pass.expire_date);
      setActivePermitObj(permit);
      setStatus(pass.is_active ? 'VALID' : 'EXPIRED');
    } catch {
      if (!signal.aborted) setStatus('ERROR');
    }
  };

  const checkUserStatus = async (signal: AbortSignal, id: string, isToken = false) => {
    try {
      const normalizedId = id.trim();
      if (!isToken && !/^\d{13}$/.test(normalizedId)) {
        setStatus('NOT_FOUND');
        return;
      }

      const query = isToken
        ? supabase.rpc('verify_induction_pass_token', { token_param: normalizedId })
        : supabase.rpc('verify_induction_pass', { national_id_param: normalizedId });
      const { data, error } = await query.abortSignal(signal);
      if (signal.aborted) return;
      if (error) throw error;

      const pass = data?.[0];
      if (!pass) {
        setStatus('NOT_FOUND');
        return;
      }

      setUserData({
        name: pass.name,
        vendors: { name: pass.vendor_name },
        masked_national_id: pass.masked_national_id,
      });
      setVerifyMode('INDUCTION');
      setVerifiedExpiryDate(pass.induction_expiry);
      setActivePermitObj(null);

      if (!pass.is_active) {
        setStatus('SUSPENDED');
        return;
      }

      const expiryTime = pass.induction_expiry ? new Date(pass.induction_expiry).getTime() : 0;
      setStatus(expiryTime > Date.now() ? 'VALID' : 'EXPIRED');
    } catch {
      if (!signal.aborted) setStatus('ERROR');
    }
  };

  if (status === 'LOADING' || ((status === 'VALID' || status === 'EXPIRED') && !userData)) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-6">
        <div className="relative">
          <Loader2 className="w-16 h-16 text-blue-600 animate-spin" strokeWidth={1.5} />
          <Fingerprint className="absolute inset-0 m-auto w-6 h-6 text-blue-400 animate-pulse" />
        </div>
        <p role="status" className="text-slate-500 font-black uppercase text-[10px] tracking-[0.3em] mt-6 animate-pulse">
          Authenticating Identity...
        </p>
        {revision > 0 && <div className="mt-4">{refreshButton}</div>}
      </div>
    );
  }

  if (status === 'NOT_FOUND' || status === 'SUSPENDED' || status === 'ERROR') {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#f8fafc] p-8 text-center">
        <div className="bg-white p-8 rounded-[2.5rem] shadow-xl border border-slate-100 max-w-sm w-full">
          <div className="bg-red-50 w-20 h-20 rounded-3xl flex items-center justify-center mx-auto mb-6">
            <AlertTriangle className="w-10 h-10 text-red-500" />
          </div>
          <h1 className="text-xl font-black text-slate-800 uppercase tracking-tight">
              {status === 'ERROR' ? 'ตรวจสอบสถานะบัตรไม่สำเร็จ' : status === 'SUSPENDED' ? 'Account Suspended' : 'Record Not Found'}
          </h1>
          <p role="alert" className="text-sm text-slate-600 font-bold mt-2 leading-relaxed">
            {status === 'ERROR' ? 'กรุณาตรวจสอบการเชื่อมต่อแล้วกดรีเฟรชอีกครั้ง'
              : status === 'SUSPENDED' ? 'สิทธิ์ของคุณถูกระงับชั่วคราว โปรดติดต่อเจ้าหน้าที่' : 'ข้อมูลไม่ถูกต้อง หรือไม่มีรหัสนี้อยู่ในระบบ'}
          </p>
          <div className="mt-4 flex justify-center">{refreshButton}</div>
          <button onClick={() => window.location.href = '/'} className="mt-8 w-full py-4 bg-slate-900 text-white font-black rounded-2xl text-[10px] uppercase tracking-widest active:scale-95 transition-all">
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  // ✅ ตัวแปรคุมธีมสี (แบ่งเป็น 3 โทน: ผ่าน = เขียว, หมดอายุ = ส้ม, อื่นๆ = แดง)
  const isSuccess = status === 'VALID';
  const isExpired = status === 'EXPIRED';

  const mainBg = isSuccess ? 'bg-emerald-500' : isExpired ? 'bg-amber-500' : 'bg-rose-500';
  const headerBg = isSuccess ? 'bg-gradient-to-b from-emerald-500 to-emerald-600' : isExpired ? 'bg-gradient-to-b from-amber-500 to-amber-600' : 'bg-gradient-to-b from-rose-500 to-rose-600';
  const iconColor = isSuccess ? 'text-emerald-500' : isExpired ? 'text-amber-500' : 'text-rose-500';
  const boxBg = isSuccess ? 'bg-emerald-50' : isExpired ? 'bg-amber-50' : 'bg-rose-50';
  const boxBorder = isSuccess ? 'border-emerald-100' : isExpired ? 'border-amber-100' : 'border-rose-100';
  const textMuted = isSuccess ? 'text-emerald-600/60' : isExpired ? 'text-amber-600/60' : 'text-rose-600/60';
  const textBold = isSuccess ? 'text-emerald-700' : isExpired ? 'text-amber-700' : 'text-rose-700';

  return (
    <div className={`min-h-screen p-4 md:p-6 flex flex-col items-center justify-center transition-colors duration-700 ${mainBg}`}>
      
      <div className="mb-6 flex flex-col items-center gap-2 text-white animate-in slide-in-from-top-4">
         <div className="bg-white/20 p-2 rounded-full backdrop-blur-md border border-white/30">
            <ShieldCheck size={20} />
         </div>
         {/* เปลี่ยน Title ด้านบนให้ตรงกับประเภทบัตร */}
         <span className="text-[10px] font-black uppercase tracking-[0.4em] text-center">
            {verifyMode === 'WORK_PERMIT' ? 'Work Permit Verification' : verifyMode === 'SUPPLIER_OUTSOURCE' ? 'Supplier & Outsource Verification' : 'Safety Pass Verification'}
         </span>
      </div>

      <div className="bg-white w-full max-w-[360px] rounded-[3rem] shadow-[0_40px_80px_-15px_rgba(0,0,0,0.3)] overflow-hidden relative border-4 border-white/50 animate-in zoom-in duration-500">
        
        <div className={`pt-10 pb-8 text-center px-6 ${headerBg}`}>
          <div className="bg-white/10 w-24 h-24 rounded-[2rem] flex items-center justify-center mx-auto mb-4 backdrop-blur-md border border-white/20 shadow-xl">
            {isSuccess ? (
              <ShieldCheck className="w-14 h-14 text-white drop-shadow-lg" strokeWidth={1.5} />
            ) : isExpired ? (
              <Clock className="w-14 h-14 text-white drop-shadow-lg animate-pulse" strokeWidth={1.5} />
            ) : (
              <ShieldAlert className="w-14 h-14 text-white drop-shadow-lg" strokeWidth={1.5} />
            )}
          </div>
          <h1 className="text-4xl font-black text-white uppercase tracking-tighter">
            {isSuccess ? 'AUTHORIZED' : isExpired ? 'EXPIRED' : 'DENIED'}
          </h1>
          <p className="text-white/80 font-black text-[10px] uppercase tracking-[0.2em] mt-2">
            {isSuccess 
              ? 'อนุญาตให้เข้าปฏิบัติงาน' 
              : isExpired 
                ? (verifyMode === 'WORK_PERMIT' ? 'ใบอนุญาตทำงานหมดอายุ' : 'ประวัติการอบรมหมดอายุ')
                : 'ไม่อนุญาต - ตรวจพบข้อผิดพลาด'}
          </p>
        </div>

        <div className="p-8 space-y-4">
          <div className="text-center relative mb-6">
            <div className="w-20 h-20 bg-slate-50 rounded-[1.5rem] mx-auto mb-4 flex items-center justify-center border border-slate-100 shadow-inner relative overflow-hidden group">
               {userData?.avatar_url ? (
                  <img src={userData.avatar_url} alt="Profile" className="w-full h-full object-cover" />
               ) : (
                  <User className="w-8 h-8 text-slate-300" />
               )}
               <div className="absolute inset-0 bg-blue-600/5 opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
            <h2 className="text-xl font-black text-slate-900 leading-tight uppercase tracking-tight">{userData?.name || 'Unknown User'}</h2>
            <p className="text-[10px] text-slate-400 font-bold mt-1.5 tracking-widest font-mono">
              {userData?.masked_national_id || (userData?.national_id ? maskNationalId(userData.national_id) : '-')}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3">
            <div className="flex items-center gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-100/50">
              <div className="bg-white p-2.5 rounded-xl shadow-sm border border-slate-100"><Building2 className="w-4 h-4 text-blue-500"/></div>
              <div className="min-w-0">
                <p className="text-[8px] uppercase text-slate-400 font-black tracking-widest">Affiliation / สังกัด</p>
                <p className="font-bold text-slate-700 text-sm truncate">{userData?.vendors?.name || 'Authorized Personnel'}</p>
              </div>
            </div>

            {/* โชว์กล่องเลข Permit เฉพาะเวลาที่เป็น Work Permit เท่านั้น */}
            {verifyMode === 'WORK_PERMIT' && activePermitObj && (
               <div className="flex items-center gap-4 p-4 bg-blue-50/50 rounded-2xl border border-blue-100">
                  <div className="bg-white p-2.5 rounded-xl shadow-sm border border-blue-100"><FileText className="w-4 h-4 text-blue-500"/></div>
                  <div className="min-w-0">
                    <p className="text-[8px] uppercase text-blue-400 font-black tracking-widest">Work Permit Number</p>
                    <p className="font-bold text-blue-700 text-sm truncate">{activePermitObj.permit_no}</p>
                  </div>
               </div>
            )}

            {verifyMode === 'SUPPLIER_OUTSOURCE' && (
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4">
                  <p className="text-[8px] font-black uppercase tracking-widest text-emerald-500">Type / Work</p>
                  <p className="mt-1 text-xs font-black text-emerald-800">{userData?.participant_type} / {userData?.work_type}</p>
                </div>
                <div className="rounded-2xl border border-blue-100 bg-blue-50/50 p-4">
                  <p className="text-[8px] font-black uppercase tracking-widest text-blue-500">Score</p>
                  <p className="mt-1 text-xs font-black text-blue-800">{userData?.score} / {userData?.total_questions}</p>
                </div>
              </div>
            )}

            <div className={`flex items-center gap-4 p-4 rounded-2xl border transition-all ${boxBg} ${boxBorder}`}>
              <div className="bg-white p-2.5 rounded-xl shadow-sm border border-white">
                <CalendarDays className={`w-4 h-4 ${iconColor}`}/>
              </div>
              <div>
                <p className={`text-[8px] uppercase font-black tracking-widest ${textMuted}`}>
                  {verifyMode === 'WORK_PERMIT' ? 'Permit Valid Until' : verifyMode === 'SUPPLIER_OUTSOURCE' ? 'Supplier & Outsource Valid Until' : 'Induction Valid Until'}
                </p>
                <p className={`font-black text-sm ${textBold}`}>
                  {verifiedExpiryDate ? new Date(verifiedExpiryDate).toLocaleDateString('th-TH', { 
                    day: 'numeric', month: 'short', year: 'numeric' 
                  }) : 'Not Available'}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="p-5 bg-slate-50 text-center border-t border-slate-100 space-y-1">
          <div className="flex justify-center pb-2">{refreshButton}</div>
          <div className="flex items-center justify-center gap-1.5 text-slate-400">
             <Clock size={12} className="opacity-60" />
             <p className="text-[9px] font-black uppercase tracking-widest">
               VERIFIED AT {new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
             </p>
          </div>
          <p className="text-[8px] text-slate-300 font-bold uppercase tracking-tighter">
            System Node: SP-AUTH-GATE-2026
          </p>
        </div>
      </div>
    </div>
  );
};

export default VerifyPage;
