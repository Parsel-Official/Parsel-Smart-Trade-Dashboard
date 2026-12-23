import type { Candle, MarketAnalysis, MarketSnapshot } from "./types";

const MIN_CANDLES = 30;

function average(values: number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function isValidCandle(candle: Candle): boolean {
  return Number.isFinite(candle.timestamp)
    && Number.isFinite(candle.open) && candle.open > 0
    && Number.isFinite(candle.high) && candle.high > 0
    && Number.isFinite(candle.low) && candle.low > 0
    && Number.isFinite(candle.close) && candle.close > 0
    && candle.high >= Math.max(candle.open, candle.close, candle.low)
    && candle.low <= Math.min(candle.open, candle.close, candle.high)
    && (candle.volume === undefined || (Number.isFinite(candle.volume) && candle.volume >= 0));
}

export function validateSnapshot(snapshot: MarketSnapshot): string[] {
  const errors: string[] = [];
  if (!snapshot.symbol.trim()) errors.push("Symbol is required.");
  if (!snapshot.candles.length) errors.push("No candle data supplied.");
  if (snapshot.candles.some((candle) => !isValidCandle(candle))) {
    errors.push("One or more candles contain invalid OHLCV values.");
  }
  for (let index = 1; index < snapshot.candles.length; index += 1) {
    if (snapshot.candles[index].timestamp <= snapshot.candles[index - 1].timestamp) {
      errors.push("Candle timestamps must be strictly increasing.");
      break;
    }
  }
  if (!Number.isFinite(snapshot.generatedAt) || snapshot.generatedAt <= 0) {
    errors.push("Snapshot generatedAt must be a positive timestamp.");
  }
  if (snapshot.source !== "SYNTHETIC" && snapshot.source !== "HISTORICAL_FIXTURE") {
    errors.push("Unsupported data source.");
  }
  return errors;
}

export function analyzeMarket(snapshot: MarketSnapshot): MarketAnalysis {
  const warnings = validateSnapshot(snapshot);
  const candles = snapshot.candles;
  if (warnings.length || candles.length < MIN_CANDLES) {
    if (!warnings.length) warnings.push(`At least ${MIN_CANDLES} candles are required.`);
    return {
      symbol: snapshot.symbol, timeframe: snapshot.timeframe,
      regime: "INSUFFICIENT_DATA", trend: "NEUTRAL", volatility: "UNKNOWN",
      lastClose: candles.at(-1)?.close ?? null,
      fastAverage: null, slowAverage: null, momentumPct: null,
      averageRangePct: null, sampleSize: candles.length, warnings,
    };
  }

  const closes = candles.map((candle) => candle.close);
  const fastAverage = average(closes.slice(-7));
  const slowAverage = average(closes.slice(-25));
  const lastClose = closes.at(-1)!;
  const priorClose = closes.at(-6)!;
  const momentumPct = ((lastClose - priorClose) / priorClose) * 100;
  const averageRangePct = average(candles.slice(-20).map(
    (candle) => ((candle.high - candle.low) / candle.close) * 100,
  ));
  const spreadPct = ((fastAverage - slowAverage) / slowAverage) * 100;

  const trend = spreadPct > 0.12 && momentumPct > 0.05
    ? "BULLISH" : spreadPct < -0.12 && momentumPct < -0.05 ? "BEARISH" : "NEUTRAL";
  const volatility = averageRangePct > 1.8 ? "HIGH" : averageRangePct < 0.35 ? "LOW" : "NORMAL";
  const regime = volatility === "HIGH" ? "VOLATILE" : trend === "NEUTRAL" ? "RANGING" : "TRENDING";

  return {
    symbol: snapshot.symbol, timeframe: snapshot.timeframe, regime, trend, volatility,
    lastClose, fastAverage, slowAverage, momentumPct, averageRangePct,
    sampleSize: candles.length, warnings,
  };
}
