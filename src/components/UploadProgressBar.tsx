import React from 'react';
import { CheckCircle2, AlertCircle, RefreshCw, X, Ban } from 'lucide-react';
import { Language } from '../types';
import {
  UploadProgressState,
  formatBytes,
  formatSpeed,
  formatEta
} from '../utils/chunkedUploader';

interface UploadProgressBarProps {
  progress: UploadProgressState;
  lang: Language;
  accent?: 'emerald' | 'indigo' | 'blue';
  onCancel?: () => void;
  onDismiss?: () => void;
  variant?: 'dark' | 'auto';
}

const ACCENT_STYLES = {
  emerald: {
    bar: 'bg-emerald-500',
    text: 'text-emerald-400',
    border: 'border-emerald-500/30',
    bg: 'bg-emerald-500/10'
  },
  indigo: {
    bar: 'bg-indigo-500',
    text: 'text-indigo-400',
    border: 'border-indigo-500/30',
    bg: 'bg-indigo-500/10'
  },
  blue: {
    bar: 'bg-blue-500',
    text: 'text-blue-500 dark:text-blue-400',
    border: 'border-blue-500/30',
    bg: 'bg-blue-500/10'
  }
};

export const UploadProgressBar: React.FC<UploadProgressBarProps> = ({
  progress,
  lang,
  accent = 'emerald',
  onCancel,
  onDismiss,
  variant = 'dark'
}) => {
  const isFa = lang === 'fa';
  const style = ACCENT_STYLES[accent];
  const isActive =
    progress.phase === 'preparing' ||
    progress.phase === 'uploading' ||
    progress.phase === 'finalizing';
  const isDone = progress.phase === 'done';
  const isError = progress.phase === 'error';
  const isCancelled = progress.phase === 'cancelled';

  const containerSurface =
    variant === 'dark'
      ? 'bg-[#0d1117]/90 border-neutral-800 text-neutral-200'
      : 'bg-white/80 dark:bg-neutral-900/80 border-neutral-200 dark:border-neutral-800 text-neutral-800 dark:text-neutral-200';

  const trackBg =
    variant === 'dark'
      ? 'bg-neutral-800'
      : 'bg-neutral-200 dark:bg-neutral-800';

  const mutedText =
    variant === 'dark'
      ? 'text-neutral-400'
      : 'text-neutral-500 dark:text-neutral-400';

  const speedText = formatSpeed(progress.speedBytesPerSec);
  const etaText = formatEta(progress.etaSeconds, lang);

  const barColorClass = isError
    ? 'bg-rose-500'
    : isCancelled
    ? 'bg-amber-500'
    : isDone
    ? 'bg-emerald-500'
    : style.bar;

  const statusLabel = (() => {
    if (progress.message) return progress.message;
    if (isError) return progress.error || (isFa ? 'خطا در آپلود فایل‌ها' : 'Upload failed');
    if (isCancelled) return isFa ? 'آپلود لغو شد' : 'Upload cancelled';
    if (isDone) {
      return isFa
        ? `${progress.uploadedFiles} فایل با موفقیت آپلود شد`
        : `${progress.uploadedFiles} files uploaded successfully`;
    }
    if (progress.phase === 'preparing') {
      return isFa ? 'در حال آماده‌سازی فایل‌ها...' : 'Preparing files...';
    }
    if (progress.phase === 'finalizing') {
      return isFa ? 'در حال نهایی‌سازی و اعمال تغییرات...' : 'Finalizing...';
    }
    return isFa
      ? `در حال آپلود ${progress.uploadedFiles} از ${progress.totalFiles} فایل...`
      : `Uploading ${progress.uploadedFiles} of ${progress.totalFiles} files...`;
  })();

  const percent = Math.max(0, Math.min(100, progress.percent));

  return (
    <div
      className={`rounded-xl border p-3 space-y-2 transition-colors ${
        isError
          ? 'bg-rose-500/10 border-rose-500/30 text-rose-400'
          : isCancelled
          ? 'bg-amber-500/10 border-amber-500/30 text-amber-400'
          : isDone
          ? `${style.bg} ${style.border}`
          : containerSurface
      }`}
      dir={isFa ? 'rtl' : 'ltr'}
    >
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          {isActive && (
            <RefreshCw className={`h-3.5 w-3.5 shrink-0 animate-spin ${style.text}`} />
          )}
          {isDone && (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          )}
          {isError && (
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
          )}
          {isCancelled && (
            <Ban className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          )}
          <span className="font-semibold truncate">{statusLabel}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="font-mono font-bold tabular-nums text-[11px]">
            {percent}%
          </span>
          {isActive && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-2 py-0.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30 text-[10px] font-semibold transition cursor-pointer"
            >
              {isFa ? 'لغو' : 'Cancel'}
            </button>
          )}
          {!isActive && onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="p-0.5 rounded hover:bg-neutral-500/20 opacity-75 hover:opacity-100 transition cursor-pointer"
              title={isFa ? 'بستن' : 'Dismiss'}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Progress Track */}
      <div className={`w-full h-2 rounded-full overflow-hidden ${trackBg}`}>
        <div
          className={`h-full rounded-full transition-all duration-150 ease-out ${barColorClass} ${
            isActive ? 'relative overflow-hidden' : ''
          }`}
          style={{ width: `${percent}%` }}
        />
      </div>

      {/* Meta Row: Bytes, Speed, ETA, Active Filename */}
      <div className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] font-mono ${mutedText}`}>
        <div className="flex items-center gap-2 flex-wrap">
          {progress.totalBytes > 0 && (
            <span className="tabular-nums" dir="ltr">
              {formatBytes(progress.loadedBytes)} / {formatBytes(progress.totalBytes)}
            </span>
          )}
          {isActive && speedText && (
            <span className="tabular-nums" dir="ltr">
              • {speedText}
            </span>
          )}
          {isActive && etaText && (
            <span>
              • {isFa ? `حدود ${etaText} باقی‌مانده` : `~${etaText} left`}
            </span>
          )}
        </div>

        {isActive && progress.currentFileName && (
          <span className="truncate max-w-[220px] sm:max-w-[300px]" dir="ltr" title={progress.currentFileName}>
            {progress.currentFileName}
          </span>
        )}
      </div>
    </div>
  );
};
