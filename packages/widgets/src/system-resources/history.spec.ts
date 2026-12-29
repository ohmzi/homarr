import { describe, expect, test } from "vitest";

import { getCompactChartBudget, getVisibleSystemCharts } from "./component";
import { appendBoundedHistory, getNetworkHistory, getPositions, mergeServerHistory, toChartItem } from "./history";
import type { ServerSample } from "./history";

describe("system resource history", () => {
  test("averages all GPU values", () => {
    expect(
      toChartItem({
        cpuUtilization: 10,
        memUsedInBytes: 20,
        gpu: [{ processorUtilization: 20 }, { processorUtilization: 60 }],
        network: null,
      }).gpu,
    ).toBe(40);
  });

  test("keeps a bounded rolling history", () => {
    const item = toChartItem({ cpuUtilization: 1, memUsedInBytes: 2, gpu: [], network: null });
    expect(appendBoundedHistory([item, item], item, 2)).toHaveLength(2);
  });

  test("preserves gaps for unavailable network samples", () => {
    const missing = toChartItem({ cpuUtilization: 1, memUsedInBytes: 2, gpu: [], network: null });
    const available = toChartItem({
      cpuUtilization: 1,
      memUsedInBytes: 2,
      gpu: [],
      network: { up: 12, down: 34 },
    });

    expect(getNetworkHistory([missing, available, missing])).toEqual([null, { up: 12, down: 34 }, null]);
  });

  test("limits compact charts to the available height", () => {
    expect(getCompactChartBudget(100)).toBe(1);
    expect(getCompactChartBudget(200)).toBe(2);
    expect(getCompactChartBudget(300)).toBe(4);
  });

  test("advanced mode exposes every available chart regardless of compact configuration", () => {
    expect(
      getVisibleSystemCharts({
        configuredCharts: ["cpu"],
        hasGpu: true,
        hasNetwork: true,
        height: 100,
        isAdvanced: true,
      }),
    ).toEqual(["cpu", "memory", "gpu", "network"]);
  });

  test("advanced mode omits charts whose data is unavailable", () => {
    expect(
      getVisibleSystemCharts({
        configuredCharts: ["gpu", "network"],
        hasGpu: false,
        hasNetwork: false,
        height: 300,
        isAdvanced: true,
      }),
    ).toEqual(["cpu", "memory"]);
  });
});

describe("server history", () => {
  const live = (at: number, cpu: number) => ({
    ...toChartItem({ cpuUtilization: cpu, memUsedInBytes: 2, gpu: [], network: null }),
    at,
  });
  const recorded = (at: number, cpu: number | null): ServerSample => ({
    at,
    value: cpu === null ? null : { cpu, memory: 2, gpu: null, network: null },
  });
  const cpus = (items: { cpu: number | null }[]) => items.map((item) => item.cpu);

  test("draws a line from the first reading on", () => {
    const items = mergeServerHistory([recorded(1_000, 10), recorded(3_000, 20)], [live(5_000, 30)], 60_000);
    expect(cpus(items)).toEqual([10, 20, 30]);
  });

  test("does not repeat a reading that both sides hold, and fills what the page missed", () => {
    const items = mergeServerHistory(
      [recorded(1_000, 10), recorded(3_000, 20), recorded(5_000, 30)],
      [live(1_004, 10), live(5_004, 30)],
      60_000,
    );
    expect(items.map((item) => item.at)).toEqual([1_004, 3_000, 5_004]);
  });

  test("ends at the page's own latest reading and starts at the window", () => {
    const items = mergeServerHistory(
      [recorded(1_000, 1), recorded(50_000, 2), recorded(70_000, 3)],
      [live(65_000, 9)],
      60_000,
    );
    expect(cpus(items)).toEqual([2, 9]);
  });

  test("shows failures and long silences as gaps", () => {
    const failed = mergeServerHistory([recorded(1_000, 1), recorded(3_000, null)], [live(5_000, 9)], 60_000);
    expect(cpus(failed)).toEqual([1, null, 9]);
    const silent = mergeServerHistory([recorded(1_000, 1)], [live(100_000, 9)], 600_000);
    expect(cpus(silent)).toEqual([1, null, 9]);
  });

  test("places readings by their time", () => {
    expect(getPositions([live(0, 1), live(8_000, 1), live(10_000, 1)])).toEqual([0, 0.8, 1]);
    expect(getPositions([live(5, 1)])).toEqual([0]);
  });
});
