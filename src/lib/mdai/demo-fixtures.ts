import type { MarketSnapshot, Timeframe } from "./types";

export type SyntheticScenario = "bull" | "bear" | "balanced";

const intervalMs: Record<Timeframe, number> = {
  "5m": 5 * 60_000,
  "15m": 15 * 60_000,
  "1h": 60 * 60_000,
  "4h": 4 * 60 * 60_000,
  "1d": 24 * 60 * 60_000,
  "1w": 7 * 24 * 60 * 60_000,
};

/**
 * Deterministic fixtures for UI integration and engine regression tests.
 * These candles are synthetic and must never be represented as market prices.
 */
export function createSyntheticSnapshot(
  symbol: string,
  timeframe: Timeframe,
  scenario: SyntheticScenario,
  now = Date.now(),
): MarketSnapshot {
  const step = intervalMs[timeframe];
  const candles = Array.from({ length: 80 }, (_, index) => {
    const close = scenario === "bull"
      ? 100 + index * 0.5
      : scenario === "bear"
        ? 140 - index * 0.5
        : 110;
    const open = close - (scenario === "bear" ? -0.08 : 0.08);
    return {
      timestamp: now - (79 - index) * step,
      open,
      high: Math.max(open, close) + 0.2,
      low: Math.min(open, close) - 0.2,
      close,
      volume: 1000 + index * 7,
    };
  });

  return {
    symbol,
    timeframe,
    source: "SYNTHETIC",
    generatedAt: now,
    candles,
  };
}
