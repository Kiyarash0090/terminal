import React, { useState, Suspense } from 'react';
import { motion } from 'motion/react';
import { Youtube, Instagram, DownloadCloud, Sparkles } from 'lucide-react';
import { Language } from '../types';
import { translations } from '../locales/translations';
import { lazyWithRetry } from '../utils/lazyWithRetry';

const YouTubeManager = lazyWithRetry(() => import('./YouTubeManager'), 'YouTubeManager');
const InstagramManager = lazyWithRetry(() => import('./InstagramManager'), 'InstagramManager');

interface DownloaderManagerProps {
  token: string | null;
  lang: Language;
  isActive?: boolean;
}

export type DownloaderSubTab = 'youtube' | 'instagram';

export const DownloaderManager: React.FC<DownloaderManagerProps> = ({ token, lang, isActive = true }) => {
  const isFa = lang === 'fa';
  const t = translations[lang];

  const [subTab, setSubTab] = useState<DownloaderSubTab>(() => {
    const saved = localStorage.getItem('serverdash_downloader_tab');
    return (saved === 'youtube' || saved === 'instagram') ? saved : 'youtube';
  });
  const [visitedSubTabs, setVisitedSubTabs] = useState<Set<DownloaderSubTab>>(() => {
    const saved = localStorage.getItem('serverdash_downloader_tab');
    const initial: DownloaderSubTab = (saved === 'youtube' || saved === 'instagram') ? saved : 'youtube';
    return new Set([initial]);
  });

  const handleSubTabChange = (tab: DownloaderSubTab) => {
    setSubTab(tab);
    setVisitedSubTabs((prev) => {
      if (prev.has(tab)) return prev;
      const next = new Set(prev);
      next.add(tab);
      return next;
    });
    localStorage.setItem('serverdash_downloader_tab', tab);
  };

  const [clearingCache, setClearingCache] = useState(false);
  const [cacheClearSuccess, setCacheClearSuccess] = useState(false);

  const handleClearDownloaderCache = async () => {
    if (clearingCache) return;
    try {
      setClearingCache(true);
      const res = await fetch('/api/downloader/clear-cache', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }
      });
      if (res.ok) {
        setCacheClearSuccess(true);
        setTimeout(() => setCacheClearSuccess(false), 3000);
      }
    } catch {
      // silent
    } finally {
      setClearingCache(false);
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Downloader Header & Segmented Tab Switcher */}
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
        className="ios-glass-card ios-specular rounded-[24px] p-3.5 sm:p-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4">
          {/* Title and description */}
          <div className="flex items-center gap-3 min-w-0">
            <motion.div
              whileHover={{ scale: 1.06, rotate: -3 }}
              transition={{ type: 'spring', stiffness: 400, damping: 22 }}
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-tr from-rose-500/20 via-pink-500/20 to-purple-500/20 dark:from-rose-500/25 dark:via-pink-500/25 dark:to-purple-500/25 border border-rose-500/30 flex items-center justify-center shrink-0 shadow-xs"
            >
              <DownloadCloud className="w-5 h-5 sm:w-6 sm:h-6 text-rose-500 dark:text-rose-400" />
            </motion.div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-base sm:text-lg font-bold text-neutral-900 dark:text-white whitespace-nowrap">
                  {(t as any).downloader || (isFa ? 'دانلودر مدیا و ویدیو' : 'Media Downloader')}
                </h1>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 whitespace-nowrap">
                  {subTab === 'youtube' ? 'YouTube' : 'Instagram'}
                </span>
                <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 whitespace-nowrap">
                  {isFa ? 'بهینه‌ساز مصرف منابع فعال' : 'Zero-Idle Active'}
                </span>
              </div>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                {isFa 
                  ? 'دانلود پرسرعت ویدیو، موزیک و پست‌ها از پلتفرم‌های یوتیوب و اینستاگرام (بدون کش اضافی در حالت بیکار)' 
                  : 'Fast media downloader for YouTube & Instagram (zero idle cache)'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 self-stretch lg:self-auto justify-between lg:justify-end shrink-0">
            {/* Quick Clear Cache & Temp Files Button */}
            <motion.button
              type="button"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.96 }}
              onClick={handleClearDownloaderCache}
              disabled={clearingCache}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0 ${
                cacheClearSuccess
                  ? 'bg-emerald-500/15 border border-emerald-500/35 text-emerald-600 dark:text-emerald-400'
                  : 'ios-glass-pill hover:brightness-110 text-neutral-700 dark:text-neutral-100'
              }`}
              title={isFa ? 'پاکسازی کامل کش و حافظه موقت دانلودر' : 'Clear Downloader Cache & Temp Files'}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span className="whitespace-nowrap">
                {cacheClearSuccess
                  ? (isFa ? 'کش پاک شد' : 'Cache Cleared')
                  : clearingCache
                  ? (isFa ? 'در حال پاکسازی...' : 'Clearing...')
                  : (isFa ? 'پاکسازی کش' : 'Clear Cache')}
              </span>
            </motion.button>

            {/* Segmented Control Buttons (Mobile Optimized) */}
            <div className="relative z-10 grid grid-cols-2 p-1 ios-glass-inset rounded-2xl shrink-0">
              <button
                type="button"
                onClick={() => handleSubTabChange('youtube')}
                className={`relative flex items-center justify-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  subTab === 'youtube'
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                {subTab === 'youtube' && (
                  <motion.span
                    layoutId="downloader-subtab-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34, mass: 0.75 }}
                    className="absolute inset-0 rounded-xl ios-glass-pill pointer-events-none"
                  />
                )}
                <Youtube className="relative z-10 w-4 h-4 shrink-0 text-rose-500" />
                <span className="relative z-10 whitespace-nowrap">{isFa ? 'یوتیوب' : 'YouTube'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleSubTabChange('instagram')}
                className={`relative flex items-center justify-center gap-1.5 px-3 sm:px-4 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  subTab === 'instagram'
                    ? 'text-pink-600 dark:text-pink-400'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-white'
                }`}
              >
                {subTab === 'instagram' && (
                  <motion.span
                    layoutId="downloader-subtab-pill"
                    transition={{ type: 'spring', stiffness: 460, damping: 34, mass: 0.75 }}
                    className="absolute inset-0 rounded-xl ios-glass-pill pointer-events-none"
                  />
                )}
                <Instagram className="relative z-10 w-4 h-4 shrink-0 text-pink-500" />
                <span className="relative z-10 whitespace-nowrap">{isFa ? 'اینستاگرام' : 'Instagram'}</span>
              </button>
            </div>
          </div>
        </div>
      </motion.div>

      {/* Downloader Sub-view Content - Lazy visited sub-tabs so inactive sub-tab stays out of initial bundle */}
      <div>
        {visitedSubTabs.has('youtube') && (
          <motion.div
            initial={false}
            animate={subTab === 'youtube' ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            className={subTab === 'youtube' ? '' : 'hidden'}
          >
            <Suspense fallback={<div className="flex items-center justify-center py-16"><div className="animate-spin rounded-full h-7 w-7 border-b-2 border-rose-500"></div></div>}>
              <YouTubeManager lang={lang} token={token} isActive={isActive && subTab === 'youtube'} />
            </Suspense>
          </motion.div>
        )}
        {visitedSubTabs.has('instagram') && (
          <motion.div
            initial={false}
            animate={subTab === 'instagram' ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
            className={subTab === 'instagram' ? '' : 'hidden'}
          >
            <Suspense fallback={<div className="flex items-center justify-center py-16"><div className="animate-spin rounded-full h-7 w-7 border-b-2 border-pink-500"></div></div>}>
              <InstagramManager lang={lang} token={token} isActive={isActive && subTab === 'instagram'} />
            </Suspense>
          </motion.div>
        )}
      </div>
    </div>
  );
};

export default DownloaderManager;
