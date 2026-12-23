import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluateDemoPerformance } from "../src/lib/mdai/demo-performance";
import type { DemoExecutionOrder } from "../src/lib/mdai/demo-execution";

function closedOrder(id: string, pnl: number, updatedAt: number): DemoExecutionOrder {
  return {
    id, symbol: "BTC/USD", direction: "BUY", status: "CLOSED",
    notionalUsd: 100, estimatedRiskUsd: 1, quantity: 1, referencePrice: 100,
    entryPrice: 100, exitPrice: 100 + pnl, realizedPnlUsd: pnl,
    sourceDecisionId: "decision-" + id, source: "SYNTHETIC",
    createdAt: updatedAt - 10, updatedAt,
  };
}

test("calculates core metrics from closed synthetic demo trades", () => {
  const report = evaluateDemoPerformance([
    closedOrder("a", 20, 1),
    closedOrder("b", -10, 2),
    closedOrder("c", 0, 3),
    closedOrder("d", 30, 4),
  ], 1000);
  assert.equal(report.closedTrades, 4);
  assert.equal(report.winningTrades, 2);
  assert.equal(report.losingTrades, 1);
  assert.equal(report.breakevenTrades, 1);
  assert.equal(report.winRatePct, 50);
  assert.equal(report.grossProfitUsd, 50);
  assert.equal(report.grossLossUsd, 10);
  assert.equal(report.netPnlUsd, 40);
  assert.equal(report.endingEquityUsd, 1040);
  assert.equal(report.profitFactor, 5);
  assert.equal(report.expectancyUsd, 10);
  assert.equal(report.returnPct, 4);
});

test("calculates maximum drawdown from chronological equity changes", () => {
  const report = evaluateDemoPerformance([
    closedOrder("profit", 50, 10),
    closedOrder("loss-one", -20, 20),
    closedOrder("loss-two", -40, 30),
    closedOrder("recovery", 25, 40),
  ], 1000);
  assert.equal(report.maxDrawdownUsd, 60);
  assert.equal(report.equityCurve[2].drawdownUsd, 60);
  assert.equal(report.equityCurve[3].drawdownUsd, 35);
});

test("ignores pending, filled, and cancelled orders", () => {
  const base = closedOrder("closed", 5, 10);
  const otherStatuses = ["PENDING", "FILLED", "CANCELLED"] as const;
  const orders = otherStatuses.map((status, index) => ({
    ...base, id: status, status, realizedPnlUsd: null, updatedAt: 20 + index,
  })) as DemoExecutionOrder[];
  const report = evaluateDemoPerformance([base, ...orders], 500);
  assert.equal(report.closedTrades, 1);
  assert.equal(report.netPnlUsd, 5);
});

test("returns null ratios when there are no closed trades or no losing trades", () => {
  const empty = evaluateDemoPerformance([], 1000);
  assert.equal(empty.closedTrades, 0);
  assert.equal(empty.winRatePct, null);
  assert.equal(empty.profitFactor, null);
  assert.equal(empty.expectancyUsd, null);

  const winnersOnly = evaluateDemoPerformance([closedOrder("win", 10, 1)], 1000);
  assert.equal(winnersOnly.profitFactor, null);
  assert.equal(winnersOnly.averageLossUsd, null);
});

test("rejects invalid starting capital and malformed closed trades", () => {
  assert.throws(() => evaluateDemoPerformance([], 0), /positive finite/);
  const malformed = { ...closedOrder("bad", 1, 1), realizedPnlUsd: null };
  assert.throws(() => evaluateDemoPerformance([malformed], 1000), /finite realized P&L/);
});

test("marks the report as synthetic demo-only", () => {
  const report = evaluateDemoPerformance([closedOrder("demo", 1, 1)], 100);
  assert.equal(report.source, "SYNTHETIC_DEMO_LEDGER");
  assert.match(report.disclaimer, /Synthetic demo results only/);
});
