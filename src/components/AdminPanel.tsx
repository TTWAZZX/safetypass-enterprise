import React, { lazy, Suspense, useState, useEffect } from 'react';
import { api } from '../services/supabaseApi';

import AsyncState from './AsyncState';
import AdminPinRequests from './AdminPinRequests';

const AdminDashboard = lazy(() => import('./AdminDashboard'));
const QuestionManager = lazy(() => import('./QuestionManager'));
const VendorManager = lazy(() => import('./VendorManager'));
const SettingsManager = lazy(() => import('./SettingsManager'));
const SupplierOutsourceManager = lazy(() => import('./SupplierOutsourceManager'));
const ExternalRegistrationAdmin = lazy(() => import('./ExternalRegistrationAdmin'));
const AdminAuditHistory = lazy(() => import('./AdminAuditHistory'));

import {
  LayoutGrid,
  ClipboardList,
  Building2,
  History,
  Settings,
  ShieldCheck,
} from 'lucide-react';

const RegistrationInvitationForm = () => {
  const [nationalId, setNationalId] = useState('');
  const [invitation, setInvitation] = useState('');
  const [error, setError] = useState('');
  const [issuing, setIssuing] = useState(false);

  const issueInvitation = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIssuing(true);
    setInvitation('');
    setError('');
    try {
      setInvitation(await api.issueRegistrationInvitation(nationalId));
      setNationalId('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'ออกรหัสเชิญไม่สำเร็จ');
    } finally {
      setIssuing(false);
    }
  };

  return (
    <details className="mb-4 rounded-xl border border-slate-200 bg-white p-4 text-sm">
      <summary className="cursor-pointer font-bold text-slate-900">ออกรหัสเชิญเปิดบัญชี</summary>
      <form onSubmit={issueInvitation} className="mt-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 font-medium text-slate-700">
          เลขบัตรประชาชนของผู้สมัคร
          <input required pattern="[0-9]{13}" inputMode="numeric" maxLength={13} autoComplete="off"
            value={nationalId} onChange={(event) => setNationalId(event.target.value.replace(/\D/g, ''))}
            className="rounded-lg border border-slate-300 px-3 py-2" />
        </label>
        <button disabled={issuing} className="rounded-lg bg-slate-900 px-4 py-2 text-white disabled:opacity-60">
          {issuing ? 'กำลังออกรหัส' : 'ออกรหัสเชิญ'}
        </button>
      </form>
      {error && <p role="alert" className="mt-2 text-red-700">{error}</p>}
      {invitation && <label className="mt-3 flex flex-col gap-1 text-slate-700">
        รหัสเชิญใช้ได้ 24 ชั่วโมง ส่งให้ผู้สมัครผ่านช่องทางที่ยืนยันแล้ว
        <input readOnly value={invitation} className="max-w-sm rounded-lg border border-slate-300 px-3 py-2 font-mono" />
      </label>}
    </details>
  );
};

const AdminPanel: React.FC<{ onUserNameSaved: (id: string, name: string) => void }> = ({ onUserNameSaved }) => {
  const [pendingVendors, setPendingVendors] = useState(0);
  const badgeRequest = React.useRef(0);
  const [loading, setLoading] = useState(true);
  const [activePage, setActivePage] = useState<'DASHBOARD' | 'QUESTIONS' | 'VENDORS' | 'SUPPLIER_OUTSOURCE' | 'EXTERNAL_REGISTRATION' | 'AUDIT' | 'SETTINGS'>('DASHBOARD');
  
  // ✅ สร้าง State เพื่อเก็บคำค้นหาที่อาจส่งมาจาก LINE
  const [searchQuery, setSearchQuery] = useState<string | null>(null);

  const refreshVendorBadge = async () => {
    const request = ++badgeRequest.current;
    try {
      const count = await api.getPendingVendorCount();
      if (request === badgeRequest.current) setPendingVendors(count);
    } catch (err) {
      console.error('Pending vendor count unavailable:', err);
    }
  };

  useEffect(() => {
    // ✅ เช็ค URL Parameter ทันทีที่โหลดหน้า
    const params = new URLSearchParams(window.location.search);
    const searchParam = params.get('search');
    
    if (searchParam && !params.has('pinRequest')) {
      setSearchQuery(searchParam);
      // ✅ บังคับเปิดหน้า VENDORS (หรือหน้าที่คุณเอาไว้จัดการแบน/ผู้ใช้) ทันที
      setActivePage('VENDORS');
      
      // (Optional) ล้าง URL ให้สะอาดหลังจากดึงค่ามาแล้วเพื่อไม่ให้เกะกะ
      window.history.replaceState({}, '', '/admin');
    }

    void refreshVendorBadge().finally(() => setLoading(false));
  }, []); // Run only once on mount

  useEffect(() => {
    // Each admin section starts at the top and uses the document as the only vertical scroller.
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, [activePage]);

  if (loading) {
    return <AsyncState variant="loading" title="กำลังเปิดศูนย์ควบคุม" description="ระบบกำลังโหลดสิทธิ์และข้อมูลภาพรวมสำหรับแอดมิน" />;
  }

  return (
    <div className="admin-shell flex flex-col md:flex-row min-h-screen md:min-h-[calc(100vh-64px)] bg-slate-50 text-left relative">
      
      {/* 🧭 SIDE NAVIGATION (สำหรับ Desktop) */}
      <aside className="w-64 bg-white border-r border-slate-200 hidden md:flex flex-col sticky top-0 h-[calc(100vh-64px)] z-10 shrink-0">
        <div className="p-6 border-b border-slate-50">
          <p className="text-[10px] font-black text-blue-600 uppercase tracking-[0.2em] mb-1">Control Center</p>
          <h3 className="text-lg font-black text-slate-900 tracking-tight">Admin Portal</h3>
        </div>
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          <SidebarButton icon={<LayoutGrid size={18} />} label="Overview" active={activePage === 'DASHBOARD'} onClick={() => setActivePage('DASHBOARD')} />
          <SidebarButton icon={<ClipboardList size={18} />} label="Questions" active={activePage === 'QUESTIONS'} onClick={() => setActivePage('QUESTIONS')} />
          <SidebarButton icon={<Building2 size={18} />} label="Vendors & Users" badge={pendingVendors} active={activePage === 'VENDORS'} onClick={() => setActivePage('VENDORS')} />
          <SidebarButton icon={<ShieldCheck size={18} />} label="Supplier & Outsource" active={activePage === 'SUPPLIER_OUTSOURCE'} onClick={() => setActivePage('SUPPLIER_OUTSOURCE')} />
          <SidebarButton icon={<ClipboardList size={18} />} label="External Requests" active={activePage === 'EXTERNAL_REGISTRATION'} onClick={() => setActivePage('EXTERNAL_REGISTRATION')} />
          <SidebarButton icon={<History size={18} />} label="ประวัติระบบ (Audit Log)" active={activePage === 'AUDIT'} onClick={() => setActivePage('AUDIT')} />
          <SidebarButton icon={<Settings size={18} />} label="Settings" active={activePage === 'SETTINGS'} onClick={() => setActivePage('SETTINGS')} />
        </nav>
      </aside>

      {/* 📱 BOTTOM NAVIGATION (สำหรับ Mobile) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 px-1 py-2 pb-safe z-[100] flex justify-around items-center shadow-[0_-10px_25px_rgba(0,0,0,0.05)]">
        <MobileTab icon={<LayoutGrid size={20} />} label="Home" active={activePage === 'DASHBOARD'} onClick={() => setActivePage('DASHBOARD')} />
        <MobileTab icon={<ClipboardList size={20} />} label="Exam" active={activePage === 'QUESTIONS'} onClick={() => setActivePage('QUESTIONS')} />
        <MobileTab icon={<Building2 size={20} />} label="Users" badge={pendingVendors} active={activePage === 'VENDORS'} onClick={() => setActivePage('VENDORS')} />
        <MobileTab icon={<ShieldCheck size={20} />} label="S&O" active={activePage === 'SUPPLIER_OUTSOURCE'} onClick={() => setActivePage('SUPPLIER_OUTSOURCE')} />
        <MobileTab icon={<ClipboardList size={20} />} label="External" active={activePage === 'EXTERNAL_REGISTRATION'} onClick={() => setActivePage('EXTERNAL_REGISTRATION')} />
        <MobileTab icon={<History size={20} />} label="ประวัติระบบ" active={activePage === 'AUDIT'} onClick={() => setActivePage('AUDIT')} />
        <MobileTab icon={<Settings size={20} />} label="Config" active={activePage === 'SETTINGS'} onClick={() => setActivePage('SETTINGS')} />
      </nav>

      {/* 🖥️ MAIN CONTENT AREA */}
      <main className="min-w-0 flex-1 p-4 md:p-6 lg:p-8 w-full max-w-full overflow-x-hidden pb-24 md:pb-8 min-h-screen md:min-h-0">
        
        {activePage === 'DASHBOARD' && <AdminPinRequests />}
        {activePage !== 'DASHBOARD' && activePage !== 'AUDIT' && (
            <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4 mb-6 md:mb-8">
                <div className="space-y-1">
                    <h1 className="text-2xl md:text-3xl font-black text-slate-900 tracking-tight uppercase leading-none">
                        {activePage === 'QUESTIONS' ? 'Assessment Manager' : 
                         activePage === 'VENDORS' ? 'User & Vendor Compliance' :
                         activePage === 'SUPPLIER_OUTSOURCE' ? 'Supplier & Outsource Program' :
                         activePage === 'EXTERNAL_REGISTRATION' ? 'External Registration Requests' : 'System Configuration'}
                    </h1>
                    <p className="text-[10px] md:text-xs text-slate-600 font-bold tracking-widest uppercase mt-1">Management Access • Secure Node</p>
                </div>
            </div>
        )}

        {/* ✅ ส่ง searchQuery ต่อไปยัง Component ย่อย */}
        <Suspense fallback={<AsyncState variant="loading" title="กำลังเปิดส่วนจัดการ" description="กำลังโหลดเฉพาะเครื่องมือที่เลือก" />}>
          <div className="animate-in fade-in duration-500 w-full h-full">
              {activePage === 'DASHBOARD' && <AdminDashboard onRefreshBadge={refreshVendorBadge} onNavigateToUsers={() => setActivePage('VENDORS')} onNavigateToSupplier={() => setActivePage('SUPPLIER_OUTSOURCE')} />}
              {activePage === 'QUESTIONS' && <QuestionManager />}
              {activePage === 'VENDORS' && <>
                <RegistrationInvitationForm />
                <VendorManager initialSearch={searchQuery} onRefreshBadge={refreshVendorBadge} onUserNameSaved={onUserNameSaved}
                  historyPanel={<AdminAuditHistory initialCategory="DIRECTORY" />} />
              </>}
              {activePage === 'SUPPLIER_OUTSOURCE' && <SupplierOutsourceManager />}
              {activePage === 'EXTERNAL_REGISTRATION' && <ExternalRegistrationAdmin onRefreshBadge={refreshVendorBadge} />}
              {activePage === 'AUDIT' && <AdminAuditHistory />}
              {activePage === 'SETTINGS' && <SettingsManager />}
          </div>
        </Suspense>
      </main>
    </div>
  );
};

/* --- SHARED COMPONENTS --- */
const SidebarButton = ({ icon, label, active, onClick, badge }: any) => (
  <button onClick={onClick} aria-current={active ? 'page' : undefined} className={`min-h-11 w-full flex items-center justify-between px-4 py-3 rounded-2xl font-black text-[10px] uppercase tracking-widest transition-all duration-300 active:scale-95 group ${active ? 'bg-slate-900 text-white shadow-xl shadow-slate-900/10 translate-x-1' : 'text-slate-500 hover:bg-slate-50'}`}>
    <div className="flex items-center gap-3">{icon} {label}</div>
    {badge > 0 && <span className="bg-red-500 text-white text-[8px] font-black px-1.5 py-0.5 rounded-lg animate-pulse">{badge}</span>}
  </button>
);

const MobileTab = ({ icon, label, active, onClick, badge }: any) => (
  <button onClick={onClick} aria-current={active ? 'page' : undefined} className={`flex min-h-11 min-w-0 flex-col items-center justify-center gap-1 relative flex-1 py-2 transition-all ${active ? 'text-blue-700' : 'text-slate-600'}`}>
    <div className={`transition-transform duration-300 ${active ? 'scale-110 -translate-y-1' : ''}`}>{icon}</div>
    <span className="text-[8px] font-black uppercase tracking-tighter">{label}</span>
    {active && <div className="absolute bottom-0 w-1 h-1 bg-blue-600 rounded-full" />}
    {badge > 0 && <span className="absolute top-0 right-1/4 bg-red-500 text-white text-[7px] w-3.5 h-3.5 flex items-center justify-center rounded-full border-2 border-white font-black">{badge}</span>}
  </button>
);

export default AdminPanel;
