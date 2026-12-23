import assert from "node:assert/strict";
import { test } from "node:test";
import {
  appendDecisionEvent,
  cancelDemoOrder,
  closeDemoOrder,
  createDemoOrder,
  emptyDemoLedger,
  fillDemoOrder,
  getDemoLedgerSummary,
} from "../src/lib/mdai/index";
import { createSyntheticSnapshot } from "../src/lib/mdai/demo-fixtures";
import type { RiskPolicy } from "../src/lib/mdai/index";

const policy: RiskPolicy = {
  capitalUsd: 10_000, maxRiskPct: 1, maxConcurrentOrders: 3,
  activeOrderCount: 0, maxNotionalUsd: 5_000,
};
function create(direction: "BUY" | "SELL" = "BUY") {
  const snapshot = createSyntheticSnapshot("BTC/USD", "1h", direction === "BUY" ? "bull" : "bear", 1_800_000_000_000);
  const state = createDemoOrder(emptyDemoLedger(), {
    snapshot, riskPolicy: policy,
    proposal: { symbol: "BTC/USD", direction, notionalUsd: 250, stopDistancePct: 1 },
    now: 1000, id: "order-1",
  });
  return { snapshot, result: state };
}

test("creates a pending order only after MDAI and risk approval", () => {
  const { result } = create();
  assert.equal(result.accepted, true);
  assert.equal(result.order?.status, "PENDING");
  assert.equal(result.order?.source, "SYNTHETIC");
  assert.equal(result.decision?.executionAllowed, false);
  assert.equal(result.state.events.at(-1)?.type, "ORDER_CREATED");
});

test("rejects symbol mismatch and risk-budget violations without creating orders", () => {
  const snapshot = createSyntheticSnapshot("BTC/USD", "1h", "bull", 1_800_000_000_000);
  const mismatch = createDemoOrder(emptyDemoLedger(), {
    snapshot, riskPolicy: policy,
    proposal: { symbol: "ETH/USD", direction: "BUY", notionalUsd: 250, stopDistancePct: 1 }, now: 1001,
  });
  assert.equal(mismatch.accepted, false);
  assert.equal(mismatch.state.orders.length, 0);
  const risk = createDemoOrder(emptyDemoLedger(), {
    snapshot, riskPolicy: policy,
    proposal: { symbol: "BTC/USD", direction: "BUY", notionalUsd: 5000, stopDistancePct: 5 }, now: 1002,
  });
  assert.equal(risk.accepted, false);
  assert.equal(risk.state.orders.length, 0);
  assert.equal(risk.state.events.at(-1)?.type, "ORDER_REJECTED");
});

test("fills a pending order at an explicit synthetic price", () => {
  const { result } = create();
  const filled = fillDemoOrder(result.state, "order-1", 100, 1003);
  assert.equal(filled.accepted, true);
  assert.equal(filled.order?.status, "FILLED");
  assert.equal(filled.order?.quantity, 2.5);
  assert.equal(filled.state.events.at(-1)?.type, "ORDER_FILLED");
});

test("cancels pending orders and rejects invalid state transitions", () => {
  const { result } = create();
  const cancelled = cancelDemoOrder(result.state, "order-1", 1004);
  assert.equal(cancelled.order?.status, "CANCELLED");
  const invalidFill = fillDemoOrder(cancelled.state, "order-1", 100, 1005);
  assert.equal(invalidFill.accepted, false);
  assert.equal(invalidFill.state.orders[0].status, "CANCELLED");
  assert.equal(invalidFill.state.events.at(-1)?.type, "ORDER_REJECTED");
  const invalidCancel = cancelDemoOrder(invalidFill.state, "order-1", 1006);
  assert.equal(invalidCancel.accepted, false);
});

test("closes a filled BUY order and calculates realized synthetic P&L", () => {
  const { result } = create();
  const filled = fillDemoOrder(result.state, "order-1", 100, 1007);
  const closed = closeDemoOrder(filled.state, "order-1", 110, 1008);
  assert.equal(closed.accepted, true);
  assert.equal(closed.order?.status, "CLOSED");
  assert.equal(closed.order?.realizedPnlUsd, 25);
  assert.equal(getDemoLedgerSummary(closed.state).realizedPnlUsd, 25);
});

test("calculates short-side P&L and rejects close before fill", () => {
  const { result } = create("SELL");
  const invalidClose = closeDemoOrder(result.state, "order-1", 90, 1009);
  assert.equal(invalidClose.accepted, false);
  const filled = fillDemoOrder(result.state, "order-1", 100, 1010);
  const closed = closeDemoOrder(filled.state, "order-1", 90, 1011);
  assert.equal(closed.order?.realizedPnlUsd, 25);
});

test("rejects non-synthetic snapshots and invalid synthetic prices", () => {
  const snapshot = createSyntheticSnapshot("BTC/USD", "1h", "bull", 1_800_000_000_000);
  const historical = { ...snapshot, source: "HISTORICAL_FIXTURE" as const };
  const rejected = createDemoOrder(emptyDemoLedger(), {
    snapshot: historical, riskPolicy: policy,
    proposal: { symbol: "BTC/USD", direction: "BUY", notionalUsd: 250, stopDistancePct: 1 }, now: 1012,
  });
  assert.equal(rejected.accepted, false);
  const { result } = create();
  assert.equal(fillDemoOrder(result.state, "order-1", Number.NaN, 1013).accepted, false);
});

test("decision log is append-only and ignores duplicate event identifiers", () => {
  const original = [{ id: "evt-1", type: "ORDER_CREATED" as const, timestamp: 1, decisionId: "d1", message: "created" }];
  const next = appendDecisionEvent(original, { id: "evt-2", type: "ORDER_FILLED", timestamp: 2, decisionId: "d1", message: "filled" });
  const duplicate = appendDecisionEvent(next, { id: "evt-2", type: "ORDER_CLOSED", timestamp: 3, decisionId: "d1", message: "closed" });
  assert.equal(original.length, 1);
  assert.equal(next.length, 2);
  assert.equal(duplicate.length, 2);
  assert.equal(original[0].message, "created");
});

test("active pending and filled orders consume the configured demo capacity", () => {
  const snapshot = createSyntheticSnapshot("BTC/USD", "1h", "bull", 1_800_000_000_000);
  const singleSlot = { ...policy, maxConcurrentOrders: 1 };
  const first = createDemoOrder(emptyDemoLedger(), {
    snapshot, riskPolicy: singleSlot,
    proposal: { symbol: "BTC/USD", direction: "BUY", notionalUsd: 250, stopDistancePct: 1 },
    now: 1014, id: "capacity-1",
  });
  assert.equal(first.accepted, true);
  const second = createDemoOrder(first.state, {
    snapshot, riskPolicy: singleSlot,
    proposal: { symbol: "BTC/USD", direction: "BUY", notionalUsd: 250, stopDistancePct: 1 },
    now: 1015, id: "capacity-2",
  });
  assert.equal(second.accepted, false);
  assert.equal(second.state.orders.length, 1);
});

test("created order retains its own synthetic reference price and audit events", () => {
  const { result } = create();
  const order = result.order!;
  assert.equal(order.referencePrice, order.notionalUsd / order.quantity);
  const filled = fillDemoOrder(result.state, order.id, order.referencePrice, 1016);
  assert.equal(filled.order?.entryPrice, order.referencePrice);
  assert.deepEqual(filled.state.events.map(event => event.type), ["ORDER_CREATED", "ORDER_FILLED"]);
});
