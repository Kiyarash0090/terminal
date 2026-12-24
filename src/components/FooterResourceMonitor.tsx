import React, { useState, useEffect, useRef, useCallback } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Cpu,
  Activity,
  HardDrive,
  Clock,
  ArrowDown,
  ArrowUp,
  RefreshCw,
  ChevronUp,
  X,
  Server,
  Zap,
  Info,
  Layers,
  Cloud,
  Copy,
  Check,
  KeyRound,
  AlertCircle,
  Trash2
} from 'lucide-react';
import { Language, SystemMetrics, RailwayInfo } from '../types';
import { useAppActiveState } from '../hooks/useAppActiveState';
import { subscribeLiveChannel } from '../utils/liveEvents';

interface FooterResourceMonitorProps {
  token: string | null;
  lang: Language;
}

export const FooterResourceMonitor: React.FC<FooterResourceMonitorProps> = ({ token, lang }) => {
  const isFa = lang === 'fa';
  const { isSleeping } = useAppActiveState();
  const [metrics, setMetrics] = useState<SystemMetrics | null>(null);
  const [history, setHistory] = useState<SystemMetrics[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [intervalSec, setIntervalSec] = useState<number>(6);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Railway state
  const [railwayConfigured, setRailwayConfigured] = useState<boolean>(false);
  const [railwayInfo, setRailwayInfo] = useState<RailwayInfo | null>(null);
  const [railwayError, setRailwayError] = useState<string | null>(null);
  const [railwayLoading, setRailwayLoading] = useState<boolean>(false);
  const [copiedRailway, setCopiedRailway] = useState<boolean>(false);
  const [showTokenEditor, setShowTokenEditor] = useState<boolean>(false);
  const [tokenInput, setTokenInput] = useState<string>('');
  const [savingToken, setSavingToken] = useState<boolean>(false);

  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const metricsAbortRef = useRef<AbortController | null>(null);
  const metricsInFlightRef = useRef(false);
  const metricsEtagRef = useRef<string | null>(null);
  const lastMetricTsRef = useRef<number>(0);
  const railwayAbortRef = useRef<AbortController | null>(null);
  const railwayInFlightRef = useRef(false);

  // Auto-open on login if Railway token was just provided, and listen for navbar trigger
  useEffect(() => {
    try {
      if (sessionStorage.getItem('open_server_info_on_login') === '1') {
        sessionStorage.removeItem('open_server_info_on_login');
        setIsOpen(true);
      }
    } catch {}

    const handleToggleEvent = () => {
      setIsOpen((prev) => !prev);
    };
    window.addEventListener('toggle-server-info', handleToggleEvent);
    return () => window.removeEventListener('toggle-server-info', handleToggleEvent);
  }, []);

  // Close popover when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        isOpen &&
        popoverRef.current &&
        !popoverRef.current.contains(event.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  // Fetch Railway info explicitly (with optional force refresh)
  const fetchRailwayInfo = useCallback(
    async (forceRefresh = false) => {
      if (!token) return;
      if (!forceRefresh && railwayInFlightRef.current) return;
      if (forceRefresh && railwayAbortRef.current) {
        railwayAbortRef.current.abort();
      }
      const controller = new AbortController();
      railwayAbortRef.current = controller;
      railwayInFlightRef.current = true;
      if (forceRefresh) setRailwayLoading(true);
      try {
        const res = await fetch(`/api/railway/info${forceRefresh ? '?refresh=1' : ''}`, {
          headers: {
            'x-auth-token': token,
            'Accept': 'application/json'
          },
          signal: controller.signal
        });
        if (res.ok) {
          const data = await res.json();
          setRailwayConfigured(Boolean(data.configured));
          setRailwayInfo(data.info || null);
          setRailwayError(data.error || null);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setRailwayError(err.message || 'خطا در ارتباط با Railway');
        }
      } finally {
        if (railwayAbortRef.current === controller) {
          railwayInFlightRef.current = false;
        }
        if (forceRefresh) setRailwayLoading(false);
      }
    },
    [token]
  );

  // Fetch live metrics from /api/metrics/live (supports delta history, ETag, AbortController)
  const fetchMetrics = useCallback(
    async (isManual = false) => {
      if (!token) return;
      if (!isManual && metricsInFlightRef.current) return;
      if (isManual && metricsAbortRef.current) {
        metricsAbortRef.current.abort();
      }
      const controller = new AbortController();
      metricsAbortRef.current = controller;
      metricsInFlightRef.current = true;
      if (isManual) setRefreshing(true);

      try {
        const params = new URLSearchParams();
        if (isManual) params.set('refreshRailway', '1');
        // Request full history on manual refresh or when local chart history is still empty
        const useDelta = !isManual && lastMetricTsRef.current > 0;
        if (useDelta) params.set('since', String(lastMetricTsRef.current));
        const qs = params.toString();

        const headers: Record<string, string> = {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/json'
        };
        if (!isManual && metricsEtagRef.current) {
          headers['If-None-Match'] = metricsEtagRef.current;
        }

        const res = await fetch(`/api/metrics/live${qs ? `?${qs}` : ''}`, {
          headers,
          signal: controller.signal
        });

        if (res.status === 304) {
          setLastUpdated(new Date());
          setError(null);
          return;
        }

        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }

        const etag = res.headers.get('etag');
        if (etag) metricsEtagRef.current = etag;

        const data = await res.json();
        if (data && data.current) {
          setMetrics(data.current);
          if (typeof data.current.timestamp === 'number') {
            lastMetricTsRef.current = data.current.timestamp;
          }
          if (typeof data.current.railwayConfigured === 'boolean') {
            setRailwayConfigured(data.current.railwayConfigured);
          }
          if (data.current.railwayInfo !== undefined) {
            setRailwayInfo(data.current.railwayInfo);
          }
          if (data.current.railwayError !== undefined) {
            setRailwayError(data.current.railwayError);
          }
          if (Array.isArray(data.history) && data.history.length > 0) {
            const isDelta = Boolean(data.delta) || data.historyMode === 'delta';
            if (isDelta) {
              setHistory((prev) => {
                const lastPrevTs = prev.length > 0 ? prev[prev.length - 1].timestamp : 0;
                const newer = data.history.filter((pt: SystemMetrics) => pt.timestamp > lastPrevTs);
                if (newer.length === 0) return prev;
                return [...prev, ...newer].slice(-30);
              });
            } else {
              setHistory(data.history.slice(-30));
            }
          }
          setLastUpdated(new Date());
          setError(null);
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setError(err.message || 'Failed to fetch metrics');
        }
      } finally {
        if (metricsAbortRef.current === controller) {
          metricsInFlightRef.current = false;
        }
        setLoading(false);
        if (isManual) {
          setTimeout(() => setRefreshing(false), 500);
        }
      }
    },
    [token]
  );

  // Save or remove Railway API token directly from Server Info
  const handleSaveRailwayToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setSavingToken(true);
    setRailwayError(null);
    try {
      const res = await fetch('/api/railway/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-auth-token': token
        },
        body: JSON.stringify({ railwayApiToken: tokenInput.trim() })
      });
      const data = await res.json();
      setRailwayConfigured(Boolean(data.configured));
      setRailwayInfo(data.info || null);
      setRailwayError(data.error || null);
      if (!data.error) {
        setShowTokenEditor(false);
        setTokenInput('');
      }
    } catch (err: any) {
      setRailwayError(err.message || 'خطا در ذخیره توکن Railway');
    } finally {
      setSavingToken(false);
    }
  };

  const handleRemoveRailwayToken = async () => {
    if (!token) return;
    setSavingToken(true);
    try {
      const res = await fetch('/api/railway/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-auth-token': token
        },
        body: JSON.stringify({ railwayApiToken: '' })
      });
      const data = await res.json();
      setRailwayConfigured(Boolean(data.configured));
      setRailwayInfo(null);
      setRailwayError(null);
      setShowTokenEditor(false);
      setTokenInput('');
    } catch {} finally {
      setSavingToken(false);
    }
  };

  const handleCopyRailwayText = () => {
    if (!railwayInfo?.formattedText) return;
    navigator.clipboard.writeText(railwayInfo.formattedText);
    setCopiedRailway(true);
    setTimeout(() => setCopiedRailway(false), 2000);
  };

  // Initial Railway info load & cleanup on unmount
  useEffect(() => {
    fetchRailwayInfo(false);
    return () => {
      metricsAbortRef.current?.abort();
      railwayAbortRef.current?.abort();
    };
  }, [fetchRailwayInfo]);

  // Shared SSE stream for metrics (respects selected intervalSec and pauses when 0 or sleeping)
  useEffect(() => {
    if (!token) return;
    const paused = intervalSec <= 0 || isSleeping;
    if (!paused && !metrics) {
      setLoading(true);
    }
    return subscribeLiveChannel(
      'metrics',
      token,
      paused,
      (payload) => {
        if (payload?.current) {
          setMetrics(payload.current);
          if (typeof payload.current.timestamp === 'number') {
            lastMetricTsRef.current = payload.current.timestamp;
          }
          if (typeof payload.current.railwayConfigured === 'boolean') {
            setRailwayConfigured(payload.current.railwayConfigured);
          }
          if (payload.current.railwayInfo !== undefined) {
            setRailwayInfo(payload.current.railwayInfo);
          }
          if (payload.current.railwayError !== undefined) {
            setRailwayError(payload.current.railwayError);
          }
          if (Array.isArray(payload.history) && payload.history.length > 0) {
            setHistory(payload.history.slice(-30));
          }
          setLastUpdated(new Date());
          setLoading(false);
          setError(null);
        }
      },
      { metricsIntervalMs: intervalSec > 0 ? intervalSec * 1000 : 5000 }
    );
  }, [token, intervalSec, isSleeping]);

  // Format uptime
  const formatUptime = (totalSeconds: number | undefined): string => {
    if (!totalSeconds || totalSeconds < 0) return isFa ? 'نامشخص' : 'N/A';
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);

    if (days > 0) {
      return isFa ? `${days} روز و ${hours} ساعت` : `${days}d ${hours}h`;
    }
    if (hours > 0) {
      return isFa ? `${hours} ساعت و ${mins} دقیقه` : `${hours}h ${mins}m`;
    }
    return isFa ? `${mins} دقیقه` : `${mins}m`;
  };

  // Format network speed (KB/s or MB/s)
  const formatNetSpeed = (kbps: number | undefined): string => {
    if (kbps === undefined || isNaN(kbps)) return '0 KB/s';
    if (kbps >= 1024) {
      return `${(kbps / 1024).toFixed(1)} MB/s`;
    }
    return `${Math.round(kbps)} KB/s`;
  };

  // Color coding helper for percentage values
  const getPercentColor = (pct: number) => {
    if (pct >= 85) return 'text-rose-500 dark:text-rose-400';
    if (pct >= 65) return 'text-amber-500 dark:text-amber-400';
    return 'text-emerald-500 dark:text-emerald-400';
  };

  const getPercentBadge = (pct: number) => {
    if (pct >= 85) return 'bg-rose-500/10 text-rose-500 dark:text-rose-400 border-rose-500/20';
    if (pct >= 65) return 'bg-amber-500/10 text-amber-500 dark:text-amber-400 border-amber-500/20';
    return 'bg-emerald-500/10 text-emerald-500 dark:text-emerald-400 border-emerald-500/20';
  };

  const getBarColor = (pct: number) => {
    if (pct >= 85) return 'bg-rose-500';
    if (pct >= 65) return 'bg-amber-500';
    return 'bg-emerald-500';
  };

  return (
    <footer className="sticky bottom-0 z-20 w-full ios-glass-tabbar py-2.5 px-3 flex items-center justify-center shrink-0">
      <div className="relative">
        {/* Minimal Resource Pill - Small Width */}
        <motion.div
          ref={triggerRef}
          onClick={() => setIsOpen((prev) => !prev)}
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 460, damping: 34, mass: 0.75 }}
          className="group inline-flex items-center gap-1.5 sm:gap-2.5 px-3.5 sm:px-4 py-1.5 ios-glass-pill hover:brightness-110 rounded-full text-[10.5px] sm:text-xs font-medium text-neutral-700 dark:text-neutral-100 transition-all cursor-pointer max-w-fit select-none"
          title={isFa ? 'کلیک برای مشاهده اطلاعات سرور و جزئیات Railway' : 'Click to view server info & Railway details'}
          role="button"
          tabIndex={0}
        >
          {/* Pulsing Live indicator */}
          <span className="flex h-2 w-2 relative shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
          </span>

          {/* Minimal Label */}
          <span className="font-semibold text-neutral-900 dark:text-neutral-100 text-[10px] sm:text-xs hidden sm:inline">
            {isFa ? 'اطلاعات سرور' : 'Server Info'}
          </span>

          <span className="text-neutral-300 dark:text-neutral-700 hidden sm:inline">|</span>

          {/* CPU Metric */}
          <div className="flex items-center gap-1">
            <Cpu className="h-3 w-3 text-blue-500 shrink-0" />
            <span className="font-mono font-semibold">
              CPU: <span className={metrics ? getPercentColor(metrics.cpuPercent) : ''}>
                {metrics ? `${metrics.cpuPercent}%` : '...'}
              </span>
            </span>
          </div>

          <span className="text-neutral-300 dark:text-neutral-700">|</span>

          {/* RAM Metric */}
          <div className="flex items-center gap-1">
            <Activity className="h-3 w-3 text-purple-500 shrink-0" />
            <span className="font-mono font-semibold">
              RAM: <span className={metrics ? getPercentColor(metrics.ramPercent) : ''}>
                {metrics ? `${metrics.ramPercent}%` : '...'}
              </span>
            </span>
            {metrics && (
              <span className="text-[9.5px] text-neutral-400 dark:text-neutral-500 hidden md:inline font-mono">
                ({(metrics.ramUsedMB / 1024).toFixed(1)}GB)
              </span>
            )}
          </div>

          <span className="text-neutral-300 dark:text-neutral-700">|</span>

          {/* Disk Metric */}
          <div className="flex items-center gap-1">
            <HardDrive className="h-3 w-3 text-amber-500 shrink-0" />
            <span className="font-mono font-semibold">
              Disk: <span className={metrics ? getPercentColor(metrics.diskPercent) : ''}>
                {metrics ? `${metrics.diskPercent}%` : '...'}
              </span>
            </span>
          </div>

          {/* Railway Quick Pill Badge if configured */}
          {railwayConfigured && (
            <>
              <span className="text-neutral-300 dark:text-neutral-700">|</span>
              <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-purple-500/10 border border-purple-500/25 text-purple-600 dark:text-purple-300 text-[10px] font-mono font-semibold">
                <Cloud className="h-2.5 w-2.5 text-purple-500 shrink-0" />
                {railwayInfo ? (
                  <span>
                    {railwayInfo.account} ({railwayInfo.plan}) • LEFT: ${railwayInfo.left.toFixed(4)}
                  </span>
                ) : railwayError ? (
                  <span className="text-rose-400">Railway Error</span>
                ) : (
                  <span>Railway...</span>
                )}
              </div>
            </>
          )}

          {/* Uptime on slightly larger screens */}
          {metrics && (
            <>
              <span className="text-neutral-300 dark:text-neutral-700 hidden sm:inline">|</span>
              <div className="hidden sm:flex items-center gap-1 text-[10px] text-neutral-500 dark:text-neutral-400 font-mono">
                <Clock className="h-2.5 w-2.5 text-neutral-400 shrink-0" />
                <span>{formatUptime(metrics.uptimeSeconds)}</span>
              </div>
            </>
          )}

          {/* Arrow Indicator */}
          <motion.div
            animate={{ rotate: isOpen ? 180 : 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="ml-0.5 text-neutral-400 group-hover:text-neutral-600 dark:group-hover:text-neutral-200 transition-colors"
          >
            <ChevronUp className="h-3 w-3" />
          </motion.div>
        </motion.div>

        {/* Detailed Monitoring Popover Modal */}
        <AnimatePresence>
        {isOpen && (
          <motion.div
            key="server-monitor-popover"
            ref={popoverRef}
            initial={{ opacity: 0, y: 12, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 390, damping: 34, mass: 0.85 }}
            className="absolute bottom-full mb-3 left-1/2 -translate-x-1/2 w-[95vw] sm:w-[550px] max-w-[580px] max-h-[82vh] overflow-y-auto ios-glass-sheet ios-specular rounded-[26px] p-3.5 sm:p-4 text-xs z-50"
            dir={isFa ? 'rtl' : 'ltr'}
          >
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-neutral-100 dark:border-white/5 mb-3">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                  <Server className="h-4 w-4" />
                </div>
                <div>
                  <h4 className="font-semibold text-neutral-900 dark:text-white text-xs sm:text-sm">
                    {isFa ? 'اطلاعات سرور و پایش زنده منابع' : 'Server Information & Live Resource Monitor'}
                  </h4>
                  <p className="text-[10px] text-neutral-500 dark:text-neutral-400">
                    {metrics?.hostname || 'Host'} • {metrics?.platform || 'Linux'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowTokenEditor((prev) => !prev);
                  }}
                  className={`px-2 py-1 rounded-lg border text-[10px] font-semibold flex items-center gap-1 transition cursor-pointer ${
                    railwayConfigured
                      ? 'bg-purple-500/10 border-purple-500/25 text-purple-600 dark:text-purple-300 hover:bg-purple-500/20'
                      : 'bg-neutral-100 dark:bg-white/5 border-neutral-200 dark:border-white/10 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-white/10'
                  }`}
                  title={isFa ? 'تنظیم یا ویرایش توکن API Railway' : 'Configure Railway API Token'}
                >
                  <KeyRound className="h-3 w-3" />
                  <span>{isFa ? 'API Railway' : 'Railway API'}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    fetchMetrics(true);
                    fetchRailwayInfo(true);
                  }}
                  disabled={refreshing || railwayLoading}
                  className="p-1.5 text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-white rounded-lg hover:bg-neutral-100 dark:hover:bg-white/5 transition cursor-pointer"
                  title={isFa ? 'بروزرسانی دستی' : 'Refresh now'}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${(refreshing || railwayLoading) ? 'animate-spin text-blue-500' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsOpen(false);
                  }}
                  className="p-1.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-white rounded-lg hover:bg-neutral-100 dark:hover:bg-white/5 transition cursor-pointer"
                  title={isFa ? 'بستن' : 'Close'}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Inline Railway API Token Editor */}
            <AnimatePresence>
            {showTokenEditor && (
              <motion.form
                key="railway-token-editor"
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                onSubmit={handleSaveRailwayToken}
                className="mb-3 p-3 rounded-xl bg-purple-500/5 border border-purple-500/20 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-purple-600 dark:text-purple-300 flex items-center gap-1.5">
                    <Cloud className="h-3.5 w-3.5" />
                    <span>{isFa ? 'تنظیم توکن حساب Railway (Account Token)' : 'Configure Railway Account Token'}</span>
                  </span>
                  {railwayConfigured && (
                    <button
                      type="button"
                      onClick={handleRemoveRailwayToken}
                      disabled={savingToken}
                      className="text-[10px] text-rose-500 hover:text-rose-400 flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      <span>{isFa ? 'حذف توکن' : 'Remove Token'}</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2" dir="ltr">
                  <input
                    type="password"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder="Railway Account Token..."
                    className="flex-1 px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-white/10 bg-white dark:bg-black/40 text-xs font-mono text-neutral-900 dark:text-white outline-none focus:ring-1 focus:ring-purple-500"
                  />
                  <button
                    type="submit"
                    disabled={savingToken || !tokenInput.trim()}
                    className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-semibold text-[11px] cursor-pointer transition shrink-0"
                  >
                    {savingToken ? (isFa ? 'در حال بررسی...' : 'Saving...') : (isFa ? 'ذخیره و استعلام' : 'Save')}
                  </button>
                </div>
              </motion.form>
            )}
            </AnimatePresence>

            {/* RAILWAY SERVER & ACCOUNT INFO SECTION */}
            {(railwayConfigured || railwayInfo || railwayError) && (
              <div className="mb-3 p-3 rounded-xl bg-neutral-50 dark:bg-[#0d0d10] border border-purple-500/25 dark:border-purple-500/20 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Cloud className="h-3.5 w-3.5 text-purple-500" />
                    <span className="font-bold text-neutral-900 dark:text-white text-xs">
                      {isFa ? 'اطلاعات سرور و حساب Railway' : 'Railway Account & Server Usage'}
                    </span>
                    {railwayInfo && (
                      <span className="px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-600 dark:text-purple-300 border border-purple-500/30 font-mono text-[10px] font-bold">
                        plan={railwayInfo.plan}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {railwayInfo && (
                      <button
                        type="button"
                        onClick={handleCopyRailwayText}
                        className="px-2 py-0.5 rounded bg-neutral-200/70 dark:bg-white/10 hover:bg-neutral-300 dark:hover:bg-white/15 text-neutral-700 dark:text-neutral-200 text-[10px] flex items-center gap-1 cursor-pointer transition"
                        title={isFa ? 'کپی خروجی متنی' : 'Copy formatted output'}
                      >
                        {copiedRailway ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedRailway ? (isFa ? 'کپی شد' : 'Copied') : (isFa ? 'کپی' : 'Copy')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {railwayError && !railwayInfo && (
                  <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/20 text-rose-400 text-[11px] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{railwayError}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => fetchRailwayInfo(true)}
                      className="px-2 py-0.5 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 text-[10px] cursor-pointer shrink-0"
                    >
                      {isFa ? 'تلاش مجدد' : 'Retry'}
                    </button>
                  </div>
                )}

                {!railwayInfo && !railwayError && (
                  <div className="py-3 text-center text-neutral-400 text-[11px] flex items-center justify-center gap-2">
                    <div className="animate-spin rounded-full h-3.5 w-3.5 border-b-2 border-purple-500"></div>
                    <span>{isFa ? 'در حال دریافت اطلاعات از Railway API...' : 'Fetching Railway API data...'}</span>
                  </div>
                )}

                {railwayInfo && (
                  <>
                    {/* Quick Visual Summary Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-[10.5px]" dir="ltr">
                      <div className="p-2 rounded-lg bg-white dark:bg-white/5 border border-neutral-200/70 dark:border-white/5">
                        <span className="text-[9.5px] text-neutral-400 block">ACCOUNT</span>
                        <span className="font-mono font-bold text-neutral-900 dark:text-white truncate block">
                          {railwayInfo.account}
                        </span>
                      </div>
                      <div className="p-2 rounded-lg bg-white dark:bg-white/5 border border-neutral-200/70 dark:border-white/5">
                        <span className="text-[9.5px] text-neutral-400 block">LEFT CREDIT</span>
                        <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          ${railwayInfo.left.toFixed(4)}
                        </span>
                      </div>
                      <div className="p-2 rounded-lg bg-white dark:bg-white/5 border border-neutral-200/70 dark:border-white/5">
                        <span className="text-[9.5px] text-neutral-400 block">SPENT</span>
                        <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                          ${railwayInfo.spent.toFixed(4)}
                        </span>
                      </div>
                      <div className="p-2 rounded-lg bg-white dark:bg-white/5 border border-neutral-200/70 dark:border-white/5">
                        <span className="text-[9.5px] text-neutral-400 block">PERIOD LEFT</span>
                        <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                          {railwayInfo.daysLeft} days left
                        </span>
                      </div>
                    </div>

                    {/* Exact Formatted Output Block matching the user's specification */}
                    <pre
                      dir="ltr"
                      className="p-2.5 rounded-xl bg-neutral-900 dark:bg-black/80 border border-neutral-800 dark:border-white/10 text-emerald-400 font-mono text-[11px] leading-relaxed overflow-x-auto select-all whitespace-pre"
                    >
                      {railwayInfo.formattedText}
                    </pre>
                  </>
                )}
              </div>
            )}

            {/* Container Resource Notice if applicable */}
            {metrics?.containerInfo && (
              <div className="mb-3 px-2.5 py-1.5 bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 rounded-lg text-[10px] text-blue-800 dark:text-blue-300 flex items-center gap-1.5">
                <Info className="h-3 w-3 shrink-0 text-blue-500" />
                <span>{metrics.containerInfo}</span>
              </div>
            )}

            {/* 4 Core Metric Cards */}
            <div className="grid grid-cols-2 gap-2 sm:gap-2.5 mb-3">
              {/* CPU Card */}
              <div className="p-2.5 rounded-2xl ios-glass-inset flex flex-col justify-between">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-400 font-medium">
                    <Cpu className="h-3.5 w-3.5 text-blue-500" />
                    <span>{isFa ? 'پردازنده' : 'CPU'}</span>
                  </span>
                  <span
                    className={`font-mono font-bold px-1.5 py-0.5 rounded text-[10px] border ${
                      metrics ? getPercentBadge(metrics.cpuPercent) : ''
                    }`}
                  >
                    {metrics ? `${metrics.cpuPercent}%` : '...'}
                  </span>
                </div>
                <div className="w-full bg-neutral-200 dark:bg-neutral-800 h-1.5 rounded-full overflow-hidden mb-1.5">
                  <motion.div
                    initial={false}
                    animate={{ scaleX: Math.min(1, Math.max(0, (metrics?.cpuPercent || 0) / 100)) }}
                    transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                    className={`h-full w-full origin-left rtl:origin-right ${metrics ? getBarColor(metrics.cpuPercent) : 'bg-blue-500'}`}
                  />
                </div>
                <div className="text-[10px] text-neutral-500 dark:text-neutral-400 flex justify-between">
                  <span>{metrics?.cpuCores || 1} {isFa ? 'هسته' : 'Cores'}</span>
                  <span className="truncate max-w-[120px]" title={metrics?.cpuModel}>
                    {metrics?.cpuModel?.replace(/Intel\(R\)|Core\(TM\)|Processor/g, '').trim()}
                  </span>
                </div>
              </div>

              {/* RAM Card */}
              <div className="p-2.5 rounded-2xl ios-glass-inset flex flex-col justify-between">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-400 font-medium">
                    <Activity className="h-3.5 w-3.5 text-purple-500" />
                    <span>{isFa ? 'حافظه رم' : 'RAM'}</span>
                  </span>
                  <span
                    className={`font-mono font-bold px-1.5 py-0.5 rounded text-[10px] border ${
                      metrics ? getPercentBadge(metrics.ramPercent) : ''
                    }`}
                  >
                    {metrics ? `${metrics.ramPercent}%` : '...'}
                  </span>
                </div>
                <div className="w-full bg-neutral-200 dark:bg-neutral-800 h-1.5 rounded-full overflow-hidden mb-1.5">
                  <motion.div
                    initial={false}
                    animate={{ scaleX: Math.min(1, Math.max(0, (metrics?.ramPercent || 0) / 100)) }}
                    transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                    className={`h-full w-full origin-left rtl:origin-right ${metrics ? getBarColor(metrics.ramPercent) : 'bg-purple-500'}`}
                  />
                </div>
                <div className="text-[10px] text-neutral-500 dark:text-neutral-400 flex justify-between font-mono">
                  <span>
                    {metrics ? `${(metrics.ramUsedMB / 1024).toFixed(1)} GB` : '0'}
                  </span>
                  <span>
                    / {metrics ? `${(metrics.ramTotalMB / 1024).toFixed(1)} GB` : '0'}
                  </span>
                </div>
              </div>

              {/* Disk Card */}
              <div className="p-2.5 rounded-2xl ios-glass-inset flex flex-col justify-between">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="flex items-center gap-1.5 text-neutral-600 dark:text-neutral-400 font-medium">
                    <HardDrive className="h-3.5 w-3.5 text-amber-500" />
                    <span>{isFa ? 'فضای دیسک' : 'Disk'}</span>
                  </span>
                  <span
                    className={`font-mono font-bold px-1.5 py-0.5 rounded text-[10px] border ${
                      metrics ? getPercentBadge(metrics.diskPercent) : ''
                    }`}
                  >
                    {metrics ? `${metrics.diskPercent}%` : '...'}
                  </span>
                </div>
                <div className="w-full bg-neutral-200 dark:bg-neutral-800 h-1.5 rounded-full overflow-hidden mb-1.5">
                  <motion.div
                    initial={false}
                    animate={{ scaleX: Math.min(1, Math.max(0, (metrics?.diskPercent || 0) / 100)) }}
                    transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                    className={`h-full w-full origin-left rtl:origin-right ${metrics ? getBarColor(metrics.diskPercent) : 'bg-amber-500'}`}
                  />
                </div>
                <div className="text-[10px] text-neutral-500 dark:text-neutral-400 flex justify-between font-mono">
                  <span>
                    {metrics ? `${metrics.diskUsedGB} GB` : '0'}
                  </span>
                  <span>
                    / {metrics ? `${metrics.diskTotalGB} GB` : '0'}
                  </span>
                </div>
              </div>

              {/* Network & Uptime Card */}
              <div className="p-2.5 rounded-2xl ios-glass-inset flex flex-col justify-between">
                <div className="flex items-center justify-between mb-1 text-neutral-600 dark:text-neutral-400 font-medium">
                  <span className="flex items-center gap-1.5">
                    <Zap className="h-3.5 w-3.5 text-emerald-500" />
                    <span>{isFa ? 'شبکه و فعالیت' : 'Network'}</span>
                  </span>
                  {metrics?.loadAvg && (
                    <span className="text-[9px] font-mono text-neutral-400" title="Load Average">
                      LA: {metrics.loadAvg.slice(0, 2).join(', ')}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between font-mono text-[10px] py-1 border-b border-neutral-100 dark:border-white/5">
                  <span className="flex items-center gap-1 text-neutral-500 dark:text-neutral-400">
                    <ArrowDown className="h-2.5 w-2.5 text-emerald-500" />
                    <span>Rx:</span>
                  </span>
                  <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                    {formatNetSpeed(metrics?.netRxKbps)}
                  </span>
                </div>

                <div className="flex items-center justify-between font-mono text-[10px] pt-1">
                  <span className="flex items-center gap-1 text-neutral-500 dark:text-neutral-400">
                    <ArrowUp className="h-2.5 w-2.5 text-blue-500" />
                    <span>Tx:</span>
                  </span>
                  <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                    {formatNetSpeed(metrics?.netTxKbps)}
                  </span>
                </div>
              </div>
            </div>

            {/* Sparkline trend from history */}
            {history.length > 3 && (
              <div className="p-2.5 rounded-2xl ios-glass-inset mb-3">
                <div className="flex items-center justify-between text-[10px] text-neutral-500 dark:text-neutral-400 mb-1.5">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Layers className="h-3 w-3 text-indigo-500" />
                    <span>{isFa ? 'روند مصرف ۳۰ نقطه اخیر' : 'Recent Trend History'}</span>
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1 text-[9.5px]">
                      <span className="h-1.5 w-1.5 rounded-full bg-blue-500"></span>
                      <span>CPU</span>
                    </span>
                    <span className="flex items-center gap-1 text-[9.5px]">
                      <span className="h-1.5 w-1.5 rounded-full bg-purple-500"></span>
                      <span>RAM</span>
                    </span>
                  </div>
                </div>

                {/* Mini SVG Sparkline */}
                <div className="h-10 w-full flex items-end gap-1 pt-1">
                  {history.slice(-24).map((pt, i) => {
                    const cpuH = Math.max(4, Math.min(36, Math.round((pt.cpuPercent / 100) * 36)));
                    const ramH = Math.max(4, Math.min(36, Math.round((pt.ramPercent / 100) * 36)));
                    return (
                      <div
                        key={i}
                        className="flex-1 flex items-end justify-center gap-0.5 h-full group/bar relative"
                        title={`CPU: ${pt.cpuPercent}% | RAM: ${pt.ramPercent}%`}
                      >
                        <div
                          className="w-full max-w-[6px] bg-blue-500/70 hover:bg-blue-500 rounded-t-xs transition-all"
                          style={{ height: `${cpuH}px` }}
                        />
                        <div
                          className="w-full max-w-[6px] bg-purple-500/70 hover:bg-purple-500 rounded-t-xs transition-all"
                          style={{ height: `${ramH}px` }}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Bottom Controls of Popover */}
            <div className="flex items-center justify-between pt-2 border-t border-neutral-100 dark:border-white/5 text-[10px] text-neutral-500 dark:text-neutral-400">
              <div className="flex items-center gap-1.5">
                <span>{isFa ? 'بروزرسانی:' : 'Refresh:'}</span>
                {[2, 5, 10].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setIntervalSec(sec)}
                    className={`px-1.5 py-0.5 rounded cursor-pointer transition ${
                      intervalSec === sec
                        ? 'bg-blue-600 text-white font-semibold'
                        : 'bg-neutral-200 dark:bg-white/10 hover:bg-neutral-300 text-neutral-700 dark:text-neutral-300'
                    }`}
                  >
                    {sec}{isFa ? 'ث' : 's'}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setIntervalSec(0)}
                  className={`px-1.5 py-0.5 rounded cursor-pointer transition ${
                    intervalSec === 0
                      ? 'bg-amber-600 text-white font-semibold'
                      : 'bg-neutral-200 dark:bg-white/10 hover:bg-neutral-300 text-neutral-700 dark:text-neutral-300'
                  }`}
                >
                  {isFa ? 'توقف' : 'Pause'}
                </button>
              </div>

              {lastUpdated && (
                <span className="font-mono">
                  {lastUpdated.toLocaleTimeString(isFa ? 'fa-IR' : 'en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit'
                  })}
                </span>
              )}
            </div>
          </motion.div>
        )}
        </AnimatePresence>
      </div>
    </footer>
  );
};
