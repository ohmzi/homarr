import type { IntegrationKindByCategory } from "@homarr/definitions";
import { createIntegrationAsync } from "@homarr/integrations/factory";
import type { ProxmoxClusterInfo, SystemHealthMonitoring } from "@homarr/integrations/types";

import { createIntegrationRequestHandler } from "./lib/integration-request-handler";
import { createBackgroundSampler, createSampleHistory } from "./lib/sample-history";

export { RequestHandlerOverloadedError, SampleRefreshError } from "./lib/request-handler";

export const getHealthSampleOrder = () => performance.timeOrigin + performance.now();
export const systemHealthCacheTtlMs = 10_000;

/** The readings the resource charts draw. Cores and disks are left out: they would make the history many times larger. */
export interface SystemHistoryReading {
  cpu: number | null;
  memory: number | null;
  gpu: number | null;
  network: SystemHealthMonitoring["network"];
}

const systemHistory = createSampleHistory<SystemHistoryReading>({ retentionMs: 10 * 60_000 });

const toHistoryReading = (health: SystemHealthMonitoring): SystemHistoryReading => {
  const gpus = health.gpu.flatMap(({ processorUtilization }) => processorUtilization ?? []);
  return {
    cpu: health.cpuUtilization,
    memory: health.memUsedInBytes,
    gpu: gpus.length > 0 ? gpus.reduce((sum, usage) => sum + usage, 0) / gpus.length : null,
    network: health.network,
  };
};

export const systemInfoRequestHandler = createIntegrationRequestHandler<
  SystemHealthMonitoring,
  Exclude<IntegrationKindByCategory<"healthMonitoring">, "proxmox" | "coolify" | "beszel" | "patchmon" | "wud">,
  Record<string, never>
>({
  cacheNamespace: "health-monitoring:system-info",
  cacheVersion: "ordered-samples-v3",
  cacheTtlMs: systemHealthCacheTtlMs,
  getSampleOrder: getHealthSampleOrder,
  async requestAsync(integration, _input) {
    try {
      const integrationInstance = await createIntegrationAsync(integration);
      const health = await integrationInstance.getSystemInfoAsync();
      systemHistory.record(integration.id, toHistoryReading(health));
      return health;
    } catch (error) {
      systemHistory.record(integration.id, null);
      throw error;
    }
  },
});

type SystemInfoIntegration = Parameters<typeof systemInfoRequestHandler.handler>[0];

const SAMPLE_INTERVAL_MS = 10_000;

const systemSampler = createBackgroundSampler<SystemInfoIntegration>({
  // A reading a viewer just asked for is reused, so an open board causes no extra requests.
  sampleAsync: async (integration) =>
    await systemInfoRequestHandler.handler(integration, {}).getDataAsync({ maxAgeMs: SAMPLE_INTERVAL_MS }),
  intervalMs: SAMPLE_INTERVAL_MS,
  idleMs: 24 * 60 * 60_000,
  maxFailingMs: 5 * 60_000,
});

/** The last ten minutes of readings. Asking for them keeps them being collected for a day. */
export const getSystemHistory = (integration: SystemInfoIntegration) => {
  systemSampler.keepAlive(integration.id, integration);
  return systemHistory.get(integration.id);
};

export const clusterInfoRequestHandler = createIntegrationRequestHandler<
  ProxmoxClusterInfo,
  "proxmox" | "mock",
  Record<string, never>
>({
  cacheNamespace: "health-monitoring:cluster-info",
  cacheVersion: "nullable-metrics-v1",
  async requestAsync(integration, _input) {
    const integrationInstance = await createIntegrationAsync(integration);
    return await integrationInstance.getClusterInfoAsync();
  },
});
