import type { SystemMetrics } from '../types';

export interface BotStatusEvent {
  isRunning: boolean;
  pid?: number;
  startedAt?: string;
  configValid?: boolean;
}

export interface YoutubeStateEvent {
  vpnStatus: {
    vpnActive: boolean;
    httpProxy: string;
    socksProxy: string;
    potRunning: boolean;
    potPort: number;
  };
  potStatus: any;
  jobs: any[];
}

export interface MetricsEvent {
  current: SystemMetrics;
  history: SystemMetrics[];
}

export type LiveChannelMap = {
  metrics: MetricsEvent;
  botStatus: BotStatusEvent;
  vpnStatus: any;
  youtubeState: YoutubeStateEvent;
};

export type LiveChannel = keyof LiveChannelMap;

export interface LiveSubscribeOptions {
  /** Requested minimum interval (ms) for the metrics channel */
  metricsIntervalMs?: number;
}

interface ConsumerEntry<C extends LiveChannel = LiveChannel> {
  channel: C;
  token: string;
  paused: boolean;
  metricsIntervalMs: number;
  listener: (data: LiveChannelMap[C]) => void;
}

const consumers = new Set<ConsumerEntry<any>>();
let streamAbort: AbortController | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;
let activeToken: string | null = null;
let activeStreamKey: string | null = null;

let cachedMetrics: SystemMetrics | null = null;
let cachedHistory: SystemMetrics[] = [];
let cachedBotStatus: BotStatusEvent | null = null;
let cachedVpnStatus: any = null;
let cachedYoutubeState: YoutubeStateEvent | null = null;

function clearCachedState() {
  cachedMetrics = null;
  cachedHistory = [];
  cachedBotStatus = null;
  cachedVpnStatus = null;
  cachedYoutubeState = null;
}

function closeStream() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (streamAbort) {
    try {
      streamAbort.abort();
    } catch {}
    streamAbort = null;
  }
  activeStreamKey = null;
}

function notifyChannel<C extends LiveChannel>(channel: C, payload: LiveChannelMap[C]) {
  consumers.forEach((entry) => {
    if (!entry.paused && entry.channel === channel) {
      try {
        entry.listener(payload);
      } catch {}
    }
  });
}

function handleSseEvent(eventName: string, rawData: string) {
  try {
    const data = JSON.parse(rawData);
    if (eventName === 'snapshot') {
      if (data.metrics?.current) {
        cachedMetrics = data.metrics.current;
        if (Array.isArray(data.metrics.history)) {
          cachedHistory = data.metrics.history.slice(-30);
        } else if (cachedMetrics) {
          cachedHistory = [cachedMetrics];
        }
        notifyChannel('metrics', { current: cachedMetrics!, history: cachedHistory });
      }
      if (data.botStatus) {
        cachedBotStatus = data.botStatus;
        notifyChannel('botStatus', data.botStatus);
      }
      if (data.vpnStatus !== undefined && data.vpnStatus !== null) {
        cachedVpnStatus = data.vpnStatus;
        notifyChannel('vpnStatus', data.vpnStatus);
      }
      if (data.youtubeState) {
        cachedYoutubeState = data.youtubeState;
        notifyChannel('youtubeState', data.youtubeState);
      }
    } else if (eventName === 'metrics') {
      if (data?.current) {
        cachedMetrics = data.current;
        const lastTs = cachedHistory.length > 0 ? cachedHistory[cachedHistory.length - 1].timestamp : 0;
        if (data.current.timestamp !== lastTs) {
          cachedHistory = [...cachedHistory.slice(-29), data.current];
        }
        notifyChannel('metrics', { current: data.current, history: cachedHistory });
      }
    } else if (eventName === 'botStatus') {
      cachedBotStatus = data;
      notifyChannel('botStatus', data);
    } else if (eventName === 'vpnStatus') {
      cachedVpnStatus = data;
      notifyChannel('vpnStatus', data);
    } else if (eventName === 'youtubeState') {
      cachedYoutubeState = data;
      notifyChannel('youtubeState', data);
    }
  } catch {}
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  const delayMs = Math.min(15_000, 1000 * Math.pow(2, reconnectAttempt));
  reconnectAttempt = Math.min(reconnectAttempt + 1, 5);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    reconcileStream();
  }, delayMs);
}

function startFetchSse(token: string, channels: LiveChannel[], metricsIntervalMs: number, streamKey: string) {
  closeStream();
  activeStreamKey = streamKey;
  const controller = new AbortController();
  streamAbort = controller;

  const qs = new URLSearchParams();
  qs.set('channels', channels.join(','));
  if (channels.includes('metrics')) {
    qs.set('metricsIntervalMs', String(metricsIntervalMs));
  }

  (async () => {
    try {
      const res = await fetch(`/api/events?${qs.toString()}`, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'text/event-stream'
        },
        signal: controller.signal,
        cache: 'no-store'
      });

      if (!res.ok || !res.body) {
        // Do not aggressively retry on 401/403
        if (res.status === 401 || res.status === 403) {
          activeStreamKey = null;
          return;
        }
        throw new Error(`SSE HTTP ${res.status}`);
      }

      reconnectAttempt = 0;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        // Support both \n\n and \r\n\r\n block separators
        buffer = buffer.replace(/\r\n/g, '\n');
        let sepIdx = buffer.indexOf('\n\n');
        while (sepIdx !== -1) {
          const block = buffer.slice(0, sepIdx);
          buffer = buffer.slice(sepIdx + 2);

          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of block.split('\n')) {
            if (!line || line.startsWith(':')) continue;
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trimStart());
            }
          }
          if (dataLines.length > 0) {
            handleSseEvent(eventName, dataLines.join('\n'));
          }
          sepIdx = buffer.indexOf('\n\n');
        }
      }

      if (!controller.signal.aborted && activeStreamKey === streamKey) {
        activeStreamKey = null;
        scheduleReconnect();
      }
    } catch {
      if (!controller.signal.aborted && activeStreamKey === streamKey) {
        activeStreamKey = null;
        scheduleReconnect();
      }
    }
  })();
}

function reconcileStream() {
  let desiredToken: string | null = null;
  const activeChannels = new Set<LiveChannel>();
  let minMetricsIntervalMs = 60_000;

  consumers.forEach((entry) => {
    if (!entry.paused && entry.token) {
      desiredToken = entry.token;
      activeChannels.add(entry.channel);
      if (entry.channel === 'metrics') {
        minMetricsIntervalMs = Math.min(minMetricsIntervalMs, entry.metricsIntervalMs);
      }
    }
  });

  if (!desiredToken || activeChannels.size === 0) {
    closeStream();
    if (!consumers.size) {
      activeToken = null;
      clearCachedState();
    }
    return;
  }

  if (activeToken && activeToken !== desiredToken) {
    closeStream();
    clearCachedState();
  }

  activeToken = desiredToken;
  const sortedChannels = Array.from(activeChannels).sort();
  const effectiveInterval = activeChannels.has('metrics')
    ? Math.max(2000, Math.min(minMetricsIntervalMs, 60_000))
    : 0;
  const streamKey = `${desiredToken}|${sortedChannels.join(',')}|${effectiveInterval}`;

  if (streamAbort && !streamAbort.signal.aborted && activeStreamKey === streamKey) {
    return;
  }

  startFetchSse(desiredToken, sortedChannels, effectiveInterval || 5000, streamKey);
}

export function subscribeLiveChannel<C extends LiveChannel>(
  channel: C,
  token: string | null | undefined,
  paused: boolean,
  listener: (data: LiveChannelMap[C]) => void,
  options?: LiveSubscribeOptions
): () => void {
  if (!token) {
    reconcileStream();
    return () => {};
  }

  const entry: ConsumerEntry<C> = {
    channel,
    token,
    paused,
    metricsIntervalMs: options?.metricsIntervalMs ? Math.max(2000, options.metricsIntervalMs) : 5000,
    listener
  };
  consumers.add(entry);

  if (!paused && activeToken === token) {
    if (channel === 'metrics' && cachedMetrics) {
      queueMicrotask(() => {
        if (consumers.has(entry) && cachedMetrics) {
          listener({ current: cachedMetrics, history: cachedHistory } as LiveChannelMap[C]);
        }
      });
    } else if (channel === 'botStatus' && cachedBotStatus) {
      queueMicrotask(() => {
        if (consumers.has(entry) && cachedBotStatus) {
          listener(cachedBotStatus as LiveChannelMap[C]);
        }
      });
    } else if (channel === 'vpnStatus' && cachedVpnStatus) {
      queueMicrotask(() => {
        if (consumers.has(entry) && cachedVpnStatus) {
          listener(cachedVpnStatus as LiveChannelMap[C]);
        }
      });
    } else if (channel === 'youtubeState' && cachedYoutubeState) {
      queueMicrotask(() => {
        if (consumers.has(entry) && cachedYoutubeState) {
          listener(cachedYoutubeState as LiveChannelMap[C]);
        }
      });
    }
  }

  reconcileStream();

  return () => {
    consumers.delete(entry);
    reconcileStream();
  };
}
