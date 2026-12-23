import type { EntryAssessment, MarketAnalysis, TradeDirection } from "./types";

export function assessEntry(market: MarketAnalysis): EntryAssessment {
  const reasons: string[] = [];
  const blockers: string[] = [];
  if (market.regime === "INSUFFICIENT_DATA" || market.lastClose === null) {
    return {
      status: "WAIT", direction: "WAIT", score: 0, confidence: 0,
      reasons: ["Market data is insufficient or invalid."],
      blockers: [...market.warnings, "Insufficient data blocks qualification."],
    };
  }

  let score = 0;
  let direction: TradeDirection = "WAIT";
  if (market.trend === "BULLISH") {
    direction = "BUY"; score += 35; reasons.push("Trend components are aligned bullish.");
  } else if (market.trend === "BEARISH") {
    direction = "SELL"; score += 35; reasons.push("Trend components are aligned bearish.");
  } else {
    blockers.push("No directional trend agreement.");
  }

  const momentum = market.momentumPct ?? 0;
  if (direction === "BUY" && momentum > 0.15) {
    score += 25; reasons.push("Positive momentum exceeds the simulation threshold.");
  } else if (direction === "SELL" && momentum < -0.15) {
    score += 25; reasons.push("Negative momentum exceeds the simulation threshold.");
  } else {
    blockers.push("Momentum confirmation is missing.");
  }

  if (market.volatility === "NORMAL") {
    score += 20; reasons.push("Volatility is within the configured simulation band.");
  } else if (market.volatility === "LOW") {
    score += 10; reasons.push("Volatility is low; reduced qualification credit applied.");
  } else {
    blockers.push("High or unknown volatility blocks qualification.");
  }

  if (market.sampleSize >= 60) {
    score += 20; reasons.push("Sample depth meets the preferred fixture size.");
  } else if (market.sampleSize >= 30) {
    score += 10; reasons.push("Minimum sample depth is met.");
  } else {
    blockers.push("Sample depth is below the minimum.");
  }

  score = Math.min(100, score);
  const confidence = score;
  const qualified = direction !== "WAIT" && score >= 70 && blockers.length === 0;
  return {
    status: qualified ? "ELIGIBLE" : "WAIT",
    direction: qualified ? direction : "WAIT",
    score, confidence, reasons, blockers,
  };
}
