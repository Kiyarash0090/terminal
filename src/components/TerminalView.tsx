import React, { useState, useRef, useEffect } from 'react';
import {
  Terminal as TerminalIcon,
  Trash2,
  Copy,
  Check,
  CornerDownLeft,
  Sparkles,
  LogOut,
  Radio,
  ArrowDown,
  Plus,
  X,
  Edit2,
  CheckCheck,
  Layers,
  SquareTerminal,
  ZoomIn,
  ZoomOut,
  Type,
  Maximize2,
  Minimize2
} from 'lucide-react';
import { Language, TerminalTab, TerminalHistoryItem } from '../types';
import { translations } from '../locales/translations';

interface TerminalViewProps {
  token: string | null;
  lang: Language;
}

export const FONT_SIZES = [
  { size: 'xs', label: '10px', classPre: 'text-[10px]', classCmd: 'text-[10px]' },
  { size: 'sm', label: '11px', classPre: 'text-[11px]', classCmd: 'text-[11px]' },
  { size: 'base', label: '12px', classPre: 'text-xs', classCmd: 'text-xs' },
  { size: 'md', label: '13px', classPre: 'text-[13px]', classCmd: 'text-[13px]' },
  { size: 'lg', label: '14px', classPre: 'text-sm', classCmd: 'text-sm' },
  { size: 'xl', label: '16px', classPre: 'text-base', classCmd: 'text-base' },
  { size: '2xl', label: '18px', classPre: 'text-lg', classCmd: 'text-lg' }
];

const createDefaultTab = (id: string, index: number, defaultCwd: string = '~'): TerminalTab => ({
  id,
  title: `Terminal ${index}`,
  cwd: defaultCwd,
  history: [
    {
      id: `init_${id}`,
      command: 'uname -a && uptime',
      output: 'Linux serverdash 6.6.0-x86_64 #1 SMP PREEMPT_DYNAMIC GNU/Linux\nSystem uptime: 12:34:56 up 5 days, 2 user, load average: 0.12, 0.15, 0.10',
      cwd: defaultCwd,
      timestamp: new Date().toLocaleTimeString(),
      isRunning: false
    }
  ],
  command: '',
  isExecuting: false,
  currentProcessId: null,
  executedCommandsList: ['uname -a && uptime'],
  commandHistoryIndex: -1,
  autoScroll: true
});

export const TerminalView: React.FC<TerminalViewProps> = ({ token, lang }) => {
  const t = translations[lang];
  const isFa = lang === 'fa';

  // Global default server CWD
  const [serverDefaultCwd, setServerDefaultCwd] = useState('~');

  // Multi-tab state
  const [tabs, setTabs] = useState<TerminalTab[]>([
    createDefaultTab('tab_1', 1, '~')
  ]);
  const [activeTabId, setActiveTabId] = useState<string>('tab_1');
  const [nextTabCounter, setNextTabCounter] = useState(2);

  // Tab renaming state
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [editingTabTitle, setEditingTabTitle] = useState('');

  // Per-tab abort controllers & batched output buffers for parallel execution
  const abortControllersRef = useRef<{ [tabId: string]: AbortController }>({});
  const draftCommandRefs = useRef<{ [tabId: string]: string }>({});
  const pendingOutputRef = useRef<Record<string, { tabId: string; itemId: string; chunks: string[]; timer: ReturnType<typeof setTimeout> | null }>>({});

  const MAX_DOM_OUTPUT_CHARS = 180_000;
  const TRUNCATION_BANNER = '[... older terminal output truncated for UI performance ...]\n';

  const appendBoundedOutput = (current: string, addition: string): { text: string; truncated: boolean } => {
    const combined = current + addition;
    if (combined.length <= MAX_DOM_OUTPUT_CHARS) {
      return { text: combined, truncated: false };
    }
    const tail = combined.slice(-(MAX_DOM_OUTPUT_CHARS - TRUNCATION_BANNER.length));
    const firstNewline = tail.indexOf('\n');
    const cleanTail = firstNewline > 0 && firstNewline < 512 ? tail.slice(firstNewline + 1) : tail;
    return { text: TRUNCATION_BANNER + cleanTail, truncated: true };
  };

  useEffect(() => {
    return () => {
      Object.keys(pendingOutputRef.current).forEach((key) => {
        const entry = pendingOutputRef.current[key];
        if (entry?.timer) clearTimeout(entry.timer);
      });
      pendingOutputRef.current = {};
    };
  }, []);

  const [copied, setCopied] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Terminal font size zoom state
  const [fontSizeIdx, setFontSizeIdx] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('terminal_font_size_idx');
      if (saved !== null) {
        const parsed = parseInt(saved, 10);
        if (!isNaN(parsed) && parsed >= 0 && parsed < FONT_SIZES.length) {
          return parsed;
        }
      }
    } catch (e) {}
    return 3; // Default 13px
  });

  const handleZoomIn = () => {
    setFontSizeIdx(prev => {
      const next = Math.min(prev + 1, FONT_SIZES.length - 1);
      try { localStorage.setItem('terminal_font_size_idx', next.toString()); } catch (e) {}
      return next;
    });
  };

  const handleZoomOut = () => {
    setFontSizeIdx(prev => {
      const next = Math.max(prev - 1, 0);
      try { localStorage.setItem('terminal_font_size_idx', next.toString()); } catch (e) {}
      return next;
    });
  };

  const handleResetZoom = () => {
    setFontSizeIdx(3);
    try { localStorage.setItem('terminal_font_size_idx', '3'); } catch (e) {}
  };

  const toggleFullscreen = () => {
    setIsFullscreen(prev => !prev);
  };

  // Mobile touch & selection interaction tracking
  const isTouchingRef = useRef<boolean>(false);
  const isSelectingRef = useRef<boolean>(false);
  const touchEndTimeoutRef = useRef<any>(null);
  const scrollDebounceTimerRef = useRef<any>(null);

  // Track native text selection on mobile and desktop
  useEffect(() => {
    const onSelectionChange = () => {
      const sel = window.getSelection()?.toString();
      isSelectingRef.current = !!(sel && sel.trim().length > 0);
    };
    document.addEventListener('selectionchange', onSelectionChange);
    return () => document.removeEventListener('selectionchange', onSelectionChange);
  }, []);

  // Fetch initial terminal CWD on mount
  useEffect(() => {
    fetch('/api/terminal/cwd', {
      headers: { 'x-auth-token': token || '' }
    })
      .then(res => res.json())
      .then(data => {
        if (data && data.cwd) {
          setServerDefaultCwd(data.cwd);
          setTabs(prev => prev.map(tab => {
            if (tab.id === 'tab_1' && tab.cwd === '~') {
              return {
                ...tab,
                cwd: data.cwd,
                history: tab.history.map(h => h.id === 'init_tab_1' ? { ...h, cwd: data.cwd } : h)
              };
            }
            return tab;
          }));
        }
      })
      .catch(() => {});
  }, [token]);

  const activeTab = tabs.find(t => t.id === activeTabId) || tabs[0];

  const terminalScrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const ctrlAPressedRef = useRef<boolean>(false);
  const ctrlATimeoutRef = useRef<any>(null);

  // Auto-resize terminal textarea height when multi-line command changes
  useEffect(() => {
    if (inputRef.current) {
      if (!activeTab?.command) {
        inputRef.current.style.height = '28px';
        return;
      }
      inputRef.current.style.height = 'auto';
      const nextHeight = Math.min(Math.max(inputRef.current.scrollHeight, 28), 160);
      inputRef.current.style.height = `${nextHeight}px`;
    }
  }, [activeTab?.command, activeTabId, fontSizeIdx]);

  // Contained scroll-to-bottom without whole-window jumping
  const scrollToBottom = (instant = false) => {
    if (!terminalScrollRef.current) return;
    const el = terminalScrollRef.current;
    if (instant) {
      el.scrollTop = el.scrollHeight;
    } else {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: 'smooth'
      });
    }
  };

  // Auto-scroll when active tab's history updates
  useEffect(() => {
    // If user is currently touching, dragging, or selecting text on mobile/desktop, do not interrupt
    if (isTouchingRef.current || isSelectingRef.current) return;
    const sel = window.getSelection()?.toString();
    if (sel && sel.trim().length > 0) return;

    if (activeTab?.autoScroll) {
      scrollToBottom(false);
    }
  }, [activeTab?.history, activeTab?.autoScroll, activeTabId]);

  // Focus rename input on editing
  useEffect(() => {
    if (editingTabId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [editingTabId]);

  // Helper to update specific tab
  const updateTab = (tabId: string, updater: (prevTab: TerminalTab) => TerminalTab) => {
    setTabs(prev => prev.map(tab => tab.id === tabId ? updater(tab) : tab));
  };

  const handleTerminalScroll = (e: React.UIEvent<HTMLDivElement>) => {
    // Never trigger component re-render while user is actively touching or selecting text
    if (isTouchingRef.current || isSelectingRef.current) return;

    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    const isAtBottom = scrollHeight - scrollTop - clientHeight <= 30;

    if (scrollDebounceTimerRef.current) clearTimeout(scrollDebounceTimerRef.current);
    scrollDebounceTimerRef.current = setTimeout(() => {
      if (isTouchingRef.current || isSelectingRef.current) return;
      if (activeTab && activeTab.autoScroll !== isAtBottom) {
        updateTab(activeTab.id, prev => ({ ...prev, autoScroll: isAtBottom }));
      }
    }, 150);
  };

  // Add new tab
  const handleAddNewTab = () => {
    if (tabs.length >= 10) {
      alert(isFa ? 'حداکثر ۱۰ تب می‌توانید به صورت همزمان باز داشته باشید.' : 'Maximum 10 simultaneous terminal tabs allowed.');
      return;
    }
    const newId = `tab_${Date.now()}`;
    const initialCwd = activeTab ? activeTab.cwd : serverDefaultCwd;
    const newTab = createDefaultTab(newId, nextTabCounter, initialCwd);
    setNextTabCounter(prev => prev + 1);
    setTabs(prev => [...prev, newTab]);
    setActiveTabId(newId);
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  // Close tab
  const handleCloseTab = (e: React.MouseEvent, tabIdToClose: string) => {
    e.stopPropagation();
    const tabToClose = tabs.find(t => t.id === tabIdToClose);
    if (!tabToClose) return;

    if (tabToClose.isExecuting) {
      const confirmClose = window.confirm(
        t.confirmCloseRunningTab || 'دستوری در این تب در حال اجراست. آیا از بستن تب مطمئنید؟ (دستور در پس‌زمینه ادامه خواهد یافت)'
      );
      if (!confirmClose) return;
      // Abort frontend stream only (process runs in background)
      if (abortControllersRef.current[tabIdToClose]) {
        abortControllersRef.current[tabIdToClose].abort();
        delete abortControllersRef.current[tabIdToClose];
      }
    }

    if (tabs.length === 1) {
      // Reset only remaining tab
      const freshTab = createDefaultTab('tab_1', 1, serverDefaultCwd);
      setTabs([freshTab]);
      setActiveTabId('tab_1');
      return;
    }

    const filteredTabs = tabs.filter(t => t.id !== tabIdToClose);
    setTabs(filteredTabs);

    if (activeTabId === tabIdToClose) {
      const closingIndex = tabs.findIndex(t => t.id === tabIdToClose);
      const nextActive = filteredTabs[Math.min(closingIndex, filteredTabs.length - 1)];
      if (nextActive) {
        setActiveTabId(nextActive.id);
      }
    }
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  // Start editing tab title
  const handleStartRename = (e: React.MouseEvent, tabId: string, currentTitle: string) => {
    e.stopPropagation();
    setEditingTabId(tabId);
    setEditingTabTitle(currentTitle);
  };

  const handleSaveRename = (tabId: string) => {
    if (editingTabTitle.trim()) {
      updateTab(tabId, prev => ({ ...prev, title: editingTabTitle.trim() }));
    }
    setEditingTabId(null);
  };

  // Global key listener for shortcuts
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // Tab switching with Alt + Number (Alt + 1, Alt + 2...)
      if (e.altKey && !e.ctrlKey && !e.shiftKey) {
        const num = parseInt(e.key, 10);
        if (!isNaN(num) && num >= 1 && num <= tabs.length) {
          e.preventDefault();
          setActiveTabId(tabs[num - 1].id);
          return;
        }
        if (e.key === 't' || e.key === 'T') {
          e.preventDefault();
          handleAddNewTab();
          return;
        }
        if (e.key === 'w' || e.key === 'W') {
          e.preventDefault();
          if (activeTab) {
            handleCloseTab({ stopPropagation: () => {} } as any, activeTab.id);
          }
          return;
        }
      }

      // Track Ctrl+A sequence for Detach (Ctrl+A then D)
      if (e.ctrlKey && (e.key === 'a' || e.key === 'A')) {
        ctrlAPressedRef.current = true;
        if (ctrlATimeoutRef.current) clearTimeout(ctrlATimeoutRef.current);
        ctrlATimeoutRef.current = setTimeout(() => {
          ctrlAPressedRef.current = false;
        }, 1500);
      }

      if (e.key === 'd' || e.key === 'D') {
        if (ctrlAPressedRef.current || (e.ctrlKey && (e.key === 'd' || e.key === 'D'))) {
          e.preventDefault();
          ctrlAPressedRef.current = false;
          if (activeTab?.isExecuting) {
            handleDetach(activeTab.id);
          }
        }
      }

      // Ctrl + C shortcut: If text is highlighted, allow default copy; otherwise Interrupt active running process
      if (e.ctrlKey && (e.key === 'c' || e.key === 'C')) {
        const sel = window.getSelection()?.toString();
        if (sel && sel.trim().length > 0) {
          // Allow native browser copy without interrupting
          return;
        }

        if (activeTab?.isExecuting) {
          e.preventDefault();
          handleInterrupt(activeTab.id);
        }
      }

      if (e.key === 'Escape' && isFullscreen) {
        e.preventDefault();
        setIsFullscreen(false);
        return;
      }

      if (e.key === 'F11' || (e.altKey && e.key === 'Enter')) {
        e.preventDefault();
        toggleFullscreen();
        return;
      }

      // Font size zoom shortcuts: Ctrl + '+' / '=' (Zoom in), Ctrl + '-' (Zoom out), Ctrl + '0' (Reset)
      if (e.ctrlKey && (e.key === '+' || e.key === '=')) {
        e.preventDefault();
        handleZoomIn();
        return;
      }
      if (e.ctrlKey && (e.key === '-' || e.key === '_')) {
        e.preventDefault();
        handleZoomOut();
        return;
      }
      if (e.ctrlKey && e.key === '0') {
        e.preventDefault();
        handleResetZoom();
        return;
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [tabs, activeTabId, activeTab]);

  // Execute command on target tab
  const executeCommand = async (cmdToRun?: string, targetTabId: string = activeTabId) => {
    const tab = tabs.find(t => t.id === targetTabId);
    if (!tab) return;

    const finalCmd = cmdToRun !== undefined ? cmdToRun : tab.command;
    if (!finalCmd.trim() || tab.isExecuting) return;

    const trimmed = finalCmd.trim();

    // Update command history for this tab
    updateTab(targetTabId, prev => ({
      ...prev,
      command: '',
      commandHistoryIndex: -1,
      isExecuting: true,
      executedCommandsList: prev.executedCommandsList.length > 0 && prev.executedCommandsList[prev.executedCommandsList.length - 1] === trimmed
        ? prev.executedCommandsList
        : [...prev.executedCommandsList, trimmed]
    }));

    draftCommandRefs.current[targetTabId] = '';

    const itemId = 'item_' + Date.now();
    updateTab(targetTabId, prev => ({
      ...prev,
      history: [
        ...prev.history,
        {
          id: itemId,
          command: trimmed,
          output: '',
          cwd: prev.cwd,
          timestamp: new Date().toLocaleTimeString(),
          isRunning: true
        }
      ]
    }));

    const bufferKey = `${targetTabId}:${itemId}`;
    const flushPendingOutput = () => {
      const pending = pendingOutputRef.current[bufferKey];
      if (!pending) return;
      if (pending.timer) {
        clearTimeout(pending.timer);
        pending.timer = null;
      }
      if (pending.chunks.length === 0) return;
      const batchedText = pending.chunks.join('');
      pending.chunks = [];
      setTabs(prev => prev.map(tItem => {
        if (tItem.id !== targetTabId) return tItem;
        return {
          ...tItem,
          history: tItem.history.map(item => {
            if (item.id !== itemId) return item;
            const next = appendBoundedOutput(item.output, batchedText);
            return {
              ...item,
              output: next.text,
              isTruncated: Boolean(item.isTruncated || next.truncated)
            };
          })
        };
      }));
    };

    const queueOutputChunk = (text: string) => {
      let entry = pendingOutputRef.current[bufferKey];
      if (!entry) {
        entry = { tabId: targetTabId, itemId, chunks: [], timer: null };
        pendingOutputRef.current[bufferKey] = entry;
      }
      entry.chunks.push(text);
      if (!entry.timer) {
        entry.timer = setTimeout(() => {
          flushPendingOutput();
        }, 65);
      }
    };

    const controller = new AbortController();
    abortControllersRef.current[targetTabId] = controller;

    try {
      const res = await fetch('/api/terminal/exec-stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-auth-token': token || ''
        },
        body: JSON.stringify({ command: trimmed, cwd: tab.cwd }),
        signal: controller.signal
      });

      if (!res.ok || !res.body) {
        throw new Error(`Execution request failed: ${res.statusText}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          const trimmedLine = line.trim();
          if (trimmedLine.startsWith('data: ')) {
            try {
              const data = JSON.parse(trimmedLine.slice(6));
              if (data.type === 'init') {
                updateTab(targetTabId, prev => ({
                  ...prev,
                  cwd: data.cwd || prev.cwd,
                  currentProcessId: data.processId || prev.currentProcessId,
                  history: data.processId
                    ? prev.history.map(item =>
                        item.id === itemId ? { ...item, processId: data.processId } : item
                      )
                    : prev.history
                }));
              } else if (data.type === 'output') {
                queueOutputChunk(data.text);
              } else if (data.type === 'exit') {
                flushPendingOutput();
                updateTab(targetTabId, prev => ({
                  ...prev,
                  cwd: data.cwd || prev.cwd,
                  history: prev.history.map(item =>
                    item.id === itemId
                      ? { ...item, isRunning: false, exitCode: data.exitCode }
                      : item
                  )
                }));
              }
            } catch (err) {
              console.error('Failed to parse SSE payload:', err);
            }
          }
        }
      }
      flushPendingOutput();
    } catch (e: any) {
      flushPendingOutput();
      if (e.name === 'AbortError') {
        // User detached manually
      } else {
        updateTab(targetTabId, prev => ({
          ...prev,
          history: prev.history.map(item => {
            if (item.id !== itemId) return item;
            const next = appendBoundedOutput(item.output, `\n[Error: ${e.message}]`);
            return {
              ...item,
              output: next.text,
              isTruncated: Boolean(item.isTruncated || next.truncated),
              isRunning: false
            };
          })
        }));
      }
    } finally {
      flushPendingOutput();
      delete pendingOutputRef.current[bufferKey];
      updateTab(targetTabId, prev => ({
        ...prev,
        isExecuting: false,
        currentProcessId: null
      }));
      delete abortControllersRef.current[targetTabId];
      if (activeTabId === targetTabId) {
        setTimeout(() => inputRef.current?.focus(), 100);
      }
    }
  };

  // Detach log viewer (Ctrl+A+D)
  const handleDetach = (tabId: string = activeTabId) => {
    if (abortControllersRef.current[tabId]) {
      abortControllersRef.current[tabId].abort();
      delete abortControllersRef.current[tabId];
    }
    updateTab(tabId, prev => ({
      ...prev,
      isExecuting: false,
      currentProcessId: null,
      history: prev.history.map(item =>
        item.isRunning
          ? {
              ...item,
              isRunning: false,
              output: item.output + '\n\n[🔒 برنامه در پس‌زمینه در حال اجراست | جهت مشاهده لاگ زنده به بخش "پردازش‌ها و اسکریپت‌ها" بروید (Ctrl+A+D)]'
            }
          : item
      )
    }));
    setTimeout(() => inputRef.current?.focus(), 100);
  };

  // Send interactive STDIN input to a running process
  const sendInputToRunningProcess = async (inputStr: string, targetTabId: string = activeTabId) => {
    const tab = tabs.find(t => t.id === targetTabId);
    if (!tab) return;

    const trimmedInput = inputStr;

    // Clear input field and update history with user input line
    updateTab(targetTabId, prev => ({
      ...prev,
      command: '',
      history: prev.history.map(item =>
        item.isRunning
          ? { ...item, output: item.output + `${trimmedInput}\n` }
          : item
      )
    }));

    try {
      await fetch('/api/terminal/input', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-auth-token': token || ''
        },
        body: JSON.stringify({
          processId: tab.currentProcessId,
          input: trimmedInput
        })
      });
    } catch (err) {
      console.error('Failed to send terminal input:', err);
    } finally {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  };

  // Interrupt process (Ctrl+C)
  const handleInterrupt = async (tabId: string = activeTabId) => {
    const tab = tabs.find(t => t.id === tabId);
    if (!tab) return;

    try {
      if (abortControllersRef.current[tabId]) {
        abortControllersRef.current[tabId].abort();
        delete abortControllersRef.current[tabId];
      }
      await fetch('/api/terminal/interrupt', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-auth-token': token || ''
        },
        body: JSON.stringify({ processId: tab.currentProcessId })
      });

      updateTab(tabId, prev => ({
        ...prev,
        isExecuting: false,
        currentProcessId: null,
        history: prev.history.map(item =>
          item.isRunning
            ? {
                ...item,
                isRunning: false,
                output: item.output + '\n^C\n[توقف دستور توسط کاربر | Process interrupted (SIGINT)]'
              }
            : item
        )
      }));
    } catch (e) {
      console.error('Failed to interrupt:', e);
    } finally {
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  };

  const handleClear = (tabId: string = activeTabId) => {
    updateTab(tabId, prev => ({ ...prev, history: [] }));
  };

  const navigateHistory = (direction: 'up' | 'down') => {
    if (!activeTab || activeTab.executedCommandsList.length === 0) return;

    const list = activeTab.executedCommandsList;
    const currentIndex = activeTab.commandHistoryIndex;

    if (direction === 'up') {
      if (currentIndex === -1) {
        draftCommandRefs.current[activeTab.id] = activeTab.command;
      }
      const nextIndex = currentIndex < list.length - 1 ? currentIndex + 1 : currentIndex;
      const targetCmd = list[list.length - 1 - nextIndex] || '';

      updateTab(activeTab.id, prev => ({
        ...prev,
        commandHistoryIndex: nextIndex,
        command: targetCmd
      }));

      setTimeout(() => {
        if (inputRef.current) {
          inputRef.current.selectionStart = inputRef.current.selectionEnd = targetCmd.length;
        }
      }, 0);
    } else if (direction === 'down') {
      if (currentIndex > 0) {
        const nextIndex = currentIndex - 1;
        const targetCmd = list[list.length - 1 - nextIndex] || '';
        updateTab(activeTab.id, prev => ({
          ...prev,
          commandHistoryIndex: nextIndex,
          command: targetCmd
        }));
        setTimeout(() => {
          if (inputRef.current) {
            inputRef.current.selectionStart = inputRef.current.selectionEnd = targetCmd.length;
          }
        }, 0);
      } else if (currentIndex === 0) {
        const targetCmd = draftCommandRefs.current[activeTab.id] || '';
        updateTab(activeTab.id, prev => ({
          ...prev,
          commandHistoryIndex: -1,
          command: targetCmd
        }));
        setTimeout(() => {
          if (inputRef.current) {
            inputRef.current.selectionStart = inputRef.current.selectionEnd = targetCmd.length;
          }
        }, 0);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // Ctrl + L (Clear terminal screen)
    if (e.ctrlKey && (e.key === 'l' || e.key === 'L')) {
      e.preventDefault();
      handleClear();
      return;
    }

    // Arrow Up (History previous - only when cursor is on the first line)
    if (e.key === 'ArrowUp') {
      const cmd = activeTab?.command || '';
      const cursorPos = e.currentTarget?.selectionStart ?? 0;
      const textBeforeCursor = cmd.slice(0, cursorPos);
      if (!textBeforeCursor.includes('\n')) {
        e.preventDefault();
        navigateHistory('up');
      }
      return;
    }

    // Arrow Down (History next - only when cursor is on the last line)
    if (e.key === 'ArrowDown') {
      const cmd = activeTab?.command || '';
      const cursorPos = e.currentTarget?.selectionEnd ?? cmd.length;
      const textAfterCursor = cmd.slice(cursorPos);
      if (!textAfterCursor.includes('\n')) {
        e.preventDefault();
        navigateHistory('down');
      }
      return;
    }

    // Tab autocomplete
    if (e.key === 'Tab') {
      e.preventDefault();
      const suggestions = [
        'python3 terminal_bot.py',
        'systemctl status',
        'ls -la',
        'top',
        'df -h',
        'free -m',
        'ps aux',
        'netstat -tuln',
        'htop',
        'uptime',
        'journalctl -n 20'
      ];
      const matched = suggestions.find(s => s.startsWith(activeTab.command));
      if (matched) {
        updateTab(activeTab.id, prev => ({ ...prev, command: matched }));
      }
      return;
    }

    // Enter key execution or input submission (Shift+Enter inserts newline)
    if (e.key === 'Enter') {
      if (e.shiftKey) {
        return;
      }
      e.preventDefault();
      if (activeTab?.isExecuting) {
        sendInputToRunningProcess(activeTab.command, activeTab.id);
      } else {
        executeCommand();
      }
    }
  };

  const handleCopyLogs = async () => {
    if (!activeTab) return;
    const parts = await Promise.all(
      activeTab.history.map(async (item) => {
        let outputText = item.output;
        if (item.isTruncated && item.processId && token) {
          try {
            const resp = await fetch(`/api/terminal/output/${encodeURIComponent(item.processId)}`, {
              headers: { Authorization: `Bearer ${token}` }
            });
            if (resp.ok) {
              outputText = await resp.text();
            }
          } catch {}
        }
        return `[${item.timestamp}] ${item.cwd}$ ${item.command}\n${outputText}`;
      })
    );
    await navigator.clipboard.writeText(parts.join('\n\n'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadFullOutput = async (processId: string) => {
    if (!token || !processId) return;
    try {
      const resp = await fetch(`/api/terminal/output/${encodeURIComponent(processId)}?download=1`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!resp.ok) return;
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${processId}.log`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {}
  };

  const quickPills = [
    { label: 'python3 terminal_bot.py', cmd: 'python3 terminal_bot.py' },
    { label: 'ls -la', cmd: 'ls -la' },
    { label: 'df -h', cmd: 'df -h' },
    { label: 'free -m', cmd: 'free -m' },
    { label: 'ps aux | head -n 10', cmd: 'ps aux | head -n 10' },
    { label: 'uptime', cmd: 'uptime' }
  ];

  const runningTabsCount = tabs.filter(t => t.isExecuting).length;

  return (
    <div className={`transition-all duration-200 ${
      isFullscreen
        ? 'fixed inset-0 z-[100] bg-[#09090b] flex flex-col p-1.5 sm:p-3 w-screen h-[100dvh] overflow-hidden'
        : 'space-y-3'
    }`}>
      {/* Top Quick Actions Bar: Quick Pills & Info (hidden in fullscreen to maximize terminal height) */}
      {!isFullscreen && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs select-none">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs scrollbar-none">
            <span className="text-neutral-500 shrink-0 flex items-center gap-1 font-medium">
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              {t.quickCommands}
            </span>
            {quickPills.map(p => (
              <button
                key={p.cmd}
                onClick={() => executeCommand(p.cmd)}
                disabled={activeTab?.isExecuting}
                className="px-3 py-1 rounded-full ios-glass-pill hover:bg-[#556b2f]/85 hover:text-white font-mono text-neutral-700 dark:text-neutral-100 disabled:opacity-40 transition shrink-0 whitespace-nowrap cursor-pointer text-xs active:scale-95"
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Running tabs badge */}
          {runningTabsCount > 0 && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-amber-500/10 border border-amber-500/30 rounded-xl text-amber-400 text-xs font-semibold">
              <Radio className="h-3.5 w-3.5 animate-pulse text-amber-500" />
              <span>
                {isFa ? `${runningTabsCount} تب در حال اجرای دستور` : `${runningTabsCount} active command(s)`}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Live Running Banner if Current Tab is Attached */}
      {activeTab?.isExecuting && (
        <div className={`p-2.5 sm:p-3 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-500 text-xs font-semibold flex items-center justify-between gap-3 shadow-md select-none shrink-0 ${isFullscreen ? 'mb-1.5' : ''}`}>
          <div className="flex items-center gap-2">
            <Radio className="h-4 w-4 animate-ping text-amber-500" />
            <span>{t.runningProcess || 'برنامه در حال اجراست... لاگ‌ها به صورت زنده نمایش داده می‌شوند.'}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => handleInterrupt(activeTab.id)}
              className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold hover:bg-rose-500 transition text-xs shrink-0 cursor-pointer flex items-center gap-1"
              title="Ctrl+C"
            >
              <span>توقف (Ctrl+C)</span>
            </button>
            <button
              onClick={() => handleDetach(activeTab.id)}
              className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold hover:bg-amber-400 transition text-xs shrink-0 cursor-pointer flex items-center gap-1"
              title="Ctrl+A+D"
            >
              <LogOut className="h-3 w-3" />
              <span>خروج از لاگ (Ctrl+A+D)</span>
            </button>
          </div>
        </div>
      )}

      {/* Main Terminal Outer Container */}
      <div className={`rounded-[24px] ios-glass-thick overflow-hidden flex flex-col ${
        isFullscreen ? 'flex-1 h-full min-h-0' : ''
      }`}>

        {/* 📑 MULTI-TAB STRIP HEADER */}
        <div className="bg-white/35 dark:bg-white/[0.03] border-b border-[var(--ios-separator)] flex items-center justify-between px-2 pt-2 gap-2 select-none overflow-x-auto scrollbar-none">
          {/* Tabs List */}
          <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto scrollbar-none py-0.5">
            {tabs.map((tab, idx) => {
              const isActive = tab.id === activeTabId;
              const isEditing = editingTabId === tab.id;

              return (
                <div
                  key={tab.id}
                  onClick={() => {
                    setActiveTabId(tab.id);
                    setTimeout(() => inputRef.current?.focus(), 50);
                  }}
                  onDoubleClick={(e) => handleStartRename(e, tab.id, tab.title)}
                  className={`group relative flex items-center gap-1.5 px-3 py-1.5 rounded-t-xl text-xs font-mono transition-all cursor-pointer shrink-0 max-w-[190px] sm:max-w-[240px] border-t border-x ${
                    isActive
                      ? 'bg-white/65 dark:bg-[#101014]/80 border-[var(--ios-rim-light)] text-neutral-900 dark:text-neutral-100 shadow-xs font-semibold'
                      : 'bg-transparent border-transparent text-neutral-500 hover:text-neutral-800 hover:bg-white/30 dark:text-neutral-400 dark:hover:text-neutral-200 dark:hover:bg-white/[0.05]'
                  }`}
                  title={`${tab.title} (${tab.cwd}) - Alt+${idx + 1}`}
                >
                  {/* Status indicator / Live icon */}
                  {tab.isExecuting ? (
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                    </span>
                  ) : (
                    <SquareTerminal className={`h-3.5 w-3.5 ${isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-neutral-400 dark:text-neutral-500'}`} />
                  )}

                  {/* Title or Inline Edit Input */}
                  {isEditing ? (
                    <div className="flex items-center gap-1 min-w-0" onClick={(e) => e.stopPropagation()}>
                      <input
                        ref={renameInputRef}
                        type="text"
                        value={editingTabTitle}
                        onChange={(e) => setEditingTabTitle(e.target.value)}
                        onBlur={() => handleSaveRename(tab.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveRename(tab.id);
                          if (e.key === 'Escape') setEditingTabId(null);
                        }}
                        className="w-24 px-1 py-0.5 text-xs bg-white dark:bg-neutral-800 border border-blue-500 rounded text-neutral-900 dark:text-neutral-100 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveRename(tab.id)}
                        className="p-0.5 text-emerald-600 dark:text-emerald-400 hover:text-emerald-500 dark:hover:text-emerald-300"
                      >
                        <CheckCheck className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <span className="truncate">{tab.title}</span>
                  )}

                  {/* Tab Number Hint (Alt+1..9) */}
                  <span className="text-[9px] text-neutral-400 dark:text-neutral-500 opacity-60 hidden sm:inline">
                    {idx < 9 ? `Alt+${idx + 1}` : ''}
                  </span>

                  {/* Action Icons: Edit & Close */}
                  <div className="flex items-center gap-0.5 ml-1 opacity-60 group-hover:opacity-100 transition-opacity">
                    {!isEditing && (
                      <button
                        type="button"
                        onClick={(e) => handleStartRename(e, tab.id, tab.title)}
                        className="p-0.5 rounded hover:bg-neutral-200 dark:hover:bg-white/10 text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200 transition"
                        title={t.renameTab || 'تغییر نام تب'}
                      >
                        <Edit2 className="h-2.5 w-2.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => handleCloseTab(e, tab.id)}
                      className="p-0.5 rounded hover:bg-rose-100 dark:hover:bg-rose-500/20 text-neutral-500 hover:text-rose-600 dark:text-neutral-400 dark:hover:text-rose-400 transition"
                      title={t.closeTab || 'بستن تب (Alt+W)'}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              );
            })}

            {/* ➕ New Tab Button */}
            <button
              type="button"
              onClick={handleAddNewTab}
              className="px-2 py-1.5 ml-1 rounded-xl ios-glass-pill hover:brightness-115 text-neutral-700 dark:text-neutral-200 hover:text-neutral-900 dark:hover:text-white transition flex items-center gap-1 text-xs shrink-0 cursor-pointer whitespace-nowrap"
              title={t.newTab ? `${t.newTab} (Alt+T)` : 'تب جدید (Alt+T)'}
            >
              <Plus className="h-3.5 w-3.5" />
              <span className="text-[11px] hidden md:inline">{t.newTab || 'تب جدید'}</span>
            </button>
          </div>
        </div>

        {/* Console View Area */}
        <div
          className={`bg-white/48 dark:bg-[#090c08]/62 text-neutral-900 dark:text-neutral-100 font-mono text-sm p-2.5 sm:p-4 flex flex-col overflow-hidden cursor-text w-full max-w-full relative select-none ${
            isFullscreen ? 'flex-1 h-full min-h-0' : 'h-[calc(100vh-19rem)] min-h-[380px] md:h-[520px]'
          }`}
          dir="ltr"
          onClick={(e) => {
            if (isSelectingRef.current) return;
            const sel = window.getSelection()?.toString().trim();
            if (sel && sel.length > 0) return;
            const target = e.target as HTMLElement;
            if (target.closest('button, input, textarea, a, select')) return;
            inputRef.current?.focus({ preventScroll: true });
          }}
        >
          {/* Terminal Console Subheader Info & Actions (Moved down from the tab bar) */}
          <div className="flex items-center justify-between pb-1.5 mb-1.5 sm:pb-3 sm:mb-3 border-b border-neutral-200 dark:border-white/10 shrink-0 text-xs text-neutral-600 dark:text-neutral-400 select-none gap-1 sm:gap-2">
            {/* Left: Indicator dots & CWD path */}
            <div className="flex items-center gap-1 sm:gap-1.5 min-w-0">
              <div className="flex gap-1 shrink-0">
                <div className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-red-500/80"></div>
                <div className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-yellow-500/80"></div>
                <div className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-green-500/80"></div>
              </div>
              <span className="ml-0.5 font-mono text-[9px] sm:text-xs text-neutral-600 dark:text-gray-400 truncate max-w-[100px] xs:max-w-[150px] sm:max-w-md select-none">
                root@server:~ {activeTab?.cwd}
              </span>
              <span className="hidden md:inline-flex items-center gap-1 text-[9px] sm:text-[10px] text-neutral-500 dark:text-gray-500 uppercase tracking-widest shrink-0 ml-1 select-none">
                <span>•</span>
                <span>{activeTab?.isExecuting ? '🔴 Stream Attached' : '🟢 Ready'}</span>
              </span>
            </div>

            {/* Right: Terminal Action Controls (Compact for mobile) */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 select-none text-xs">
              {/* Clear / Trash Button */}
              <button
                type="button"
                onClick={() => handleClear(activeTab?.id)}
                className="w-6 h-6 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg ios-glass-pill hover:bg-rose-500/20 text-neutral-600 dark:text-neutral-200 hover:text-rose-600 dark:hover:text-rose-300 transition cursor-pointer"
                title={t.clearTerminal || 'پاکسازی صفحه (Ctrl+L)'}
              >
                <Trash2 className="h-2.5 w-2.5 sm:h-3.5 sm:w-3.5" />
              </button>

              {/* Copy Output Button */}
              <button
                type="button"
                onClick={handleCopyLogs}
                className="w-6 h-6 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg ios-glass-pill hover:brightness-115 text-neutral-600 dark:text-neutral-200 hover:text-neutral-900 dark:hover:text-white transition cursor-pointer"
                title={t.copyOutput || 'کپی خروجی تب فعلی'}
              >
                {copied ? <Check className="h-2.5 w-2.5 sm:h-3.5 sm:w-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-2.5 w-2.5 sm:h-3.5 sm:w-3.5" />}
              </button>

              {/* Font Size Zoom Controls */}
              <div className="flex items-center ios-glass-pill rounded-lg p-0.5 text-xs select-none">
                <button
                  type="button"
                  onClick={handleZoomOut}
                  disabled={fontSizeIdx <= 0}
                  className="w-5 h-5 sm:w-6 sm:h-6 flex items-center justify-center rounded hover:bg-white/20 disabled:opacity-30 text-neutral-600 dark:text-neutral-200 hover:text-neutral-900 dark:hover:text-white transition cursor-pointer"
                  title={t.zoomOut || 'کوچک‌نمایی قلم (Ctrl+-)'}
                >
                  <ZoomOut className="h-2.5 w-2.5 sm:h-3.5 sm:w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleResetZoom}
                  className="px-1 sm:px-1.5 py-0.5 text-[8px] sm:text-[10px] font-mono font-medium text-neutral-700 dark:text-neutral-200 hover:text-neutral-900 dark:hover:text-white hover:bg-white/20 rounded transition cursor-pointer"
                  title={t.resetFontSize || 'اندازه پیش‌فرض قلم (Ctrl+0)'}
                >
                  {FONT_SIZES[fontSizeIdx].label}
                </button>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  disabled={fontSizeIdx >= FONT_SIZES.length - 1}
                  className="w-5 h-5 sm:w-6 sm:h-6 flex items-center justify-center rounded hover:bg-white/20 disabled:opacity-30 text-neutral-600 dark:text-neutral-200 hover:text-neutral-900 dark:hover:text-white transition cursor-pointer"
                  title={t.zoomIn || 'بزرگ‌نمایی قلم (Ctrl++)'}
                >
                  <ZoomIn className="h-2.5 w-2.5 sm:h-3.5 sm:w-3.5" />
                </button>
              </div>

              {/* Fullscreen Toggle Button */}
              <button
                type="button"
                onClick={toggleFullscreen}
                className={`w-6 h-6 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg transition cursor-pointer ${
                  isFullscreen
                    ? 'bg-blue-500/20 border border-blue-400/50 text-blue-600 dark:text-blue-300 hover:bg-blue-500/30'
                    : 'ios-glass-pill hover:brightness-115 text-neutral-600 dark:text-neutral-200 hover:text-neutral-900 dark:hover:text-white'
                }`}
                title={isFullscreen ? (t.exitFullscreen || 'خروج از تمام‌صفحه (Esc / F11)') : (t.fullscreen || 'حالت تمام‌صفحه (F11)')}
              >
                {isFullscreen ? <Minimize2 className="h-2.5 w-2.5 sm:h-3.5 sm:w-3.5" /> : <Maximize2 className="h-2.5 w-2.5 sm:h-3.5 sm:w-3.5" />}
              </button>
            </div>
          </div>

          {/* Scrollable Command Output Area */}
          <div className="relative flex-1 flex flex-col min-h-0 overflow-hidden">
            <div
              ref={terminalScrollRef}
              onScroll={handleTerminalScroll}
              onTouchStart={() => {
                isTouchingRef.current = true;
                if (touchEndTimeoutRef.current) clearTimeout(touchEndTimeoutRef.current);
              }}
              onTouchEnd={() => {
                if (touchEndTimeoutRef.current) clearTimeout(touchEndTimeoutRef.current);
                touchEndTimeoutRef.current = setTimeout(() => {
                  isTouchingRef.current = false;
                }, 500);
              }}
              className="flex-1 overflow-y-auto space-y-3 sm:space-y-4 pr-1 scrollbar-thin scrollbar-thumb-neutral-300 dark:scrollbar-thumb-neutral-800 w-full max-w-full overscroll-contain touch-pan-y select-text cursor-text"
              style={{ WebkitOverflowScrolling: 'touch' }}
            >
              {activeTab?.history.map((item) => (
                <div key={item.id} className="space-y-1 w-full max-w-full overflow-hidden select-text">
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-neutral-500 dark:text-neutral-400 text-xs select-text">
                    <div className="flex items-center gap-1 min-w-0 shrink-0 text-[11px] sm:text-xs">
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0">root@server</span>
                      <span>:</span>
                      <span className="text-blue-600 dark:text-blue-400 font-medium truncate max-w-[90px] sm:max-w-[280px]" title={item.cwd}>
                        {item.cwd}
                      </span>
                      <span className="text-neutral-700 dark:text-neutral-200 font-bold">$</span>
                    </div>
                    <span className={`text-neutral-900 dark:text-neutral-100 font-semibold whitespace-pre-wrap break-all ${FONT_SIZES[fontSizeIdx].classCmd} font-mono select-text cursor-text selection:bg-blue-600/30 dark:selection:bg-blue-600/50 selection:text-neutral-900 dark:selection:text-white`}>
                      {item.command}
                    </span>
                    {item.isRunning && (
                      <span className="inline-flex items-center gap-1 text-[9px] sm:text-[10px] bg-amber-500/20 text-amber-600 dark:text-amber-400 px-1.5 py-0.5 rounded-full animate-pulse shrink-0 select-none">
                        <Radio className="h-2.5 w-2.5 sm:h-3 sm:w-3" /> LIVE
                      </span>
                    )}
                    <span className="text-neutral-400 dark:text-neutral-600 text-[10px] sm:text-[11px] font-sans ml-auto shrink-0 select-none">
                      {item.timestamp}
                    </span>
                  </div>

                  <pre className={`text-neutral-800 dark:text-neutral-300 whitespace-pre-wrap break-words ${FONT_SIZES[fontSizeIdx].classPre} pl-2 border-l-2 border-neutral-300 dark:border-neutral-800 bg-white/90 dark:bg-neutral-900/40 p-2 sm:p-2.5 rounded-r-lg font-mono overflow-x-auto max-w-full select-text cursor-text border border-neutral-200/60 dark:border-transparent selection:bg-blue-600/30 dark:selection:bg-blue-600/50 selection:text-neutral-900 dark:selection:text-white`}>
                    {item.output || (item.isRunning ? 'در حال دریافت لاگ‌های اولیه...' : 'دستور بدون خروجی متنی اجرا شد.')}
                  </pre>
                  {item.isTruncated && item.processId && (
                    <div className="mt-1 flex items-center justify-end gap-2 text-[10px] text-amber-600 dark:text-amber-400">
                      <span>{lang === 'fa' ? 'خروجی طولانی در نمایش کوتاه شده (نسخه کامل هنگام کپی استفاده می‌شود)' : 'Display truncated (Copy fetches full output)'}</span>
                      <button
                        type="button"
                        onClick={() => handleDownloadFullOutput(item.processId!)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/25 cursor-pointer transition"
                      >
                        <ArrowDown className="h-3 w-3" />
                        <span>{lang === 'fa' ? 'دانلود لاگ کامل' : 'Download full log'}</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Scroll to bottom floating button */}
            {!activeTab?.autoScroll && (
              <button
                type="button"
                onClick={() => {
                  if (activeTab) updateTab(activeTab.id, prev => ({ ...prev, autoScroll: true }));
                  scrollToBottom(false);
                }}
                className="absolute bottom-2 left-1/2 -translate-x-1/2 bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-sans px-3 py-1 rounded-full shadow-lg flex items-center gap-1.5 opacity-90 transition cursor-pointer border border-white/20 z-20"
              >
                <ArrowDown className="h-3 w-3" />
                <span>{isFa ? 'اسکرول به انتهای خروجی' : 'Scroll to Bottom'}</span>
              </button>
            )}
          </div>

          {/* Mobile & Quick Keys Toolbar */}
          <div className="pt-2 border-t border-neutral-200 dark:border-white/5 flex items-center gap-1 overflow-x-auto pb-1 scrollbar-none text-xs shrink-0 select-none">
            <span className="text-[10px] text-neutral-500 dark:text-neutral-500 font-mono shrink-0 px-1">KEYS:</span>
            {[
              { label: '↑', action: () => navigateHistory('up') },
              { label: '↓', action: () => navigateHistory('down') },
              { label: 'y (بله)', action: () => activeTab?.isExecuting ? sendInputToRunningProcess('y', activeTab.id) : updateTab(activeTab.id, prev => ({ ...prev, command: prev.command + 'y' })) },
              { label: 'n (خیر)', action: () => activeTab?.isExecuting ? sendInputToRunningProcess('n', activeTab.id) : updateTab(activeTab.id, prev => ({ ...prev, command: prev.command + 'n' })) },
              { label: '↵ Enter', action: () => activeTab?.isExecuting ? sendInputToRunningProcess(activeTab.command || '', activeTab.id) : executeCommand() },
              { label: isFa ? '⇧↵ خط جدید' : '⇧↵ New Line', action: () => {
                updateTab(activeTab.id, prev => ({ ...prev, command: prev.command + '\n' }));
                setTimeout(() => inputRef.current?.focus(), 20);
              } },
              { label: '+Tab', action: handleAddNewTab },
              { label: 'A-', action: handleZoomOut },
              { label: 'A+', action: handleZoomIn },
              { label: '|', action: () => updateTab(activeTab.id, prev => ({ ...prev, command: prev.command + '|' })) },
              { label: '/', action: () => updateTab(activeTab.id, prev => ({ ...prev, command: prev.command + '/' })) },
              { label: 'Tab', action: () => handleKeyDown({ key: 'Tab', preventDefault: () => {} } as any) },
              { label: 'Ctrl+C', action: () => handleInterrupt(activeTab.id) },
              { label: 'Ctrl+A+D', action: () => handleDetach(activeTab.id) },
              { label: 'clear', action: () => handleClear(activeTab.id) }
            ].map((k, idx) => (
              <button
                key={idx}
                type="button"
                onClick={k.action}
                className="px-2 py-1 rounded-lg bg-white/60 dark:bg-white/5 hover:bg-neutral-100 dark:hover:bg-white/10 active:bg-[#556b2f] active:text-white text-neutral-700 dark:text-neutral-200 hover:text-neutral-900 dark:hover:text-white font-mono text-[11px] border border-neutral-200 dark:border-white/10 shrink-0 cursor-pointer transition shadow-xs dark:shadow-none"
              >
                {k.label}
              </button>
            ))}
          </div>

          {/* Active Input Line — stacks prompt above full-width input on mobile */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 pt-2 border-t border-[var(--ios-separator)] w-full max-w-full overflow-hidden shrink-0">
            <div className="flex items-center gap-1 text-xs shrink-0 select-none min-w-0">
              <span className="text-emerald-600 dark:text-[#b8d179] font-bold text-[11px] sm:text-xs shrink-0">root@server</span>
              <span className="text-neutral-500 dark:text-neutral-400 shrink-0">:</span>
              <span className="text-[#5b7034] dark:text-[#9cb666] font-medium truncate max-w-[200px] sm:max-w-[200px] text-[11px] sm:text-xs" title={activeTab?.cwd}>
                {activeTab?.cwd}
              </span>
              <span className="text-neutral-700 dark:text-neutral-200 font-bold shrink-0">$</span>
            </div>

            <div className={`flex ${activeTab?.command?.includes('\n') ? 'items-start' : 'items-center'} gap-1.5 sm:gap-2 flex-1 min-w-0 w-full`}>
              <textarea
                ref={inputRef}
                rows={1}
                value={activeTab?.command || ''}
                onChange={(e) => {
                  const normalized = e.target.value.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
                  updateTab(activeTab.id, prev => ({ ...prev, command: normalized }));
                }}
                onKeyDown={handleKeyDown}
                placeholder={
                  activeTab?.isExecuting
                    ? (isFa ? 'ورودی را تایپ کرده و Enter بزنید...' : 'Type input and press Enter...')
                    : (isFa ? 'دستور لینوکس را وارد کنید... (مثلاً ls -la)' : t.cmdPlaceholder)
                }
                dir={isFa && !activeTab?.command ? 'rtl' : 'ltr'}
                className={`flex-1 min-w-0 bg-transparent border-none outline-none resize-none leading-relaxed py-0.5 font-mono ${FONT_SIZES[fontSizeIdx].classCmd} focus:ring-0 scrollbar-thin overflow-y-auto whitespace-pre-wrap placeholder:truncate ${
                  activeTab?.isExecuting ? 'text-amber-600 dark:text-amber-300 placeholder-amber-500/70' : 'text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 dark:placeholder-neutral-500'
                }`}
                autoFocus
              />
              <div className={`flex items-center gap-1 sm:gap-1.5 shrink-0 select-none ${activeTab?.command?.includes('\n') ? 'pt-0.5' : ''}`}>
                {activeTab?.command?.includes('\n') && (
                  <span className="px-1.5 py-0.5 rounded bg-[#6b7f3e]/15 border border-[#6b7f3e]/35 text-[#52662c] dark:text-[#bfd485] text-[10px] font-mono shrink-0">
                    {activeTab.command.split('\n').length} {isFa ? 'خط' : 'lines'}
                  </span>
                )}
                {activeTab?.isExecuting && (
                  <button
                    type="button"
                    onClick={() => handleDetach(activeTab.id)}
                    className="px-2 py-1 rounded bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20 dark:hover:bg-amber-500/30 text-xs font-sans transition cursor-pointer flex items-center gap-1 shrink-0"
                    title="Ctrl+A+D"
                  >
                    <LogOut className="h-3 w-3" />
                    <span className="hidden sm:inline">جدا شدن</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (activeTab?.isExecuting) {
                      sendInputToRunningProcess(activeTab.command, activeTab.id);
                    } else {
                      executeCommand();
                    }
                  }}
                  disabled={!activeTab?.command.trim() && !activeTab?.isExecuting}
                  className={`p-2 sm:p-1.5 rounded-lg text-white disabled:opacity-40 transition cursor-pointer shrink-0 ${
                    activeTab?.isExecuting ? 'bg-amber-600 hover:bg-amber-500' : 'bg-[#556b2f] hover:bg-[#647d38]'
                  }`}
                  title={activeTab?.isExecuting ? 'ارسال ورودی به برنامه' : 'اجرای دستور'}
                >
                  <CornerDownLeft className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
};
