import React from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';

/**
 * Ambient low-frequency wallpaper backdrop that gives iOS frosted glass
 * rich color refraction in both dark and light modes.
 */
export function IOSWallpaperBackdrop() {
  return (
    <div aria-hidden="true" className="ios-wallpaper">
      <div className="ios-orb ios-orb-sky ios-orb-a" />
      <div className="ios-orb ios-orb-indigo ios-orb-b" />
      <div className="ios-orb ios-orb-amber ios-orb-c" />
      <div className="ios-orb ios-orb-emerald ios-orb-a" />
      <div className="ios-orb ios-orb-cyan ios-orb-b" />
    </div>
  );
}

/**
 * Portal wrapper so frosted sheets/modals are always rendered at document.body,
 * preventing ancestor backdrop-filter or transform stacking issues.
 */
export function IOSPortal({ children }: { children: React.ReactNode }) {
  if (typeof document === 'undefined') return null;
  return createPortal(children, document.body);
}

export const IOS_SPRING_SHEET = {
  type: 'spring' as const,
  stiffness: 390,
  damping: 34,
  mass: 0.85,
};

export const IOS_SPRING_PILL = {
  type: 'spring' as const,
  stiffness: 460,
  damping: 34,
  mass: 0.75,
};

export const IOS_SPRING_DETENT = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 32,
  mass: 0.8,
};

/**
 * Reusable iOS Liquid Glass Sheet / Dialog rendered via portal at document root.
 */
export function IOSSheet({
  open,
  onClose,
  title,
  dir,
  maxWidthClass = 'max-w-lg',
  doneLabel = 'Done',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  dir?: 'rtl' | 'ltr';
  maxWidthClass?: string;
  doneLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <IOSPortal>
      <AnimatePresence>
        {open && (
          <motion.div
            key="ios-sheet-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={onClose}
            className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-3 backdrop-blur-sm sm:items-center"
          >
            <motion.div
              key="ios-sheet-panel"
              initial={{ y: '100%', scale: 0.98 }}
              animate={{ y: 0, scale: 1 }}
              exit={{ y: '100%', scale: 0.98 }}
              transition={IOS_SPRING_SHEET}
              onClick={(e) => e.stopPropagation()}
              dir={dir}
              className={`ios-glass-sheet ios-specular w-full ${maxWidthClass} rounded-[28px] p-5`}
              style={{ color: 'var(--ios-label-primary)' }}
            >
              <div className="relative z-10">
                <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-neutral-500/30 dark:bg-white/30 sm:hidden" />
                <div className="mb-3 flex items-center justify-between border-b border-[var(--ios-separator)] pb-3">
                  <h2 className="text-base font-semibold tracking-tight">{title}</h2>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.92 }}
                    onClick={onClose}
                    className="ios-glass-pill cursor-pointer rounded-full px-3 py-1 text-xs font-medium"
                  >
                    {doneLabel}
                  </motion.button>
                </div>
                {children}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </IOSPortal>
  );
}
