import React from 'react';
import { motion } from 'motion/react';
import { Terminal as TerminalIcon, FolderOpen, Workflow, DownloadCloud } from 'lucide-react';
import { Language } from '../types';
import { translations } from '../locales/translations';
import { IOS_SPRING_PILL, IOS_SPRING_DETENT } from './IOSGlass';

export type ActiveTab = 'terminal' | 'fileManager' | 'processManager' | 'vpnManager' | 'downloader' | 'youtube' | 'instagram';

interface SidebarProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  lang: Language;
}

/**
 * Stylized V2Ray emblem (geometric winged "V" mark) matching lucide icon sizing.
 */
const V2RayIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M3.2 5.4L10.6 19.2C11.15 20.22 12.62 20.22 13.17 19.2L20.8 5.4C21.18 4.7 20.47 3.92 19.72 4.18L12.65 6.62C12.23 6.76 11.77 6.76 11.35 6.62L4.28 4.18C3.53 3.92 2.82 4.7 3.2 5.4Z"
      fill="currentColor"
      fillOpacity="0.22"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path
      d="M7.6 8.3L11.9 15.8L16.4 8.3"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path
      d="M15.4 6.2L19.4 4.8"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      opacity="0.7"
    />
  </svg>
);

export const Sidebar: React.FC<SidebarProps> = ({ activeTab, onTabChange, lang }) => {
  const t = translations[lang];

  const navItems = [
    { id: 'terminal' as ActiveTab, label: t.terminal, icon: TerminalIcon, color: 'text-[#6c8240]' },
    { id: 'fileManager' as ActiveTab, label: t.fileManager, icon: FolderOpen, color: 'text-[#9b8d47]' },
    { id: 'processManager' as ActiveTab, label: t.processManager, icon: Workflow, color: 'text-[#5b7546]' },
    { id: 'vpnManager' as ActiveTab, label: t.vpnManager, icon: V2RayIcon, color: 'text-[#7b8b48]' },
    { id: 'downloader' as ActiveTab, label: (t as any).downloader || (lang === 'fa' ? 'دانلودر' : 'Downloader'), icon: DownloadCloud, color: 'text-[#4f6f42]' },
  ];

  return (
    <aside className="sticky top-[3.75rem] sm:top-[4rem] z-30 md:z-20 mx-auto mt-2.5 w-fit max-w-[calc(100%-1.5rem)] rounded-full border p-1.5 ios-glass-sidebar shrink-0 flex flex-col gap-2 md:sticky md:top-16 md:mx-0 md:my-3 md:ms-3 md:w-64 md:max-w-none md:h-[calc(100vh-5.5rem)] md:overflow-y-auto md:rounded-[26px] md:p-3.5 md:gap-5">
      <nav className="flex items-center justify-center gap-1 md:flex-col md:items-stretch md:justify-start md:gap-1.5 overflow-x-auto md:overflow-visible scrollbar-none">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <motion.button
              key={item.id}
              onClick={() => onTabChange(item.id)}
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.94 }}
              transition={IOS_SPRING_DETENT}
              title={item.label}
              aria-label={item.label}
              className={`relative flex items-center justify-center md:justify-start gap-0 md:gap-3 h-10 w-10 md:h-auto md:w-auto md:px-4 md:py-3 rounded-full md:rounded-2xl text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isActive
                  ? 'text-[#485a26] dark:text-[#c7da8c]'
                  : 'text-neutral-600 dark:text-[#c6ccb8]/80 hover:bg-[#6b7f3e]/10 dark:hover:bg-[#9bb068]/10 hover:text-neutral-900 dark:hover:text-[#f2f4ea]'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="sidebar-active-pill"
                  transition={IOS_SPRING_PILL}
                  className="absolute inset-0 rounded-full md:rounded-2xl ios-glass-pill pointer-events-none"
                />
              )}
              <motion.span
                animate={{ scale: isActive ? 1.1 : 1 }}
                transition={IOS_SPRING_PILL}
                className="relative z-10 flex items-center justify-center"
              >
                <Icon className={`h-[18px] w-[18px] md:h-4 md:w-4 ${isActive ? 'text-[#556b2f] dark:text-[#c0d67e]' : item.color}`} />
              </motion.span>
              <span className="relative z-10 hidden md:inline">{item.label}</span>
            </motion.button>
          );
        })}
      </nav>
    </aside>
  );
};
