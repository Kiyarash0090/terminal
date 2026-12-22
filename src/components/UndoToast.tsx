import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { RotateCcw, X, Trash2, CheckCircle2, Loader2 } from 'lucide-react';
import { Language } from '../types';

export interface UndoToastProps {
  id: string;
  message: string;
  subMessage?: string;
  duration?: number; // duration in ms, default 10000
  onUndo: () => Promise<void> | void;
  onClose: () => void;
  lang?: Language;
}

export const UndoToast: React.FC<UndoToastProps> = ({
  id,
  message,
  subMessage,
  duration = 10000,
  onUndo,
  onClose,
  lang = 'fa'
}) => {
  const isFa = lang === 'fa';
  const [progress, setProgress] = useState(100);
  const [isUndoing, setIsUndoing] = useState(false);
  const [isDone, setIsDone] = useState(false);

  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const onUndoRef = useRef(onUndo);
  useEffect(() => {
    onUndoRef.current = onUndo;
  }, [onUndo]);

  useEffect(() => {
    const startTime = Date.now();
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const remaining = Math.max(0, 100 - (elapsed / duration) * 100);
      setProgress(remaining);
      if (remaining <= 0) {
        clearInterval(interval);
        onCloseRef.current();
      }
    }, 50);

    return () => clearInterval(interval);
  }, [id, duration]);

  const handleUndoClick = async () => {
    setIsUndoing(true);
    try {
      await onUndoRef.current();
      setIsDone(true);
      setTimeout(() => {
        onCloseRef.current();
      }, 1200);
    } catch (e) {
      setIsUndoing(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 24, scale: 0.95 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 16, scale: 0.95 }}
      transition={{ type: 'spring', stiffness: 420, damping: 30 }}
      className="fixed bottom-5 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-md z-[120]"
    >
      <div className="ios-glass-sheet ios-specular text-neutral-900 dark:text-white rounded-[22px] overflow-hidden">
        {/* Animated Progress Bar (GPU-composited scaleX) */}
        {!isDone && (
          <div className="h-1 bg-neutral-800 w-full overflow-hidden">
            <motion.div
              className="h-full w-full origin-left bg-gradient-to-r from-amber-500 via-rose-500 to-amber-400"
              initial={false}
              animate={{ scaleX: progress / 100 }}
              transition={{ duration: 0.08, ease: 'linear' }}
            />
          </div>
        )}

        <div className="p-3.5 sm:p-4 flex items-center justify-between gap-3">
          {/* Status Icon & Message */}
          <div className="flex items-center gap-3 min-w-0">
            <motion.div
              key={isDone ? 'done' : 'pending'}
              initial={{ scale: 0.75, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 450, damping: 24 }}
              className={`p-2 rounded-xl shrink-0 ${isDone ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'}`}
            >
              {isDone ? <CheckCircle2 className="h-5 w-5" /> : <Trash2 className="h-5 w-5" />}
            </motion.div>

            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                {isDone ? (isFa ? 'با موفقیت بازگردانی شد' : 'Restored successfully') : message}
              </p>
              {subMessage && !isDone && (
                <p className="text-[11px] text-neutral-400 font-mono truncate mt-0.5 dir-ltr text-right sm:text-left">
                  {subMessage}
                </p>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2 shrink-0">
            {!isDone && (
              <button
                type="button"
                onClick={handleUndoClick}
                disabled={isUndoing}
                className="px-3 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-amber-500 hover:bg-amber-400 active:scale-95 text-neutral-950 font-bold text-xs sm:text-sm flex items-center gap-1.5 transition cursor-pointer shadow-md shadow-amber-500/20 disabled:opacity-60 min-h-[38px]"
              >
                {isUndoing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                    <span>{isFa ? 'در حال بازگردانی...' : 'Restoring...'}</span>
                  </>
                ) : (
                  <>
                    <RotateCcw className="h-4 w-4 shrink-0" />
                    <span>{isFa ? 'بازگردانی (Undo)' : 'Undo'}</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              disabled={isUndoing}
              className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer disabled:opacity-50"
              title={isFa ? 'بستن' : 'Dismiss'}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
};
