import type { DemoExecutionOrder } from "./demo-execution";

export interface DemoEquityPoint {
  orderId: string;
  timestamp: number;
  pnlUsd: number;
  equityUsd: number;
  drawdownUsd: number;
}

export interface DemoPerformanceReport {
  source: "SYNTHETIC_DEMO_LEDGER";
  startingCapitalUsd: number;
  endingEquityUsd: number;
  closedTrades: number;
  winningTrades: number;
  losingTrades: number;
  breakevenTrades: number;
  winRatePct: number | null;
  grossProfitUsd: number;
  grossLossUsd: number;
  netPnlUsd: number;
  returnPct: number;
  profitFactor: number | null;
  averageWinUsd: number | null;
  averageLossUsd: number | null;
  expectancyUsd: number | null;
  maxDrawdownUsd: number;
  maxDrawdownPct: number;
  equityCurve: DemoEquityPoint[];
  disclaimer: string;
}

/** Evaluates closed demo orders only; this is not live-market performance. */
export function evaluateDemoPerformance(
  orders: readonly DemoExecutionOrder[],
  startingCapitalUsd: number,
): DemoPerformanceReport {
  if (!Number.isFinite(startingCapitalUsd) || startingCapitalUsd <= 0) {
    throw new Error("Starting simulated capital must be a positive finite number.");
  }

  const closed = orders
    .filter((order) => order.status === "CLOSED")
    .map((order, index) => {
      if (order.realizedPnlUsd === null || !Number.isFinite(order.realizedPnlUsd)) {
        throw new Error("Every closed demo order must have a finite realized P&L.");
      }
      if (!Number.isFinite(order.updatedAt)) {
        throw new Error("Closed demo orders must have a valid close timestamp.");
      }
      return { order, index, pnl: order.realizedPnlUsd };
    })
    .sort((a, b) => a.order.updatedAt - b.order.updatedAt || a.index - b.index);

  const winning = closed.filter((item) => item.pnl > 0);
  const losing = closed.filter((item) => item.pnl < 0);
  const breakeven = closed.filter((item) => item.pnl === 0);
  const grossProfitUsd = winning.reduce((sum, item) => sum + item.pnl, 0);
  const grossLossUsd = Math.abs(losing.reduce((sum, item) => sum + item.pnl, 0));
  const netPnlUsd = grossProfitUsd - grossLossUsd;
  const endingEquityUsd = startingCapitalUsd + netPnlUsd;

  let equityUsd = startingCapitalUsd;
  let peakEquityUsd = startingCapitalUsd;
  let maxDrawdownUsd = 0;
  let maxDrawdownPct = 0;
  const equityCurve: DemoEquityPoint[] = closed.map(({ order, pnl }) => {
    equityUsd += pnl;
    peakEquityUsd = Math.max(peakEquityUsd, equityUsd);
    const drawdownUsd = Math.max(0, peakEquityUsd - equityUsd);
    const drawdownPct = peakEquityUsd > 0 ? (drawdownUsd / peakEquityUsd) * 100 : 0;
    maxDrawdownUsd = Math.max(maxDrawdownUsd, drawdownUsd);
    maxDrawdownPct = Math.max(maxDrawdownPct, drawdownPct);
    return { orderId: order.id, timestamp: order.updatedAt, pnlUsd: pnl, equityUsd, drawdownUsd };
  });

  const closedTrades = closed.length;
  return {
    source: "SYNTHETIC_DEMO_LEDGER",
    startingCapitalUsd,
    endingEquityUsd,
    closedTrades,
    winningTrades: winning.length,
    losingTrades: losing.length,
    breakevenTrades: breakeven.length,
    winRatePct: closedTrades ? (winning.length / closedTrades) * 100 : null,
    grossProfitUsd,
    grossLossUsd,
    netPnlUsd,
    returnPct: (netPnlUsd / startingCapitalUsd) * 100,
    profitFactor: grossLossUsd > 0 ? grossProfitUsd / grossLossUsd : null,
    averageWinUsd: winning.length ? grossProfitUsd / winning.length : null,
    averageLossUsd: losing.length ? grossLossUsd / losing.length : null,
    expectancyUsd: closedTrades ? netPnlUsd / closedTrades : null,
    maxDrawdownUsd,
    maxDrawdownPct,
    equityCurve,
    disclaimer: "Synthetic demo results only. Not a forecast, investment recommendation, or live-market performance record.",
  };
}
