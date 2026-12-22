import React, { useState, useEffect, lazy, Suspense } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { AuthState, Language, ThemeMode, User } from './types';
import { Navbar } from './components/Navbar';
import { Sidebar, ActiveTab } from './components/Sidebar';
import { FooterResourceMonitor } from './components/FooterResourceMonitor';
import { IOSWallpaperBackdrop } from './components/IOSGlass';
import { useAppActiveState } from './hooks/useAppActiveState';

// Resilient lazy load with auto-retry on dynamic chunk update
function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T } | { [key: string]: any }>,
  namedExport?: string
) {
  return lazy(async () => {
    try {
      const module = await factory();
      if (namedExport && (module as any)[namedExport]) {
        return { default: (module as any)[namedExport] };
      }
      if ('default' in module && module.default) {
        return { default: module.default as T };
      }
      const firstExport = Object.values(module)[0] as T;
      return { default: firstExport };
    } catch (err) {
      console.warn('Dynamic import failed, retrying once...', err);
      await new Promise((resolve) => setTimeout(resolve, 800));
      try {
        const module = await factory();
        if (namedExport && (module as any)[namedExport]) {
          return { default: (module as any)[namedExport] };
        }
        if ('default' in module && module.default) {
          return { default: module.default as T };
        }
        const firstExport = Object.values(module)[0] as T;
        return { default: firstExport };
      } catch (retryErr) {
        console.error('Dynamic import failed after retry:', retryErr);
        throw retryErr;
      }
    }
  });
}

const TerminalView = lazyWithRetry(() => import('./components/TerminalView'), 'TerminalView');
const FileManager = lazyWithRetry(() => import('./components/FileManager'), 'FileManager');
const ProcessManager = lazyWithRetry(() => import('./components/ProcessManager'), 'ProcessManager');
const VpnManager = lazyWithRetry(() => import('./components/VpnManager'), 'VpnManager');
const DownloaderManager = lazyWithRetry(() => import('./components/DownloaderManager'), 'DownloaderManager');
const DocumentationModal = lazyWithRetry(() => import('./components/DocumentationModal'), 'DocumentationModal');
const SecurityModal = lazyWithRetry(() => import('./components/SecurityModal'), 'SecurityModal');
const LoginModal = lazyWithRetry(() => import('./components/LoginModal'), 'LoginModal');
const TelegramBotModal = lazyWithRetry(() => import('./components/TelegramBotModal'), 'TelegramBotModal');

export default function App() {
  const { isSleeping, isIdle, wakeUp } = useAppActiveState();
  const [lang, setLang] = useState<Language>(() => {
    const saved = localStorage.getItem('serverdash_lang');
    return (saved === 'fa' || saved === 'en') ? saved : 'fa';
  });
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('serverdash_theme');
    return (saved === 'light' || saved === 'dark') ? saved : 'dark';
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>('terminal');
  const [isSecurityOpen, setIsSecurityOpen] = useState(false);
  const [isDocOpen, setIsDocOpen] = useState(false);
  const [isTelegramBotOpen, setIsTelegramBotOpen] = useState(false);

  const [auth, setAuth] = useState<AuthState>(() => {
    const savedToken = localStorage.getItem('serverdash_token');
    if (savedToken) {
      return {
        isAuthenticated: true,
        user: { username: 'admin', role: 'Administrator', loginTime: new Date().toISOString() },
        token: savedToken
      };
    }
    return { isAuthenticated: false, user: null, token: null };
  });

  // Global Keyboard Shortcut Listener for Documentation (Shift + ? or F1)
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // F1 key or Shift + ?
      if (e.key === 'F1') {
        e.preventDefault();
        setIsDocOpen((prev) => !prev);
      } else if (e.shiftKey && (e.key === '?' || e.key === '/')) {
        const target = e.target as HTMLElement;
        const isInput = target && (
          target.tagName === 'INPUT' || 
          target.tagName === 'TEXTAREA' || 
          target.isContentEditable
        );
        // Open doc modal if user is not currently typing in a text field
        if (!isInput) {
          e.preventDefault();
          setIsDocOpen(true);
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  // Apply RTL/LTR dir attribute based on language
  useEffect(() => {
    document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
    localStorage.setItem('serverdash_lang', lang);
  }, [lang]);

  // Apply dark/light class and data-theme to root document
  useEffect(() => {
    localStorage.setItem('serverdash_theme', theme);
    document.documentElement.setAttribute('data-theme', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [theme]);

  // Verify stored token on load
  useEffect(() => {
    if (auth.token) {
      fetch('/api/auth/me', {
        headers: { 'x-auth-token': auth.token }
      })
        .then((res) => {
          if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
            return res.json();
          }
          throw new Error('Token expired or invalid response');
        })
        .then((data) => {
          if (data && data.user) {
            setAuth((prev) => ({ ...prev, isAuthenticated: true, user: data.user }));
          }
        })
        .catch(() => {
          localStorage.removeItem('serverdash_token');
          setAuth({ isAuthenticated: false, user: null, token: null });
        });
    } else {
      setAuth({ isAuthenticated: false, user: null, token: null });
    }
  }, []);

  const handleLoginSuccess = (token: string, user: User) => {
    localStorage.setItem('serverdash_token', token);
    setAuth({ isAuthenticated: true, user, token });
  };

  const handleLogout = () => {
    localStorage.removeItem('serverdash_token');
    setAuth({ isAuthenticated: false, user: null, token: null });
  };

  const handleCredentialsUpdated = (newToken: string) => {
    localStorage.setItem('serverdash_token', newToken);
    setAuth((prev) => ({ ...prev, token: newToken }));
  };

  const toggleLang = () => {
    setLang((prev) => (prev === 'fa' ? 'en' : 'fa'));
  };

  const toggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  // Full-page login when not authenticated
  if (!auth.isAuthenticated) {
    return (
      <MotionConfig reducedMotion="user">
        <div
          className="relative isolate min-h-screen text-neutral-900 dark:text-gray-100 font-sans transition-colors duration-300"
          dir={lang === 'fa' ? 'rtl' : 'ltr'}
        >
          <IOSWallpaperBackdrop />
          <Suspense fallback={<div className="flex items-center justify-center h-screen"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sky-500"></div></div>}>
            <LoginModal lang={lang} onLoginSuccess={handleLoginSuccess} />
          </Suspense>
        </div>
      </MotionConfig>
    );
  }

  const isDownloaderActive = activeTab === 'downloader' || activeTab === 'youtube' || activeTab === 'instagram';
  const paneTransition = { duration: 0.28, ease: [0.32, 0.72, 0, 1] as const };

  return (
    <MotionConfig reducedMotion="user">
      <div
        className="relative isolate min-h-screen flex flex-col text-neutral-900 dark:text-gray-100 font-sans transition-colors duration-300"
        dir={lang === 'fa' ? 'rtl' : 'ltr'}
      >
        <IOSWallpaperBackdrop />
        <Suspense fallback={<div className="flex items-center justify-center h-screen"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-sky-500"></div></div>}>
          {/* Top Navbar */}
          <Navbar
            user={auth.user}
            token={auth.token}
            lang={lang}
            theme={theme}
            onToggleLang={toggleLang}
            onToggleTheme={toggleTheme}
            onOpenSecurity={() => setIsSecurityOpen(true)}
            onOpenDocumentation={() => setIsDocOpen(true)}
            onOpenTelegramBot={() => setIsTelegramBotOpen(true)}
            onLogout={handleLogout}
          />

          {/* Eco / Standby Active Banner (When tab is idle or hidden) */}
          <AnimatePresence>
            {isSleeping && (
              <motion.div
                key="eco-banner"
                initial={{ opacity: 0, y: -12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="bg-emerald-500/10 dark:bg-emerald-950/40 border-b border-emerald-500/20 px-3 py-1.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between backdrop-blur-sm z-30"
              >
                <div className="flex items-center gap-2 overflow-hidden">
                  <span className="text-sm shrink-0">💤</span>
                  <span className="truncate">
                    {lang === 'fa'
                      ? 'حالت خواب سبک فعال است (تمام درخواست‌های پس‌زمینه متوقف شدند تا مصرف CPU به صفر برسد). اسکریپت‌های در حال اجرای شما بدون توقف در سرور ادامه دارند.'
                      : 'Light Standby active (all background polling paused to reach 0% idle CPU). Your running server scripts continue uninterrupted.'}
                  </span>
                </div>
                <motion.button
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.95 }}
                  onClick={wakeUp}
                  className="px-2.5 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-[11px] shrink-0 transition cursor-pointer shadow-xs"
                >
                  {lang === 'fa' ? 'بیدار کردن برنامه' : 'Wake Up'}
                </motion.button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Main Layout Area */}
          <div className="flex-1 flex flex-col md:flex-row min-h-[calc(100vh-5.5rem)] sm:min-h-[calc(100vh-6rem)] md:min-h-[calc(100vh-6.5rem)]">
            {/* Sidebar */}
            <Sidebar activeTab={activeTab} onTabChange={setActiveTab} lang={lang} />

            {/* Content Pane */}
            <main className="flex-1 p-3 sm:p-4 md:p-6 overflow-y-auto">
              <motion.div
                initial={false}
                animate={isDownloaderActive ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
                transition={paneTransition}
                className={isDownloaderActive ? '' : 'hidden'}
              >
                <DownloaderManager token={auth.token} lang={lang} isActive={isDownloaderActive} />
              </motion.div>
              <motion.div
                initial={false}
                animate={activeTab === 'terminal' ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
                transition={paneTransition}
                className={activeTab === 'terminal' ? '' : 'hidden'}
              >
                <TerminalView token={auth.token} lang={lang} />
              </motion.div>
              <motion.div
                initial={false}
                animate={activeTab === 'fileManager' ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
                transition={paneTransition}
                className={activeTab === 'fileManager' ? '' : 'hidden'}
              >
                <FileManager token={auth.token} lang={lang} />
              </motion.div>
              <motion.div
                initial={false}
                animate={activeTab === 'processManager' ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
                transition={paneTransition}
                className={activeTab === 'processManager' ? '' : 'hidden'}
              >
                <ProcessManager token={auth.token} lang={lang} isActive={activeTab === 'processManager'} />
              </motion.div>

              <motion.div
                initial={false}
                animate={activeTab === 'vpnManager' ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
                transition={paneTransition}
                className={activeTab === 'vpnManager' ? '' : 'hidden'}
              >
                <VpnManager token={auth.token} lang={lang} isActive={activeTab === 'vpnManager'} />
              </motion.div>
            </main>
          </div>

        {/* Minimal Footer Resource Monitor (پایش منابع سرور) */}
        <FooterResourceMonitor token={auth.token} lang={lang} />

        {/* Telegram Bot Modal Dialog */}
        <TelegramBotModal
          isOpen={isTelegramBotOpen}
          onClose={() => setIsTelegramBotOpen(false)}
          token={auth.token}
          lang={lang}
        />

        {/* Quick Documentation Modal Dialog */}
        <DocumentationModal
          isOpen={isDocOpen}
          onClose={() => setIsDocOpen(false)}
          lang={lang}
        />

        {/* Security Credentials Modal */}
        <SecurityModal
          isOpen={isSecurityOpen}
          onClose={() => setIsSecurityOpen(false)}
          token={auth.token}
          lang={lang}
          onCredentialsUpdated={handleCredentialsUpdated}
        />
        </Suspense>
      </div>
    </MotionConfig>
  );
}
