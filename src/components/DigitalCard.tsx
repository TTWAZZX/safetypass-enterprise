import React, { useRef, useState } from 'react';
import QRCode from 'react-qr-code';
import RefreshButton from './RefreshButton';
import { User, WorkPermitSession, SupplierOutsourceStatus } from '../types';
import { 
  Download, 
  CheckCircle2, 
  ShieldCheck, 
  Loader2,
  Building2,
  Ticket, 
  User as UserIcon,
  ArrowLeft,
  Shield
} from 'lucide-react';

interface DigitalCardProps {
  user: User;
  onBack: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  type?: 'INDUCTION' | 'WORK_PERMIT' | 'SUPPLIER_OUTSOURCE';
  permit?: WorkPermitSession | null;
  supplierStatus?: SupplierOutsourceStatus | null;
}

const DigitalCard: React.FC<DigitalCardProps> = ({ 
  user, 
  onBack, 
  onRefresh,
  refreshing,
  type = 'INDUCTION', 
  permit,
  supplierStatus,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);
  // ✅ เพิ่ม State สำหรับโชว์รูปที่แคปเสร็จแล้ว
  const [previewImage, setPreviewImage] = useState<string | null>(null);

  const isPermit = type === 'WORK_PERMIT';
  const isSupplier = type === 'SUPPLIER_OUTSOURCE';
  const themeColor = isPermit 
    ? 'from-slate-900 via-indigo-950 to-purple-950' 
    : isSupplier ? 'from-slate-900 via-emerald-950 to-teal-950' : 'from-[#0f172a] via-[#1e293b] to-[#064e3b]';
  const accentColor = isPermit ? 'text-purple-400' : 'text-emerald-400';
  const cardTitle = isPermit ? 'WORK PERMIT' : isSupplier ? 'SUPPLIER & OUTSOURCE' : 'SAFETY PASS';
  const cardIcon = isPermit ? <Ticket className={accentColor} size={20} /> : <ShieldCheck className={accentColor} size={20} />;
  
  const displayId = isPermit ? permit?.permit_no : isSupplier
    ? `${supplierStatus?.participant_type || '-'} / ${supplierStatus?.work_type || '-'}`
    : user.national_id;
  const idLabel = isPermit ? 'PERMIT NO.' : isSupplier ? 'TYPE / WORK TYPE' : 'NATIONAL ID';
  
  // ✅ ปรับ Format ให้แสดงปีแบบ 4 หลัก (เช่น 2569) ให้ตรงกับหน้า Verify 100%
  const formatThaiDate = (dateVal: string | Date | undefined | null) => {
    if (!dateVal) return '-';
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }); // เปลี่ยน 2-digit เป็น numeric
  };

  const expiryDate = isPermit ? formatThaiDate(permit?.expire_date) : isSupplier
    ? formatThaiDate(supplierStatus?.expires_at) : formatThaiDate(user.induction_expiry);

  const issueDate = isPermit && (permit as any)?.created_at
    ? formatThaiDate((permit as any).created_at)
    : isSupplier ? formatThaiDate(supplierStatus?.last_test_at) : formatThaiDate(new Date());

  // 🔥 แก้ไขตัวบั๊ก! ใช้ encodeURIComponent ครอบ permit_no เผื่อมันเป็นภาษาไทยแบบคำว่า "ทดสอบ"
  const verification = isPermit
    ? ['workPermit', permit?.verification_token]
    : isSupplier
      ? ['supplier', supplierStatus?.verification_token]
      : ['induction', user.induction_verification_token];
  const qrValue = verification[1]
    ? `${window.location.origin}/verify?${verification[0]}=${encodeURIComponent(verification[1])}`
    : '';

  // ✅ อัปเกรดระบบ Download ล็อกขนาดและแก้อาการภาพเบี้ยว/ตัวหนังสือขาด
  const handleDownload = async () => {
    if (!cardRef.current) return;
    setDownloading(true);
    try {
      await new Promise(resolve => setTimeout(resolve, 800)); // เพิ่มเวลาให้ฟอนต์โหลดเสร็จสมบูรณ์
      const { default: html2canvas } = await import('html2canvas');
      const canvas = await html2canvas(cardRef.current, { 
        scale: 3, 
        useCORS: true, 
        allowTaint: true,
        backgroundColor: null,
        logging: false,
        // 🔥 ล็อกขนาดและตำแหน่งให้ตรงกับความเป็นจริง 100%
        width: cardRef.current.offsetWidth,
        height: cardRef.current.offsetHeight,
        scrollX: 0,
        scrollY: 0,
      });
      const image = canvas.toDataURL("image/png", 1.0);
      
      setPreviewImage(image);
      
    } catch (err) {
      console.error(err);
      alert("บันทึกรูปภาพไม่สำเร็จ");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="flex flex-col items-center min-h-screen p-4 animate-in fade-in duration-700 text-left">
      
      <div className="w-full max-w-[320px] flex items-center justify-between mb-6">
        <button onClick={onBack} className="flex items-center gap-1.5 text-slate-400 hover:text-blue-600 transition-colors py-2 px-1 rounded-xl active:bg-slate-100">
            <ArrowLeft size={16}/>
            <span className="text-[10px] font-black uppercase tracking-widest">Back</span>
        </button>
        <div className={`hidden sm:block px-3 py-1 rounded-lg border text-[9px] font-black uppercase tracking-tighter ${isPermit ? 'bg-purple-50 text-purple-600 border-purple-100' : 'bg-emerald-50 text-emerald-600 border-emerald-100'}`}>
          Digital Identity
        </div>
        <RefreshButton label="รีเฟรชข้อมูลบัตร" onRefresh={onRefresh} busy={refreshing} disabled={downloading || !!previewImage} />
      </div>

      <div className="text-center mb-6">
         <h2 className="text-xl font-black text-slate-900 uppercase tracking-tight">
            {isPermit ? 'Contractor Work Permit' : isSupplier ? 'Supplier & Outsource Pass' : 'Personnel Safety Pass'}
         </h2>
         <p className="text-[10px] text-slate-400 font-bold uppercase mt-1 tracking-wide">
            {isPermit || isSupplier ? 'Show to security at entry point' : 'Verified Safety Induction Status'}
         </p>
      </div>

      <div className="relative group touch-none max-w-full">
        <div 
          ref={cardRef}
          className={`w-[310px] max-w-[calc(100vw-2rem)] ${isSupplier ? 'h-[520px]' : 'h-[480px]'} bg-gradient-to-br ${themeColor} rounded-[2.5rem] shadow-[0_32px_64px_-16px_rgba(0,0,0,0.5)] overflow-hidden relative text-white border border-white/10`}
        >
          <div className={`absolute top-0 right-0 w-40 h-40 rounded-full blur-[80px] -translate-y-1/2 translate-x-1/2 opacity-40 ${isPermit ? 'bg-pink-600' : 'bg-blue-600'}`}></div>
          <div className={`absolute bottom-0 left-0 w-40 h-40 rounded-full blur-[80px] translate-y-1/2 -translate-x-1/2 opacity-30 ${isPermit ? 'bg-indigo-600' : 'bg-emerald-600'}`}></div>

          <div className="p-6 relative z-10 flex justify-between items-start">
            <div className="min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <div className="bg-white/10 p-1.5 rounded-lg backdrop-blur-md border border-white/20">
                    {cardIcon}
                </div>
                <span className="font-black text-sm tracking-widest uppercase">{cardTitle}</span>
              </div>
              <p className="text-[7px] text-slate-400 font-bold uppercase tracking-[0.3em] ml-1">Identity Confirmed</p>
            </div>
            <div className="p-1.5 bg-white/5 rounded-lg backdrop-blur-md border border-white/10 opacity-40">
               <Shield size={14} className="text-white" />
            </div>
          </div>

          <div className="px-6 relative z-10 text-center mt-0">
            <div className={`w-20 h-20 mx-auto bg-gradient-to-b p-[2.5px] rounded-[1.8rem] shadow-2xl mb-4 ${isPermit ? 'from-pink-400 to-indigo-500' : 'from-blue-400 to-emerald-400'}`}>
              <div className="w-full h-full bg-slate-900 rounded-[1.6rem] overflow-hidden flex items-center justify-center border border-white/10">
                {user.avatar_url ? (
                  <img 
                    src={user.avatar_url} 
                    alt="Profile" 
                    className="w-full h-full object-cover" 
                    crossOrigin="anonymous" 
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-3xl font-black text-white uppercase">
                    {user.name ? user.name.charAt(0) : <UserIcon size={32} className="text-slate-500 opacity-50"/>}
                  </div>
                )}
              </div>
            </div>
            
            <h3 className="text-lg font-black mb-1 truncate tracking-tight uppercase px-2">{user.name}</h3>
            {/* 🔥 แก้ไขคำสั่ง CSS ที่ทำให้ html2canvas ตัดข้อความแหว่ง เปลี่ยนมาใช้ break-words แทน */}
            <div className="flex items-center justify-center gap-1.5 text-slate-400 text-[9px] mb-2 font-bold uppercase tracking-wide px-4">
               <Building2 size={10} className="opacity-50 flex-shrink-0" />
               <span className="break-words text-center leading-tight">{user.vendors?.name || 'Authorized Contractor'}</span>
            </div>

            <div className="grid grid-cols-2 gap-3 bg-slate-950/40 rounded-[1.5rem] p-4 backdrop-blur-xl border border-white/5 shadow-inner">
               <div className="text-left">
                  <p className="text-[7px] text-slate-500 uppercase font-black tracking-widest mb-0.5">Issue Date</p>
                  <p className={`font-black text-[11px] ${accentColor}`}>{issueDate}</p>
               </div>
               <div className="text-left">
                  <p className="text-[7px] text-slate-500 uppercase font-black tracking-widest mb-0.5">Expiry Date</p>
                  <p className="font-black text-[11px] text-red-400">{expiryDate}</p>
               </div>
               <div className="col-span-2 text-left pt-2.5 border-t border-white/5">
                  <p className="text-[7px] text-slate-500 uppercase font-black tracking-widest mb-0.5">{idLabel}</p>
                  <p className="font-mono text-[11px] font-bold tracking-widest text-slate-200">{displayId}</p>
               </div>
               {isSupplier && (
                 <div className="col-span-2 text-left pt-2.5 border-t border-white/5">
                   <p className="text-[7px] text-slate-500 uppercase font-black tracking-widest mb-0.5">SCORE</p>
                   <p className="font-black text-[11px] text-emerald-400">{supplierStatus?.last_score ?? '-'} / {supplierStatus?.total_questions ?? '-'}</p>
                 </div>
               )}
            </div>
          </div>

          <div className="absolute bottom-0 w-full p-5 bg-slate-950/60 backdrop-blur-2xl border-t border-white/5 flex items-center justify-between">
             <div className="bg-white p-1 rounded-xl shadow-lg border-[3px] border-white/10">
                {qrValue && <QRCode
                  value={qrValue} 
                  size={72}
                  level="M"
                />}
             </div>
             <div className="text-right">
                <p className="text-[7px] text-slate-500 uppercase font-black tracking-widest mb-1 text-right">Auth Status</p>
                <div className={`flex items-center justify-end gap-1 px-2.5 py-1 rounded-lg border ${isPermit ? 'bg-purple-500/10 border-purple-500/20' : 'bg-emerald-500/10 border-emerald-500/20'}`}>
                   <div className={`w-1 h-1 rounded-full animate-pulse ${isPermit ? 'bg-purple-400' : 'bg-emerald-400'}`}></div>
                   <span className={`text-[9px] font-black uppercase tracking-tighter ${isPermit ? 'text-purple-400' : 'text-emerald-400'}`}>Verified</span>
                </div>
             </div>
          </div>

        </div>
      </div>

      <div className="mt-8 flex flex-col gap-3 w-full max-w-[310px]">
        <button 
          onClick={handleDownload}
          disabled={downloading || refreshing}
          className={`w-full py-3.5 text-white font-black rounded-2xl shadow-xl transition-all flex items-center justify-center gap-2 active:scale-95 disabled:opacity-70 ${isPermit ? 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-200' : 'bg-[#2563eb] hover:bg-blue-700 shadow-blue-200'}`}
        >
          {downloading ? <Loader2 className="animate-spin" size={18}/> : <Download size={18} />}
          <span className="uppercase text-xs tracking-widest">Download Identity Pass</span>
        </button>
        
        <p className="text-[8px] text-slate-400 font-bold text-center uppercase tracking-widest mt-2 opacity-60">
          Enterprise Security Protocol • ID 2026
        </p>
      </div>

      {/* ✅ Popup โชว์รูปภาพให้ผู้ใช้กดค้างเพื่อบันทึก (แก้ปัญหาโหลดผ่าน LINE ไม่ได้) */}
      {previewImage && (
        <div className="fixed inset-0 z-[9999] bg-slate-950/95 backdrop-blur-md flex flex-col items-center justify-center p-6 animate-in zoom-in duration-300 touch-none">
           <div className="bg-blue-600 text-white text-[10px] font-black px-4 py-2 rounded-full uppercase tracking-widest mb-4 animate-bounce shadow-lg">
              👇 กดค้างที่รูปภาพเพื่อบันทึกลงเครื่อง 👇
           </div>
           
           <img 
             src={previewImage} 
             alt="Digital Card Ready to Save" 
             className="w-full max-w-[320px] rounded-[2.5rem] shadow-2xl border-4 border-white/10" 
           />
           
           <button 
             onClick={() => setPreviewImage(null)} 
             className="mt-8 bg-white/10 hover:bg-white/20 text-white px-8 py-4 rounded-2xl font-black text-xs uppercase tracking-widest border border-white/20 transition-all active:scale-95"
           >
              ปิดหน้าต่าง (Close)
           </button>
        </div>
      )}

    </div>
  );
};

export default DigitalCard;
