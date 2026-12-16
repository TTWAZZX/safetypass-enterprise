import React, { useEffect, useState } from 'react';
import { supabase } from '../services/supabaseClient';
import { api } from '../services/supabaseApi';
import { useToastContext } from './ToastProvider';
import { 
  FileText, 
  Save, 
  Loader2, 
  ShieldAlert, 
  Upload, 
  ServerCog,
  AlertTriangle,
  Target,
  Link as LinkIcon,
  MessageCircleQuestion,
  BookOpen
} from 'lucide-react';
import AsyncState from './AsyncState';
import ExternalRegistrationEmailSettings from './ExternalRegistrationEmailSettings';
import RefreshButton from './RefreshButton';

const settingsFrom = (config: Record<string, string>) => ({
  inductionScore: Number(config.PASSING_SCORE_INDUCTION || 80),
  permitScore: Number(config.PASSING_SCORE_WORK_PERMIT || 80),
  supplierScore: Number(config.PASSING_SCORE_SUPPLIER_OUTSOURCE || 80),
  supplierValidityDays: Number(config.SUPPLIER_OUTSOURCE_VALIDITY_DAYS || 365),
  manualUrl: config.manual_url || '',
  supportUrl: config.support_url || '',
});

const SettingsManager: React.FC = () => {
  const { showToast } = useToastContext();
  
  // Upload States
  const [uploading, setUploading] = useState<string | null>(null);
  
  // Config States
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  
  const [draft, setDraft] = useState(() => settingsFrom({}));
  const [saved, setSaved] = useState<typeof draft | null>(null);
  const { inductionScore, permitScore, supplierScore, supplierValidityDays, manualUrl, supportUrl } = draft;
  const refreshHintId = React.useId();

  // Load Settings
  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async (source: 'open' | 'manual' | 'save' = 'open') => {
    setLoading(true);
    setLoadError('');
    try {
      const config = settingsFrom(await api.getSystemSettings());
      setDraft(config);
      setSaved(config);
      if (source === 'manual') showToast('รีเฟรชการตั้งค่าระบบแล้ว', 'success');
    } catch (err: any) {
      console.error(err);
      setLoadError(err?.message || 'ไม่สามารถโหลดการตั้งค่าระบบได้');
      if (source !== 'save') showToast('โหลดการตั้งค่าระบบไม่สำเร็จ', 'error');
    } finally {
      setLoading(false);
    }
  };

  // ✅ Save Logic: บันทึกทั้งคะแนนและลิงก์ พร้อมโหลดค่าซ้ำเพื่อยืนยัน
  const handleSaveConfig = async () => {
    setSaving(true);
    try {
      const fields = [
        ['inductionScore', 'PASSING_SCORE_INDUCTION'],
        ['permitScore', 'PASSING_SCORE_WORK_PERMIT'],
        ['supplierScore', 'PASSING_SCORE_SUPPLIER_OUTSOURCE'],
        ['supplierValidityDays', 'SUPPLIER_OUTSOURCE_VALIDITY_DAYS'],
        ['manualUrl', 'manual_url'],
        ['supportUrl', 'support_url'],
      ] as const;
      const writes = await Promise.allSettled(fields.map(([key, setting]) => api.updateSystemSetting(setting, draft[key])));
      const successful = fields.filter((_, index) => writes[index].status === 'fulfilled');
      if (successful.length !== fields.length) {
        // Each setting commits separately. Retain the unsaved inputs so a
        // failed field can be corrected without undoing successful writes.
        const patch = Object.fromEntries(successful.map(([key]) => [key, draft[key]]));
        setSaved(previous => previous && { ...previous, ...patch });
        showToast(`บันทึกได้ ${successful.length} จาก ${fields.length} รายการ เก็บค่าที่แก้ไขไว้ให้แล้ว กรุณาลองบันทึกอีกครั้ง`, 'error');
        return;
      }

      setSaved(draft);
      showToast('บันทึกการตั้งค่าระบบเรียบร้อยแล้ว (Settings saved successfully)', 'success');
      await loadConfig('save');
    } catch (err: any) {
      console.error(err);
      showToast('บันทึกไม่สำเร็จ (Save failed): ' + err.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  // Upload Logic (ของเดิม ไม่ถูกลบ)
  const handleUploadManual = async (event: React.ChangeEvent<HTMLInputElement>, type: 'induction' | 'work_permit' | 'supplier_outsource') => {
    try {
      setUploading(type);
      const file = event.target.files?.[0];
      if (!file) return;
      event.target.value = '';

      if (file.type !== 'application/pdf') {
        return showToast('กรุณาอัปโหลดไฟล์ PDF เท่านั้น (Please upload PDF file only)', 'error');
      }

      const { error } = await supabase.storage
        .from('manuals')
        .upload(`${type}.pdf`, file, { upsert: true });

      if (error) throw error;

      showToast(`อัปโหลดคู่มือ ${type} สำเร็จแล้ว (Upload successful)`, 'success');
    } catch (err: any) {
      showToast('อัปโหลดล้มเหลว (Upload failed): ' + err.message, 'error');
    } finally {
      setUploading(null);
    }
  };

  if (!saved && loading) return <AsyncState variant="loading" title="กำลังโหลดการตั้งค่าระบบ" />;
  if (!saved) return <AsyncState variant="error" title="โหลดการตั้งค่าไม่สำเร็จ" description={loadError} onRetry={loadConfig} />;
  const dirty = (Object.keys(draft) as (keyof typeof draft)[]).some(key => !Object.is(draft[key], saved[key]));

  return (
    <div className="space-y-6 animate-in fade-in duration-500 max-w-4xl mx-auto pb-10 px-4 md:px-0">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 border-b border-slate-200 pb-4 md:pb-6">
        <div className="p-3 bg-slate-900 text-white rounded-2xl shadow-lg shrink-0">
           <ServerCog size={24} />
        </div>
        <div className="min-w-0">
           <h2 className="text-xl md:text-2xl font-black text-slate-900 uppercase tracking-tight">System Configuration</h2>
           <p className="text-[10px] md:text-xs font-bold text-slate-600 uppercase tracking-widest mt-1">ตั้งค่าระบบและเกณฑ์การทดสอบ (Global Parameters)</p>
           {dirty && <p id={refreshHintId} role="status" className="mt-2 text-xs font-semibold text-amber-900">
             มีการแก้ไขที่ยังไม่ได้บันทึก กรุณาบันทึกหรือแก้กลับเป็นค่าเดิมก่อนรีเฟรช
           </p>}
        </div>
        <div className="shrink-0 sm:ml-auto">
          <RefreshButton label="รีเฟรชการตั้งค่าระบบ" onRefresh={() => loadConfig('manual')}
            busy={loading} disabled={saving || dirty} describedBy={dirty ? refreshHintId : undefined} />
        </div>
      </div>
      {loadError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
        โหลดข้อมูลล่าสุดไม่สำเร็จ ยังแสดงค่าที่มีอยู่ กรุณารีเฟรชอีกครั้ง
      </p>}

      {/* ⚙️ Threshold Settings */}
      <fieldset disabled={loading || saving} aria-label="เกณฑ์การทดสอบและลิงก์ช่วยเหลือ"
        className="min-w-0 bg-white rounded-[2rem] md:rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden relative">
         <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-blue-500 via-purple-500 to-emerald-500" />
         
         <div className="p-5 md:p-8 pb-4">
            <div className="flex flex-col sm:flex-row items-start gap-3 md:gap-4 mb-6 md:mb-8">
                <div className="p-3 bg-blue-50 text-blue-600 rounded-2xl border border-blue-100 shrink-0">
                    <ShieldAlert size={24} />
                </div>
                <div>
                    <h3 className="text-base md:text-lg font-black text-slate-800 uppercase">Threshold Settings <span className="text-xs md:text-sm font-bold text-slate-600 normal-case">| เกณฑ์การทดสอบ</span></h3>
                    <p className="text-[10px] md:text-xs text-slate-600 font-bold mt-1">กำหนดเกณฑ์คะแนนขั้นต่ำสำหรับการผ่านการทดสอบ (Passing Score)</p>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-8 mb-8">
                {/* Induction Score */}
                <div className="bg-slate-50 p-5 md:p-6 rounded-3xl border border-slate-200 hover:border-blue-300 transition-all group">
                    <div className="flex justify-between items-start md:items-center mb-4 gap-2">
                        <label className="text-[10px] md:text-xs font-black text-slate-500 uppercase tracking-widest flex flex-col">
                            Induction Pass Rate
                            <span className="text-[9px] text-slate-600 font-bold mt-0.5">เกณฑ์ผ่านปฐมนิเทศ</span>
                        </label>
                        <span className={`shrink-0 px-3 py-1 rounded-full text-[9px] md:text-[10px] font-black border ${inductionScore >= 80 ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 'bg-amber-100 text-amber-800 border-amber-200'}`}>
                            {inductionScore >= 80 ? 'STRICT' : 'STANDARD'}
                        </span>
                    </div>
                    <div className="flex items-center gap-3 md:gap-4">
                        <input 
                            type="range" 
                            min="0" max="100" step="5"
                            value={inductionScore}
                            aria-label="เกณฑ์ผ่าน Induction"
                            onChange={(e) => setDraft({ ...draft, inductionScore: Number(e.target.value) })}
                            className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-blue-600"
                        />
                        <div className="w-14 h-14 md:w-16 md:h-16 shrink-0 bg-white rounded-2xl border-2 border-blue-100 flex items-center justify-center text-lg md:text-xl font-black text-slate-800 shadow-sm group-hover:scale-110 transition-transform">
                            {inductionScore}%
                        </div>
                    </div>
                </div>

                {/* Work Permit Score */}
                <div className="bg-slate-50 p-5 md:p-6 rounded-3xl border border-slate-200 hover:border-purple-300 transition-all group">
                    <div className="flex justify-between items-start md:items-center mb-4 gap-2">
                        <label className="text-[10px] md:text-xs font-black text-slate-500 uppercase tracking-widest flex flex-col">
                            Work Permit Pass Rate
                            <span className="text-[9px] text-slate-600 font-bold mt-0.5">เกณฑ์ผ่านใบอนุญาตทำงาน</span>
                        </label>
                        <span className={`shrink-0 px-3 py-1 rounded-full text-[9px] md:text-[10px] font-black border ${permitScore >= 80 ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 'bg-amber-100 text-amber-800 border-amber-200'}`}>
                            {permitScore >= 80 ? 'STRICT' : 'STANDARD'}
                        </span>
                    </div>
                    <div className="flex items-center gap-3 md:gap-4">
                        <input 
                            type="range" 
                            min="0" max="100" step="5"
                            value={permitScore}
                            aria-label="เกณฑ์ผ่าน Work Permit"
                            onChange={(e) => setDraft({ ...draft, permitScore: Number(e.target.value) })}
                            className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-purple-600"
                        />
                        <div className="w-14 h-14 md:w-16 md:h-16 shrink-0 bg-white rounded-2xl border-2 border-purple-100 flex items-center justify-center text-lg md:text-xl font-black text-slate-800 shadow-sm group-hover:scale-110 transition-transform">
                            {permitScore}%
                        </div>
                    </div>
                </div>
                <div className="bg-slate-50 p-5 md:p-6 rounded-3xl border border-slate-200 hover:border-emerald-300 transition-all group">
                    <div className="flex justify-between items-start md:items-center mb-4 gap-2">
                        <label className="text-[10px] md:text-xs font-black text-slate-500 uppercase tracking-widest flex flex-col">Supplier & Outsource Pass Rate<span className="text-[9px] text-slate-600 font-bold mt-0.5">เกณฑ์ผ่าน Supplier & Outsource</span></label>
                        <span className="shrink-0 px-3 py-1 rounded-full text-[9px] font-black border bg-emerald-100 text-emerald-800 border-emerald-200">PROGRAM</span>
                    </div>
                    <div className="flex items-center gap-3 md:gap-4">
                        <input type="range" aria-label="เกณฑ์ผ่าน Supplier & Outsource" min="0" max="100" step="5" value={supplierScore} onChange={(e) => setDraft({ ...draft, supplierScore: Number(e.target.value) })} className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-emerald-600" />
                        <div className="w-14 h-14 md:w-16 md:h-16 shrink-0 bg-white rounded-2xl border-2 border-emerald-100 flex items-center justify-center text-lg md:text-xl font-black text-slate-800 shadow-sm">{supplierScore}%</div>
                    </div>
                    <label className="mt-4 block text-[9px] font-black uppercase tracking-widest text-slate-600">อายุบัตร (วัน)
                      <input type="number" min="1" max="3650" value={supplierValidityDays} onChange={(e) => setDraft({ ...draft, supplierValidityDays: Number(e.target.value) })} className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-bold text-slate-700" />
                    </label>
                </div>
            </div>
            
            {/* ✅ ส่วนตั้งค่าลิงก์ใหม่ (Help & Support Links) */}
            <div className="border-t border-slate-100 pt-6 md:pt-8 mb-4 md:mb-8">
                <div className="flex flex-col sm:flex-row items-start gap-3 md:gap-4 mb-6">
                    <div className="p-3 bg-indigo-50 text-indigo-600 rounded-2xl border border-indigo-100 shrink-0">
                        <LinkIcon size={24} />
                    </div>
                    <div>
                        <h3 className="text-base md:text-lg font-black text-slate-800 uppercase">Support Links <span className="text-xs md:text-sm font-bold text-slate-600 normal-case">| ลิงก์คู่มือและติดต่อ</span></h3>
                        <p className="text-[10px] md:text-xs text-slate-600 font-bold mt-1">ตั้งค่าลิงก์ที่แสดงในหน้าเข้าสู่ระบบ (Displayed on Login Page)</p>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 md:gap-6">
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1.5 ml-1">
                            <BookOpen size={12} className="text-blue-500" /> User Guide URL (ลิงก์คู่มือใช้งาน)
                        </label>
                        <input 
                            type="text" 
                            placeholder="เช่น https://yourdomain.com/manual.pdf"
                            value={manualUrl}
                            onChange={(e) => setDraft({ ...draft, manualUrl: e.target.value })}
                            className="w-full bg-slate-50 border border-slate-200 p-3 md:p-4 rounded-2xl font-bold text-xs md:text-sm shadow-inner outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-500/10 transition-all text-slate-700"
                        />
                        <p className="text-[9px] text-slate-600 font-bold ml-1">เว้นว่างไว้หากไม่ต้องการให้แสดงปุ่มคู่มือ</p>
                    </div>

                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-1.5 ml-1">
                            <MessageCircleQuestion size={12} className="text-emerald-500" /> Support URL (ลิงก์แจ้งปัญหา/Line)
                        </label>
                        <input 
                            type="text" 
                            placeholder="เช่น https://line.me/ti/p/@yourid"
                            value={supportUrl}
                            onChange={(e) => setDraft({ ...draft, supportUrl: e.target.value })}
                            className="w-full bg-slate-50 border border-slate-200 p-3 md:p-4 rounded-2xl font-bold text-xs md:text-sm shadow-inner outline-none focus:border-emerald-500 focus:ring-4 focus:ring-emerald-500/10 transition-all text-slate-700"
                        />
                        <p className="text-[9px] text-slate-600 font-bold ml-1">เว้นว่างไว้หากไม่ต้องการให้แสดงปุ่มติดต่อ</p>
                    </div>
                </div>
            </div>

         </div>
         
         <div className="bg-slate-50 p-4 md:p-6 border-t border-slate-100 flex justify-end">
             <button 
                onClick={handleSaveConfig} 
                disabled={saving}
                className="w-full md:w-auto flex items-center justify-center gap-2 px-6 md:px-8 py-4 bg-slate-900 text-white rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-black transition-all shadow-lg active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
             >
                {saving ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
                Save Changes / บันทึก
             </button>
         </div>
      </fieldset>

      {/* 📚 SECTION 2: MANUALS & ASSET MANAGEMENT */}
      <ExternalRegistrationEmailSettings />

      <div className="bg-white p-5 md:p-10 rounded-[2rem] md:rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 md:gap-4 mb-6 md:mb-10">
          <div className="p-3 md:p-4 bg-slate-100 text-slate-600 rounded-[1rem] md:rounded-3xl shrink-0">
            <FileText size={28} strokeWidth={2.5} />
          </div>
          <div>
            <h3 className="text-lg md:text-2xl font-black text-slate-900 leading-none uppercase tracking-tight mb-1 md:mb-0">Resource Center <span className="text-xs md:text-sm font-bold text-slate-600 normal-case mt-1 sm:mt-0 block sm:inline">| จัดการไฟล์ระบบ</span></h3>
            <p className="text-slate-600 text-[9px] md:text-[10px] font-black uppercase tracking-[0.2em] mt-1.5">Manage Study Materials (PDF Assets)</p>
          </div>
        </div>
        
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-8">
          <ManualUploadCard 
            title="Induction Manual (ปฐมนิเทศ)"
            type="induction"
            isUploading={uploading === 'induction'}
            onUpload={(e: any) => handleUploadManual(e, 'induction')}
          />
          <ManualUploadCard
            title="Supplier & Outsource Manual"
            type="supplier_outsource"
            isUploading={uploading === 'supplier_outsource'}
            onUpload={(e: any) => handleUploadManual(e, 'supplier_outsource')}
          />
          <ManualUploadCard 
            title="Work Permit Manual (ใบอนุญาต)"
            type="work_permit"
            isUploading={uploading === 'work_permit'}
            onUpload={(e: any) => handleUploadManual(e, 'work_permit')}
          />
        </div>

        <div className="mt-6 md:mt-10 p-4 md:p-5 bg-amber-50/50 rounded-2xl md:rounded-3xl border border-amber-100 flex flex-col sm:flex-row items-start gap-3 md:gap-4">
            <div className="p-2 bg-white rounded-xl shadow-sm text-amber-800 shrink-0">
                <AlertTriangle size={20} />
            </div>
            <div className="space-y-1">
                <p className="text-[10px] md:text-xs font-black text-amber-800 uppercase tracking-tight">Deployment Notice</p>
                <p className="text-[10px] md:text-[11px] text-amber-900 font-bold leading-relaxed">
                    Uploading a new document will permanently overwrite the existing file.<br className="hidden sm:block"/>
                    การอัปโหลดไฟล์เอกสารใหม่จะทับไฟล์เดิมที่อยู่บนระบบทันที
                </p>
            </div>
        </div>
      </div>
    </div>
  );
};

const ManualUploadCard = ({ title, type, isUploading, onUpload }: any) => (
  <div className="p-6 md:p-10 border-2 border-dashed border-slate-100 bg-slate-50/30 rounded-[1.5rem] md:rounded-[2.5rem] flex flex-col items-center text-center group hover:border-blue-400 hover:bg-white transition-all duration-500 cursor-default shadow-sm hover:shadow-xl hover:shadow-blue-500/5">
    <div className="w-16 h-16 md:w-20 md:h-20 bg-white text-slate-300 rounded-[1.5rem] md:rounded-[2rem] mb-4 md:mb-6 flex items-center justify-center shadow-sm border border-slate-50 group-hover:bg-blue-600 group-hover:text-white group-hover:scale-110 transition-all duration-500">
      <FileText size={32} strokeWidth={1.5} className="md:w-9 md:h-9" />
    </div>
    <h4 className="font-black text-slate-800 text-sm md:text-lg uppercase tracking-tight mb-1">{title}</h4>
    <p className="text-[8px] md:text-[9px] font-black text-slate-600 tracking-[0.2em] uppercase mb-6 md:mb-8">Asset Format: Adobe PDF</p>
    
    <label className="cursor-pointer relative w-full">
      <input 
        type="file" 
        accept=".pdf" 
        className="hidden" 
        onChange={onUpload} 
        disabled={isUploading} 
      />
      <div className={`min-h-11 w-full py-3 md:py-4 rounded-xl md:rounded-2xl font-black text-[9px] md:text-[10px] uppercase tracking-widest md:tracking-[0.2em] flex items-center justify-center gap-2 transition-all shadow-sm ${isUploading ? 'bg-slate-100 text-slate-400' : 'bg-white border border-slate-200 text-slate-900 hover:bg-slate-900 hover:text-white hover:border-slate-900'}`}>
        {isUploading ? <Loader2 size={14} className="animate-spin md:w-4 md:h-4" /> : <Upload size={14} className="md:w-4 md:h-4" />}
        {isUploading ? 'Deploying...' : 'Replace Artifact'}
      </div>
    </label>
  </div>
);

export default SettingsManager;
