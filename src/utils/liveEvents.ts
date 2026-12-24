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

interface ConsumerEntry<C extends LiveChannel = LiveChannel> {
  channel: C;
  token: string;
  paused: boolean;
  listener: (data: LiveChannelMap[C]) => void;
}

const consumers = new Set<ConsumerEntry<any>>();
let eventSource: EventSource | null = null;
let activeToken: string | null = null;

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
  if (eventSource) {
    try {
      eventSource.close();
    } catch {}
    eventSource = null;
  }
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

function reconcileStream() {
  let desiredToken: string | null = null;
  consumers.forEach((entry) => {
    if (!entry.paused && entry.token) {
      desiredToken = entry.token;
    }
  });

  if (!desiredToken) {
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
  if (eventSource && eventSource.readyState !== EventSource.CLOSED) {
    return;
  }

  closeStream();
  const es = new EventSource(`/api/events?token=${encodeURIComponent(desiredToken)}`);
  eventSource = es;

  es.addEventListener('snapshot', (ev: MessageEvent) => {
    try {
      const data = JSON.parse(ev.data);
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
    } catch {}
  });

  es.addEventListener('metrics', (ev: MessageEvent) => {
    try {
      const data = JSON.parse(ev.data);
      if (data?.current) {
        cachedMetrics = data.current;
        const lastTs = cachedHistory.length > 0 ? cachedHistory[cachedHistory.length - 1].timestamp : 0;
        if (data.current.timestamp !== lastTs) {
          cachedHistory = [...cachedHistory.slice(-29), data.current];
        }
        notifyChannel('metrics', { current: data.current, history: cachedHistory });
      }
    } catch {}
  });

  es.addEventListener('botStatus', (ev: MessageEvent) => {
    try {
      const data = JSON.parse(ev.data);
      cachedBotStatus = data;
      notifyChannel('botStatus', data);
    } catch {}
  });

  es.addEventListener('vpnStatus', (ev: MessageEvent) => {
    try {
      const data = JSON.parse(ev.data);
      cachedVpnStatus = data;
      notifyChannel('vpnStatus', data);
    } catch {}
  });

  es.addEventListener('youtubeState', (ev: MessageEvent) => {
    try {
      const data = JSON.parse(ev.data);
      cachedYoutubeState = data;
      notifyChannel('youtubeState', data);
    } catch {}
  });
}

export function subscribeLiveChannel<C extends LiveChannel>(
  channel: C,
  token: string | null | undefined,
  paused: boolean,
  listener: (data: LiveChannelMap[C]) => void
): () => void {
  if (!token) {
    reconcileStream();
    return () => {};
  }

  const entry: ConsumerEntry<C> = {
    channel,
    token,
    paused,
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
