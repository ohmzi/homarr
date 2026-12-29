export interface HistorySample<TValue> {
  /** Server time in milliseconds. */
  at: number;
  /** `null` when the source could not be read, so charts can show a gap. */
  value: TValue | null;
}

/** Recent readings per source, in memory only: a restart starts over. */
export const createSampleHistory = <TValue>({ retentionMs }: { retentionMs: number }) => {
  const sources = new Map<string, HistorySample<TValue>[]>();

  const get = (id: string) => {
    const since = Date.now() - retentionMs;
    return (sources.get(id) ?? []).filter((sample) => sample.at >= since);
  };

  return {
    get,
    record: (id: string, value: TValue | null) => {
      sources.set(id, [...get(id), { at: Date.now(), value }]);
    },
  };
};

interface BackgroundSamplerOptions<TSource> {
  sampleAsync: (source: TSource) => Promise<unknown>;
  intervalMs: number;
  /** Sampling ends when nobody has asked for the source for this long. */
  idleMs: number;
  /** Sampling ends when the source has not answered for this long; the next view starts it again. */
  maxFailingMs: number;
}

/** Keeps reading a source after its last viewer left, so the next one finds a history instead of an empty chart. */
export const createBackgroundSampler = <TSource>(options: BackgroundSamplerOptions<TSource>) => {
  const active = new Map<
    string,
    { source: TSource; until: number; answeredAt: number; isReading: boolean; timer: ReturnType<typeof setInterval> }
  >();

  const stop = (id: string) => {
    clearInterval(active.get(id)?.timer);
    active.delete(id);
  };

  const tickAsync = async (id: string) => {
    const entry = active.get(id);
    if (!entry || entry.isReading) return;
    if (Date.now() > entry.until) {
      stop(id);
      return;
    }
    entry.isReading = true;
    try {
      await options.sampleAsync(entry.source);
      entry.answeredAt = Date.now();
    } catch {
      if (Date.now() - entry.answeredAt >= options.maxFailingMs) stop(id);
    } finally {
      entry.isReading = false;
    }
  };

  return {
    keepAlive: (id: string, source: TSource) => {
      const until = Date.now() + options.idleMs;
      const entry = active.get(id);
      if (entry) {
        entry.source = source;
        entry.until = until;
        return;
      }
      const timer = setInterval(() => void tickAsync(id), options.intervalMs);
      timer.unref?.();
      active.set(id, { source, until, answeredAt: Date.now(), isReading: false, timer });
    },
  };
};
