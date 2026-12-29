import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { createBackgroundSampler, createSampleHistory } from "./sample-history";

beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => vi.useRealTimers());

describe("createSampleHistory", () => {
  test("returns samples in order and drops those older than the retention", () => {
    const history = createSampleHistory<number>({ retentionMs: 10_000 });
    history.record("a", 1);
    vi.advanceTimersByTime(6_000);
    history.record("a", 2);
    vi.advanceTimersByTime(6_000);

    expect(history.get("a")).toEqual([{ at: 1_006_000, value: 2 }]);
  });

  test("keeps sources apart and failures as gaps", () => {
    const history = createSampleHistory<number>({ retentionMs: 10_000 });
    history.record("a", 1);
    history.record("b", null);

    expect(history.get("a").map(({ value }) => value)).toEqual([1]);
    expect(history.get("b").map(({ value }) => value)).toEqual([null]);
    expect(history.get("unknown")).toEqual([]);
  });
});

describe("createBackgroundSampler", () => {
  const options = { intervalMs: 10_000, idleMs: 60_000, maxFailingMs: 30_000 };

  test("samples until nobody has asked for the source for the idle time", async () => {
    const sample = vi.fn().mockResolvedValue(undefined);
    const sampler = createBackgroundSampler({ ...options, sampleAsync: sample });
    sampler.keepAlive("a", "source");
    await vi.advanceTimersByTimeAsync(50_000);
    expect(sample).toHaveBeenCalledTimes(5);

    sampler.keepAlive("a", "source");
    await vi.advanceTimersByTimeAsync(300_000);
    expect(sample.mock.calls.length).toBeLessThanOrEqual(11);
    expect(vi.getTimerCount()).toBe(0);
  });

  test("uses the newest source and runs one timer per id", async () => {
    const sample = vi.fn().mockResolvedValue(undefined);
    const sampler = createBackgroundSampler<string>({ ...options, sampleAsync: sample });
    sampler.keepAlive("a", "old");
    sampler.keepAlive("a", "new");
    await vi.advanceTimersByTimeAsync(10_000);

    expect(sample.mock.calls).toEqual([["new"]]);
  });

  test("stops asking a source that keeps failing, and starts again on the next view", async () => {
    const sample = vi.fn().mockRejectedValue(new Error("down"));
    const sampler = createBackgroundSampler({ ...options, sampleAsync: sample });
    sampler.keepAlive("a", "source");
    await vi.advanceTimersByTimeAsync(55_000);
    const calls = sample.mock.calls.length;
    expect(calls).toBeLessThanOrEqual(4);
    expect(vi.getTimerCount()).toBe(0);

    sampler.keepAlive("a", "source");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sample).toHaveBeenCalledTimes(calls + 1);
  });

  test("does not start a second reading while one is still running", async () => {
    const sample = vi.fn().mockReturnValue(new Promise(() => undefined));
    const sampler = createBackgroundSampler({ ...options, sampleAsync: sample });
    sampler.keepAlive("a", "source");
    await vi.advanceTimersByTimeAsync(40_000);

    expect(sample).toHaveBeenCalledTimes(1);
  });
});
