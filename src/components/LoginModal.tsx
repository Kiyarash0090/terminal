import React, { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Server, Lock, User as UserIcon, ArrowRight, ShieldCheck, Eye, EyeOff, Sparkles, KeyRound, Cloud } from 'lucide-react';
import { Language, User } from '../types';
import { translations } from '../locales/translations';

interface LoginModalProps {
  lang: Language;
  onLoginSuccess: (token: string, user: User) => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({ lang, onLoginSuccess }) => {
  const t = translations[lang];
  const isFa = lang === 'fa';

  const [isFirstRun, setIsFirstRun] = useState<boolean | null>(null);
  const [requiresSetupCode, setRequiresSetupCode] = useState<boolean>(false);
  const [setupCodeSource, setSetupCodeSource] = useState<'env' | 'generated' | 'none'>('none');
  const [checkingStatus, setCheckingStatus] = useState<boolean>(true);

  // Form states
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [setupCode, setSetupCode] = useState('');
  const [railwayApiToken, setRailwayApiToken] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showRailwayToken, setShowRailwayToken] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Fetch initial setup status on mount
  useEffect(() => {
    let isMounted = true;
    fetch('/api/auth/status')
      .then((res) => res.json())
      .then((data) => {
        if (!isMounted) return;
        if (data && typeof data.isFirstRun === 'boolean') {
          setIsFirstRun(data.isFirstRun);
          setRequiresSetupCode(Boolean(data.requiresSetupCode));
          setSetupCodeSource(data.setupCodeSource || 'none');
          if (data.username) {
            setUsername(data.username);
          }
        } else {
          setIsFirstRun(false);
        }
      })
      .catch(() => {
        if (isMounted) setIsFirstRun(false);
      })
      .finally(() => {
        if (isMounted) setCheckingStatus(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Handle Standard Login
  const handleStandardLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password
        })
      });

      const data = await res.json();
      if (res.ok && data.token && data.user) {
        onLoginSuccess(data.token, data.user);
      } else if (data.isFirstRun) {
        setIsFirstRun(true);
        setError(data.error || (isFa ? 'لطفاً ابتدا رمز عبور اولیه را تعیین کنید' : 'Please configure master password first'));
      } else {
        setError(data.error || t.loginError);
      }
    } catch {
      setError(isFa ? 'خطا در ارتباط با سرور. لطفا مجدداً تلاش نمایید.' : 'Server connection error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  // Handle Initial Mandatory Password Setup
  const handleInitialSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedUsername = username.trim() || 'admin';
    if (password.length < 8) {
      setError(isFa ? 'رمز عبور باید حداقل ۸ کاراکتر باشد' : 'Password must be at least 8 characters');
      return;
    }
    if (password !== confirmPassword) {
      setError(t.passMismatch);
      return;
    }
    if (requiresSetupCode && !setupCode.trim()) {
      setError(isFa ? 'وارد کردن کد راه‌اندازی (SETUP_CODE) الزامی است' : 'Setup code (SETUP_CODE) is required');
      return;
    }

    setLoading(true);
    try {
      const trimmedRailway = railwayApiToken.trim();
      const res = await fetch('/api/auth/initial-setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: trimmedUsername,
          password,
          setupCode: setupCode.trim(),
          railwayApiToken: trimmedRailway
        })
      });

      const data = await res.json();
      if (res.ok && data.token && data.user) {
        if (trimmedRailway) {
          try {
            sessionStorage.setItem('open_server_info_on_login', '1');
          } catch {}
        }
        onLoginSuccess(data.token, data.user);
      } else {
        setError(data.error || (isFa ? 'خطا در راه‌اندازی اولیه و ثبت رمز عبور' : 'Error establishing administrator credentials'));
      }
    } catch {
      setError(isFa ? 'خطا در برقراری ارتباط با سرور' : 'Connection error with the server');
    } finally {
      setLoading(false);
    }
  };

  // Loading state indicator while determining first-run status
  if (checkingStatus) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="ios-glass-sheet ios-specular rounded-[28px] p-8 flex flex-col items-center gap-3"
        >
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-500"></div>
          <span className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">
            {isFa ? 'در حال بررسی وضعیت امنیت پنل...' : 'Checking security setup status...'}
          </span>
        </motion.div>
      </div>
    );
  }

  // FIRST-TIME INITIAL SETUP SCREEN (No default admin/admin123 credentials needed!)
  if (isFirstRun) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4" dir={isFa ? 'rtl' : 'ltr'}>
        <motion.div
          initial={{ opacity: 0, y: 20, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 360, damping: 30 }}
          className="ios-glass-sheet ios-specular rounded-[30px] w-full max-w-md p-6 sm:p-8 space-y-6"
        >
          {/* Header */}
          <div className="text-center space-y-2.5">
            <motion.div
              initial={{ scale: 0.7, rotate: -10, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 400, damping: 22, delay: 0.08 }}
              className="h-14 w-14 rounded-2xl bg-gradient-to-tr from-emerald-600 via-teal-500 to-cyan-500 text-white flex items-center justify-center mx-auto shadow-xl shadow-emerald-500/25"
            >
              <ShieldCheck className="h-7 w-7" />
            </motion.div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 text-[11px] font-semibold mb-1.5">
                <Sparkles className="h-3.5 w-3.5" />
                <span>{isFa ? 'اولین راه‌اندازی سرور' : 'Initial Server Setup'}</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold text-neutral-900 dark:text-white">
                {t.initialSetupTitle}
              </h2>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed max-w-sm mx-auto">
              {t.initialSetupSub}
            </p>
          </div>

          {/* Error Message */}
          <AnimatePresence>
            {error && (
              <motion.div
                key="setup-error"
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.2 }}
                className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-medium text-center"
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Form */}
          <form onSubmit={handleInitialSetup} className="space-y-4">
            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1.5">
                {t.username}
              </label>
              <div className="relative">
                <UserIcon className="h-4 w-4 text-neutral-400 absolute left-3.5 top-3 rtl:left-auto rtl:right-3.5" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  required
                  className="w-full pl-10 pr-4 rtl:pl-4 rtl:pr-10 py-2.5 rounded-2xl ios-glass-input text-sm text-neutral-900 dark:text-white font-medium outline-none"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1.5">
                {isFa ? 'تعیین رمز عبور جدید مدیر' : 'Master Admin Password'}
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-neutral-400 absolute left-3.5 top-3 rtl:left-auto rtl:right-3.5" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={isFa ? 'حداقل ۸ کاراکتر...' : 'Minimum 8 characters...'}
                  required
                  minLength={8}
                  autoFocus
                  className="w-full pl-10 pr-10 rtl:pl-10 rtl:pr-10 py-2.5 rounded-2xl ios-glass-input text-sm text-neutral-900 dark:text-white font-medium outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-2.5 rtl:right-auto rtl:left-3 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer p-0.5"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1.5">
                {t.confirmPassword}
              </label>
              <div className="relative">
                <KeyRound className="h-4 w-4 text-neutral-400 absolute left-3.5 top-3 rtl:left-auto rtl:right-3.5" />
                <input
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={isFa ? 'تکرار مجدد رمز عبور...' : 'Re-enter password...'}
                  required
                  minLength={8}
                  className="w-full pl-10 pr-10 rtl:pl-10 rtl:pr-10 py-2.5 rounded-2xl ios-glass-input text-sm text-neutral-900 dark:text-white font-medium outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-2.5 rtl:right-auto rtl:left-3 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer p-0.5"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {requiresSetupCode && (
              <div>
                <label className="text-xs font-semibold text-amber-600 dark:text-amber-400 block mb-1.5">
                  {isFa ? 'کد راه‌اندازی سرور (SETUP_CODE)' : 'Server Setup Code (SETUP_CODE)'}
                </label>
                <div className="relative" dir="ltr">
                  <ShieldCheck className="h-4 w-4 text-amber-500 absolute left-3.5 top-3" />
                  <input
                    type="password"
                    value={setupCode}
                    onChange={(e) => setSetupCode(e.target.value)}
                    placeholder="SETUP_CODE"
                    required
                    className="w-full pl-10 pr-4 py-2.5 rounded-2xl ios-glass-input text-sm font-mono text-neutral-900 dark:text-white outline-none"
                  />
                </div>
                {setupCodeSource === 'generated' && (
                  <p className="text-[10.5px] text-amber-600/90 dark:text-amber-400/90 mt-1.5 leading-relaxed">
                    {isFa
                      ? 'متغیر SETUP_CODE تنظیم نشده است؛ کد یک‌بارمصرف چاپ‌شده در لاگ شروع سرور را وارد کنید.'
                      : 'SETUP_CODE is not set; enter the one-time boot code printed in the server startup logs.'}
                  </p>
                )}
              </div>
            )}

            {/* Optional Railway API Token Field (One-time Setup) */}
            <div className="pt-2 border-t border-neutral-200/70 dark:border-white/10">
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                  <Cloud className="h-3.5 w-3.5 text-purple-500" />
                  <span>{isFa ? 'توکن API Railway' : 'Railway API Token'}</span>
                </label>
                <span className="text-[10px] px-2 py-0.5 rounded-md bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20 font-medium">
                  {isFa ? 'تنظیم یک‌باره' : 'One-time setup'}
                </span>
              </div>
              <div className="relative" dir="ltr">
                <KeyRound className="h-4 w-4 text-neutral-400 absolute left-3.5 top-3" />
                <input
                  type={showRailwayToken ? 'text' : 'password'}
                  value={railwayApiToken}
                  onChange={(e) => setRailwayApiToken(e.target.value)}
                  placeholder={isFa ? 'Account Token (e.g. a1b2c3d4-...)' : 'Railway Account Token (Optional)'}
                  className="w-full pl-10 pr-10 py-2.5 rounded-2xl ios-glass-input text-xs font-mono text-neutral-900 dark:text-white outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowRailwayToken(!showRailwayToken)}
                  className="absolute right-3 top-2.5 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer p-0.5"
                >
                  {showRailwayToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="text-[10.5px] text-neutral-500 dark:text-neutral-400 mt-1.5 leading-relaxed">
                {isFa
                  ? 'این توکن فقط در همین راه‌اندازی اولیه ذخیره می‌شود و در لاگین‌های بعدی نیازی به وارد کردن آن نخواهید داشت.'
                  : 'This token is saved permanently now and will not be requested during subsequent logins.'}
              </p>
            </div>

            <motion.button
              type="submit"
              disabled={loading}
              whileHover={{ scale: 1.015 }}
              whileTap={{ scale: 0.97 }}
              className="w-full py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm shadow-xl shadow-emerald-600/25 transition cursor-pointer flex items-center justify-center gap-2 mt-2"
            >
              <span>{loading ? (isFa ? 'در حال راه‌اندازی و ورود...' : 'Setting up...') : t.initialSetupSubmit}</span>
              <ArrowRight className="h-4 w-4 rtl:rotate-180" />
            </motion.button>
          </form>
        </motion.div>
      </div>
    );
  }

  // STANDARD LOGIN SCREEN (For already configured servers)
  return (
    <div className="min-h-screen flex items-center justify-center p-4" dir={isFa ? 'rtl' : 'ltr'}>
      <motion.div
        initial={{ opacity: 0, y: 20, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 360, damping: 30 }}
        className="ios-glass-sheet ios-specular rounded-[30px] w-full max-w-md p-6 sm:p-8 space-y-6"
      >
        {/* App Logo & Header */}
        <div className="text-center space-y-2">
          <motion.div
            initial={{ scale: 0.7, rotate: -10, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 400, damping: 22, delay: 0.08 }}
            className="h-14 w-14 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center mx-auto shadow-xl shadow-blue-500/20"
          >
            <Server className="h-7 w-7" />
          </motion.div>
          <h2 className="text-2xl font-bold text-neutral-900 dark:text-white">{t.appTitle}</h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">{t.login}</p>
        </div>

        {/* Error Feedback */}
        <AnimatePresence>
          {error && (
            <motion.div
              key="login-error"
              initial={{ opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 0.2 }}
              className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs font-medium text-center"
            >
              {error}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Standard Login Form */}
        <form onSubmit={handleStandardLogin} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1.5">
              {t.username}
            </label>
            <div className="relative">
              <UserIcon className="h-4 w-4 text-neutral-400 absolute left-3.5 top-3 rtl:left-auto rtl:right-3.5" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoFocus
                className="w-full pl-10 pr-4 rtl:pl-4 rtl:pr-10 py-2.5 rounded-2xl ios-glass-input text-sm text-neutral-900 dark:text-white font-medium outline-none"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1.5">
              {t.password}
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-neutral-400 absolute left-3.5 top-3 rtl:left-auto rtl:right-3.5" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full pl-10 pr-10 rtl:pl-10 rtl:pr-10 py-2.5 rounded-2xl ios-glass-input text-sm text-neutral-900 dark:text-white font-medium outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-2.5 rtl:right-auto rtl:left-3 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer p-0.5"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <motion.button
            type="submit"
            disabled={loading}
            whileHover={{ scale: 1.015 }}
            whileTap={{ scale: 0.97 }}
            className="w-full py-3 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-sm shadow-xl shadow-blue-500/25 transition cursor-pointer flex items-center justify-center gap-2 mt-2"
          >
            <span>{loading ? (isFa ? 'در حال بررسی اطلاعات...' : 'Authenticating...') : t.loginSubmit}</span>
            <ArrowRight className="h-4 w-4 rtl:rotate-180" />
          </motion.button>
        </form>
      </motion.div>
    </div>
  );
};
