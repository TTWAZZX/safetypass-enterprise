import React, { lazy, Suspense, useState, useEffect } from 'react';
import { User } from './types';
import { purgeLegacyBrowserAuthStorage, supabase } from './services/supabaseClient';
import { api } from './services/supabaseApi';
import {
  clearAuthenticatedAppSession,
  hasAuthenticatedAppSession,
  LEGACY_CURRENT_USER_STORAGE_KEY,
  markAuthenticatedAppSession,
  restoreAuthenticatedUser,
} from './services/authSessionRestore';
import { LanguageProvider, useTranslation } from './context/LanguageContext';
import LanguageSwitcher from './components/LanguageSwitcher';
import {
  Shield,
  LogOut,
  History,
  QrCode,
  Home,
  Menu,
  ChevronDown
} from 'lucide-react';
import ProtectedRoute from './components/ProtectedRoute';
import ErrorBoundary from './components/ErrorBoundary';
import { ToastProvider } from './components/ToastProvider';
import { PageSkeleton } from './components/Skeleton'; 
import MotionPreferenceToggle from './components/MotionPreferenceToggle';
import ConnectivityBanner from './components/ConnectivityBanner';
import { MotionPreferenceProvider, useMotionPreference } from './context/MotionPreferenceContext';

const Auth = lazy(() => import('./components/Auth'));
const UserPanel = lazy(() => import('./components/UserPanel'));
const AdminPanel = lazy(() => import('./components/AdminPanel'));
const ExamHistory = lazy(() => import('./components/ExamHistory'));
const VerifyPage = lazy(() => import('./components/VerifyPage'));
const ExternalRegistrationPage = lazy(() => import('./components/ExternalRegistrationPage'));

const AppContent: React.FC = () => {
  const { t, language } = useTranslation();
  const { reduceMotion } = useMotionPreference();
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentPath, setCurrentPath] = useState(window.location.pathname);
  
  const [activeTab, setActiveTab] = useState<'HOME' | 'LOGS'>('HOME');
  
  // ✅ State สำหรับควบคุมการ เปิด/ปิด เมนูล่าง
  const [isNavOpen, setIsNavOpen] = useState(true); 

  useEffect(() => {
    const handleLocationChange = () => {
      setCurrentPath(window.location.pathname);
    };
    window.addEventListener('popstate', handleLocationChange);
    handleLocationChange();

    const init = async () => {
      try {
        document.documentElement.classList.remove('dark');
        localStorage.removeItem('safety_pass_theme');
        localStorage.removeItem(LEGACY_CURRENT_USER_STORAGE_KEY);
        purgeLegacyBrowserAuthStorage();

        // A staged registration deliberately has a temporary Supabase session.
        // Restore the app only after a completed login, not during registration.
        if (!hasAuthenticatedAppSession(sessionStorage)) return;

        const restoredUser = await restoreAuthenticatedUser({
          storage: localStorage,
          getSession: async () => {
            const { data: { session } } = await supabase.auth.getSession();
            return session;
          },
          validateSession: async (accessToken) => {
            const statusResponse = await fetch('/api/auth-session-status', {
              headers: { Authorization: `Bearer ${accessToken}` },
            });
            if (!statusResponse.ok) return null;
            return statusResponse.json().catch(() => null);
          },
          loadProfile: () => api.getCurrentUser(),
          signOut: () => supabase.auth.signOut(),
        });
        setCurrentUser(restoredUser);
        if (!restoredUser) clearAuthenticatedAppSession(sessionStorage);
      } catch (err) {
        console.error('Init error:', err);
      } finally {
        setLoading(false);
      }
    };

    init();
    return () => window.removeEventListener('popstate', handleLocationChange);
  }, []);

  const handleLogin = (user: User) => {
    setCurrentUser(user);
    localStorage.removeItem(LEGACY_CURRENT_USER_STORAGE_KEY);
    markAuthenticatedAppSession(sessionStorage);
  };

  const handleLogout = () => {
    if(window.confirm(language === 'th' ? "คุณต้องการออกจากระบบใช่หรือไม่?" : "Are you sure you want to logout?")) {
      supabase.auth.signOut();
      setCurrentUser(null);
      localStorage.removeItem(LEGACY_CURRENT_USER_STORAGE_KEY);
      clearAuthenticatedAppSession(sessionStorage);
      setActiveTab('HOME');
    }
  };

  const scrollToQR = () => {
    if (activeTab !== 'HOME') {
      setActiveTab('HOME');
    }
    setTimeout(() => {
      window.scrollTo({ top: document.body.scrollHeight, behavior: reduceMotion ? 'auto' : 'smooth' });
    }, 100);
  };

  // ✅ แก้ให้รองรับ Query Parameter เช่น /verify?id=1234
  if (currentPath.startsWith('/verify')) {
    return <Suspense fallback={<PageSkeleton />}><VerifyPage /></Suspense>;
  }

  if (currentPath.startsWith('/external-registration')) {
    return <Suspense fallback={<PageSkeleton />}><ExternalRegistrationPage /></Suspense>;
  }

  if (loading) {
    return <PageSkeleton />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 font-sans relative">
      <a href="#main-content" className="sr-only z-[200] rounded-lg bg-white px-4 py-3 font-bold text-blue-700 shadow-lg focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        ข้ามไปยังเนื้อหาหลัก
      </a>
      
      {/* Header */}
      <header className="bg-slate-900 text-white shadow-lg relative z-50 border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 h-16 flex justify-between items-center gap-4">
          
          <div className="flex items-center gap-3">
            <div className={`bg-gradient-to-br from-blue-600 to-indigo-600 p-2 rounded-xl shadow-lg shadow-blue-500/20 ring-1 ring-white/10 ${currentUser?.role === 'ADMIN' ? 'max-[375px]:hidden' : currentUser ? 'max-[360px]:hidden' : ''}`}>
              <Shield size={20} className="text-white" />
            </div>
            <div className="flex flex-col">
              <h1 className="text-sm font-black tracking-tight uppercase leading-none text-white">
                {t('app.name')}
              </h1>
              <p className="text-[9px] text-slate-400 uppercase tracking-[0.2em] font-bold mt-0.5">
                {t('app.tagline')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 md:gap-4">
            <div className="bg-slate-800/50 rounded-lg p-1 border border-slate-700">
               <LanguageSwitcher />
            </div>
            <MotionPreferenceToggle />

            {currentUser && (
              <div className="flex items-center gap-3 pl-3 md:pl-5 border-l border-slate-700">
                <div className="text-right hidden md:block">
                  <p className="text-xs font-bold text-white leading-none mb-0.5">{currentUser.name}</p>
                  <div className="flex items-center justify-end gap-1">
                     <span className={`w-1.5 h-1.5 rounded-full ${currentUser.role === 'ADMIN' ? 'bg-amber-500' : 'bg-emerald-500'}`}></span>
                     <p className="text-[9px] text-slate-400 font-bold uppercase tracking-wide">
                       {currentUser.role}
                     </p>
                  </div>
                </div>

                <button 
                  onClick={handleLogout}
                  aria-label={language === 'th' ? 'ออกจากระบบ' : 'Logout'}
                  className="flex items-center gap-2 bg-red-500/10 hover:bg-red-500 text-red-400 hover:text-white px-3 py-2 rounded-xl text-[10px] font-black transition-all border border-red-500/20 active:scale-95 group"
                >
                  <LogOut size={14} className="group-hover:translate-x-0.5 transition-transform" />
                  <span className="hidden md:inline uppercase tracking-widest">Logout</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <ConnectivityBanner />

      {/* Main Content */}
      <main id="main-content" tabIndex={-1} className="flex-grow relative z-0 focus:outline-none">
        <Suspense fallback={<PageSkeleton />}>
          {!currentUser ? (
            <Auth onLogin={handleLogin} />
          ) : (
            <ProtectedRoute
              user={currentUser}
              requiredRole={currentUser.role === 'ADMIN' ? 'ADMIN' : 'USER'}
            >
              {currentUser.role === 'ADMIN' ? (
                <AdminPanel onUserNameSaved={(id, name) => {
                  setCurrentUser(current => current?.id === id ? { ...current, name } : current);
                }} />
              ) : (
                <div className="animate-in fade-in duration-500">
                  {activeTab === 'HOME' ? (
                    <UserPanel user={currentUser} onUserUpdate={handleLogin} />
                  ) : (
                    <div className="max-w-2xl mx-auto p-4">
                      <ExamHistory userId={currentUser.id} onBack={() => setActiveTab('HOME')} />
                    </div>
                  )}
                </div>
              )}
            </ProtectedRoute>
          )}
        </Suspense>
      </main>

      {/* --- 📱 SMART BOTTOM NAVIGATION (Toggleable) --- */}
      {currentUser && currentUser.role === 'USER' && (
        <>
          {/* 1. ปุ่มเปิดเมนู (แสดงเมื่อเมนูปิดอยู่) */}
          <div className={`md:hidden fixed bottom-6 right-6 z-[60] transition-all duration-500 ${isNavOpen ? 'translate-y-24 opacity-0 pointer-events-none' : 'translate-y-0 opacity-100'}`}>
             <button 
                type="button"
                onClick={() => setIsNavOpen(true)}
                tabIndex={isNavOpen ? -1 : 0}
                aria-label={language === 'th' ? 'เปิดเมนูนำทาง' : 'Open navigation'}
                aria-hidden={isNavOpen}
                className="flex min-h-14 min-w-14 items-center justify-center rounded-full border border-slate-700 bg-slate-900 p-4 text-white shadow-xl shadow-slate-900/40 transition-all active:scale-90 animate-bounce-slow"
             >
                <Menu size={24} />
             </button>
          </div>

          {/* 2. แถบเมนูเต็ม (แสดงเมื่อเมนูเปิดอยู่) */}
          <nav aria-label={language === 'th' ? 'เมนูนำทางผู้ใช้' : 'User navigation'} aria-hidden={!isNavOpen} className={`md:hidden fixed bottom-6 left-1/2 -translate-x-1/2 z-[60] w-[90%] max-w-sm transition-all duration-500 cubic-bezier(0.175, 0.885, 0.32, 1.275) ${isNavOpen ? 'translate-y-0 opacity-100' : 'translate-y-32 opacity-0 pointer-events-none'}`}>
            
            {/* ปุ่มปิดเมนูเล็กๆ ด้านบน */}
            <button 
              type="button"
              onClick={() => setIsNavOpen(false)}
              tabIndex={isNavOpen ? 0 : -1}
              aria-label={language === 'th' ? 'ปิดเมนูนำทาง' : 'Close navigation'}
              className="absolute -top-12 left-1/2 flex min-h-11 min-w-11 -translate-x-1/2 items-center justify-center rounded-full border border-slate-100 bg-white p-2 text-slate-500 shadow-sm transition-all hover:bg-slate-50 active:scale-90"
            >
               <ChevronDown size={20} />
            </button>

            <div className="bg-slate-900 border border-white/10 rounded-full p-2 flex items-center justify-around shadow-[0_20px_40px_rgba(0,0,0,0.4)] will-change-transform">
              
              <button 
                type="button"
                onClick={() => { setActiveTab('HOME'); window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); }}
                tabIndex={isNavOpen ? 0 : -1}
                aria-label={language === 'th' ? 'หน้าหลัก' : 'Home'}
                aria-current={activeTab === 'HOME' ? 'page' : undefined}
                className={`flex min-h-12 min-w-14 flex-col items-center gap-1 p-3 transition-all active:scale-90 ${activeTab === 'HOME' ? 'text-blue-400' : 'text-slate-400'}`}
              >
                <Home size={20} />
                <span className="text-[8px] font-black uppercase tracking-widest">Home</span>
              </button>
              
              {/* ปุ่ม QR ตรงกลาง */}
              <button 
                type="button"
                tabIndex={isNavOpen ? 0 : -1}
                aria-label={language === 'th' ? 'ไปยัง QR Code บัตรของฉัน' : 'Go to my ID QR code'}
                className="group relative -mt-10 flex min-h-16 min-w-16 items-center justify-center rounded-full border-4 border-slate-50 bg-blue-600 p-4 text-white shadow-xl shadow-blue-500/40 transition-all active:scale-95"
                onClick={scrollToQR}
              >
                <QrCode size={24} className="group-active:rotate-12 transition-transform" />
                <span className="absolute -bottom-6 left-1/2 -translate-x-1/2 text-[9px] font-black text-slate-500 opacity-0 group-active:opacity-100 transition-opacity whitespace-nowrap bg-white px-2 py-0.5 rounded-md shadow-sm">My ID</span>
              </button>

              <button 
                type="button"
                onClick={() => { setActiveTab('LOGS'); window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); }}
                tabIndex={isNavOpen ? 0 : -1}
                aria-label={language === 'th' ? 'ประวัติการใช้งาน' : 'Activity logs'}
                aria-current={activeTab === 'LOGS' ? 'page' : undefined}
                className={`flex min-h-12 min-w-14 flex-col items-center gap-1 p-3 transition-all active:scale-90 ${activeTab === 'LOGS' ? 'text-blue-400' : 'text-slate-400'}`}
              >
                <History size={20} />
                <span className="text-[8px] font-black uppercase tracking-widest">Logs</span>
              </button>
            </div>
          </nav>
        </>
      )}

      {/* Footer */}
      <footer className="bg-slate-50 border-t border-slate-200 py-8 mt-auto pb-32 md:pb-8">
        <div className="max-w-7xl mx-auto px-4 text-center">
          <div className="inline-flex items-center gap-2 mb-2 grayscale">
             <Shield size={14} className="text-blue-500"/>
             <span className="text-xs font-black text-slate-700 tracking-tight">SafetyPass Enterprise</span>
          </div>
          <p className="text-slate-600 text-[10px] font-bold uppercase tracking-[0.2em]">
            © 2026 Secure Access System • Internal Use Only
          </p>
        </div>
      </footer>
    </div>
  );
};

const App: React.FC = () => (
  <LanguageProvider>
    <MotionPreferenceProvider>
      <ToastProvider>
        <ErrorBoundary>
          <AppContent />
        </ErrorBoundary>
      </ToastProvider>
    </MotionPreferenceProvider>
  </LanguageProvider>
);

export default App;
