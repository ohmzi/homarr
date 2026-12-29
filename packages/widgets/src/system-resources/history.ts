import type { RouterOutputs } from "@homarr/api";
import type { SystemHealthMonitoring } from "@homarr/integrations";

import { reconcileSystemObservations } from "../common/system-observations";
import type { SystemObservations, SystemResults } from "../common/system-observations";
import type { DiskSample } from "./chart/disk-chart";

export type ChartItem = {
  /** Server time of the reading in milliseconds. */
  at: number;
  cpu: number | null;
  cpuCores: NonNullable<SystemHealthMonitoring["cpuCores"]>;
  memory: number | null;
  gpu: number | null;
  network: { up: number; down: number } | null;
  disks: DiskSample[];
};

export const toChartItem = (
  healthInfo: {
    cpuUtilization: number | null;
    cpuCores?: SystemHealthMonitoring["cpuCores"];
    memUsedInBytes: number | null;
    gpu: { processorUtilization: number | null }[];
    network: { up: number; down: number } | null;
    fileSystem?: DiskSample[];
  } | null,
  at = 0,
): ChartItem => {
  if (healthInfo === null) return { at, cpu: null, cpuCores: [], memory: null, gpu: null, network: null, disks: [] };
  const gpuSamples = healthInfo.gpu
    .map(({ processorUtilization }) => processorUtilization)
    .filter((value) => value !== null);
  let gpu = null;
  if (gpuSamples.length > 0) gpu = gpuSamples.reduce((sum, usage) => sum + usage, 0) / gpuSamples.length;
  return {
    at,
    cpu: healthInfo.cpuUtilization,
    cpuCores: (healthInfo.cpuCores ?? [])
      .filter((core) => Number.isFinite(core.utilization))
      .map((core) => ({ ...core, utilization: Math.min(100, Math.max(0, core.utilization)) })),
    memory: healthInfo.memUsedInBytes,
    gpu,
    network: healthInfo.network,
    disks: [
      ...new Map(
        (healthInfo.fileSystem ?? [])
          .filter((disk) => Number.isFinite(disk.percentage))
          .map((disk) => [disk.deviceName, disk] as const),
      ).values(),
    ],
  };
};

export const appendBoundedHistory = (history: ChartItem[], item: ChartItem, limit: number): ChartItem[] =>
  [...history, item].slice(-limit);

export const getNetworkHistory = (items: readonly ChartItem[]) => items.map((item) => item.network);

export type ServerSample =
  RouterOutputs["widget"]["healthMonitoring"]["getSystemHealthHistory"][number]["samples"][number];

/** The server notes a reading a few milliseconds before the page's copy of it is stamped. */
const SAME_READING_MS = 500;
/** Longer than the server's own 10 second sampling, so only a real silence breaks the line. */
const SILENCE_MS = 45_000;

/** Fills in what the page has not seen itself: the time before it opened, and while it was in the background. */
export const mergeServerHistory = (
  samples: readonly ServerSample[],
  live: readonly ChartItem[],
  windowMs: number,
): ChartItem[] => {
  const latest = live.at(-1);
  if (!latest) return [];
  const missed = samples
    .filter(({ at }) => at < latest.at && !live.some((item) => Math.abs(item.at - at) < SAME_READING_MS))
    .map(({ at, value }): ChartItem => ({ ...toChartItem(null, at), ...value }));
  const items = [...missed, ...live]
    .filter(({ at }) => at >= latest.at - windowMs)
    .toSorted((left, right) => left.at - right.at);

  return items.flatMap((item, index) => {
    const previous = items[index - 1];
    if (!previous || item.at - previous.at <= SILENCE_MS) return [item];
    return [toChartItem(null, (previous.at + item.at) / 2), item];
  });
};

/** Where each reading sits across the chart, 0 to 1, by its time. */
export const getPositions = (items: readonly ChartItem[]) => {
  const start = items[0]?.at ?? 0;
  const duration = (items.at(-1)?.at ?? start) - start;
  return items.map(({ at }) => (duration > 0 ? (at - start) / duration : 0));
};

export interface ResourceHistories {
  selectionKey: string;
  sources: SystemObservations<ChartItem>;
}

export function updateResourceHistories(
  previous: ResourceHistories,
  selectionKey: string,
  results: SystemResults | undefined,
  receivedAt: number,
  limit: number,
): ResourceHistories {
  const prior = selectionKey === previous.selectionKey ? previous.sources : {};
  const sources = reconcileSystemObservations(prior, results, receivedAt, (source, health, time) => {
    if (source?.current.healthInfo === null && health === null) return source.items;
    return appendBoundedHistory(source?.items ?? [], toChartItem(health, time), limit);
  });
  if (sources === previous.sources) return previous;
  return { selectionKey, sources };
}
