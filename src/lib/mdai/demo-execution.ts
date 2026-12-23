import { evaluateDecision } from "./decision-engine";
import { assessRisk } from "./risk-engine";
import type { AnalysisResult, DemoOrderRequest, MarketSnapshot, RiskPolicy } from "./types";
import { appendDecisionEvent } from "./decision-log";
import type { DecisionEvent } from "./types";

export type DemoOrderStatus = "PENDING" | "FILLED" | "CANCELLED" | "CLOSED";
export interface DemoExecutionOrder {
  id: string; symbol: string; direction: "BUY" | "SELL"; status: DemoOrderStatus;
  notionalUsd: number; estimatedRiskUsd: number; quantity: number; referencePrice: number;
  entryPrice: number | null; exitPrice: number | null; realizedPnlUsd: number | null;
  sourceDecisionId: string; source: "SYNTHETIC"; createdAt: number; updatedAt: number;
}
export interface DemoLedgerState { orders: DemoExecutionOrder[]; events: DecisionEvent[]; }
export interface CreateDemoOrderInput {
  snapshot: MarketSnapshot; riskPolicy: RiskPolicy; proposal: DemoOrderRequest;
  now?: number; id?: string;
}
export interface DemoOperationResult {
  state: DemoLedgerState; accepted: boolean; error?: string;
  decision?: AnalysisResult; order?: DemoExecutionOrder;
}
export const emptyDemoLedger = (): DemoLedgerState => ({ orders: [], events: [] });

function record(state: DemoLedgerState, type: DecisionEvent["type"], decisionId: string,
  message: string, now: number, metadata?: Record<string, string | number | boolean>): DemoLedgerState {
  return { ...state, events: appendDecisionEvent(state.events, { type, decisionId, message, timestamp: now, metadata }) };
}
function reject(state: DemoLedgerState, decisionId: string, message: string, now: number,
  metadata?: Record<string, string | number | boolean>): DemoOperationResult {
  return { state: record(state, "ORDER_REJECTED", decisionId, message, now, metadata), accepted: false, error: message };
}

/** Revalidates MDAI and risk policy before creating a pending synthetic order. */
export function createDemoOrder(state: DemoLedgerState, input: CreateDemoOrderInput): DemoOperationResult {
  const now = input.now ?? Date.now();
  const requestId = "demo-decision-" + now.toString(36);
  if (!Number.isFinite(now)) return reject(state, requestId, "Invalid operation timestamp.", Date.now());
  if (input.snapshot.source !== "SYNTHETIC") return reject(state, requestId, "Demo execution accepts SYNTHETIC snapshots only.", now);
  const last = input.snapshot.candles[input.snapshot.candles.length - 1];
  if (!last || !Number.isFinite(last.close) || last.close <= 0)
    return reject(state, requestId, "A positive synthetic reference price is required.", now);
  const activeCount = state.orders.filter(o => o.status === "PENDING" || o.status === "FILLED").length;
  const riskPolicy = { ...input.riskPolicy, activeOrderCount: activeCount };
  const decision = evaluateDecision({ snapshot: input.snapshot, riskPolicy, proposedOrder: input.proposal, requestId, now });
  if (decision.executionAllowed !== false)
    return reject(state, requestId, "Safety invariant failed: real execution must remain disabled.", now);
  const risk = assessRisk(riskPolicy, input.proposal);
  if (decision.status !== "ELIGIBLE" || decision.direction !== input.proposal.direction || !risk.allowed) {
    const reason = decision.reasons.filter(r => r.severity === "BLOCKER").map(r => r.message).join("; ")
      || risk.reasons.join("; ") || "MDAI did not qualify the proposed demo order.";
    return { ...reject(state, requestId, reason, now, { symbol: input.proposal.symbol }), decision };
  }
  const quantity = input.proposal.notionalUsd / last.close;
  if (!Number.isFinite(quantity) || quantity <= 0)
    return { ...reject(state, requestId, "Synthetic reference price produced an invalid order quantity.", now), decision };
  const id = input.id?.trim() || ("demo-order-" + now.toString(36) + "-" + (state.orders.length + 1));
  if (state.orders.some(order => order.id === id))
    return { ...reject(state, requestId, "Duplicate demo order identifier.", now), decision };
  const order: DemoExecutionOrder = {
    id, symbol: input.proposal.symbol.trim().toUpperCase(), direction: input.proposal.direction,
    status: "PENDING", notionalUsd: input.proposal.notionalUsd, estimatedRiskUsd: risk.riskAmountUsd,
    quantity, referencePrice: last.close, entryPrice: null, exitPrice: null, realizedPnlUsd: null,
    sourceDecisionId: decision.requestId, source: "SYNTHETIC", createdAt: now, updatedAt: now,
  };
  const next = { ...state, orders: [order, ...state.orders] };
  return { state: record(next, "ORDER_CREATED", decision.requestId, "Synthetic demo order created and queued.", now,
    { orderId: id, symbol: order.symbol, direction: order.direction, notionalUsd: order.notionalUsd }),
    accepted: true, decision, order };
}
function transitionFailure(state: DemoLedgerState, orderId: string, action: string, now: number, message: string): DemoOperationResult {
  return reject(state, "transition-" + orderId, message, now, { orderId, action });
}

/** Fill uses only an explicitly supplied synthetic price. */
export function fillDemoOrder(state: DemoLedgerState, orderId: string, syntheticPrice: number, now = Date.now()): DemoOperationResult {
  const order = state.orders.find(o => o.id === orderId);
  if (!order) return transitionFailure(state, orderId, "FILL", now, "Demo order was not found.");
  if (order.status !== "PENDING") return transitionFailure(state, orderId, "FILL", now, "Cannot fill an order in " + order.status + " state.");
  if (!Number.isFinite(syntheticPrice) || syntheticPrice <= 0)
    return transitionFailure(state, orderId, "FILL", now, "Fill price must be a positive synthetic value.");
  const quantity = order.notionalUsd / syntheticPrice;
  if (!Number.isFinite(quantity) || quantity <= 0)
    return transitionFailure(state, orderId, "FILL", now, "Fill price produced an invalid synthetic quantity.");
  const updated = { ...order, status: "FILLED" as const, entryPrice: syntheticPrice,
    quantity, updatedAt: now };
  const next = { ...state, orders: state.orders.map(o => o.id === orderId ? updated : o) };
  return { state: record(next, "ORDER_FILLED", order.sourceDecisionId, "Demo order filled at synthetic reference price.", now,
    { orderId, syntheticPrice, quantity: updated.quantity }), accepted: true, order: updated };
}

/** Only pending orders can be cancelled. */
export function cancelDemoOrder(state: DemoLedgerState, orderId: string, now = Date.now()): DemoOperationResult {
  const order = state.orders.find(o => o.id === orderId);
  if (!order) return transitionFailure(state, orderId, "CANCEL", now, "Demo order was not found.");
  if (order.status !== "PENDING") return transitionFailure(state, orderId, "CANCEL", now, "Cannot cancel an order in " + order.status + " state.");
  const updated = { ...order, status: "CANCELLED" as const, updatedAt: now };
  const next = { ...state, orders: state.orders.map(o => o.id === orderId ? updated : o) };
  return { state: record(next, "ORDER_CANCELLED", order.sourceDecisionId, "Pending demo order cancelled.", now, { orderId }), accepted: true, order: updated };
}

/** P&L is realized only on close and uses synthetic entry/exit prices. */
export function closeDemoOrder(state: DemoLedgerState, orderId: string, syntheticExitPrice: number, now = Date.now()): DemoOperationResult {
  const order = state.orders.find(o => o.id === orderId);
  if (!order) return transitionFailure(state, orderId, "CLOSE", now, "Demo order was not found.");
  if (order.status !== "FILLED" || order.entryPrice === null)
    return transitionFailure(state, orderId, "CLOSE", now, "Cannot close an order in " + order.status + " state.");
  if (!Number.isFinite(syntheticExitPrice) || syntheticExitPrice <= 0)
    return transitionFailure(state, orderId, "CLOSE", now, "Exit price must be a positive synthetic value.");
  const move = order.direction === "BUY" ? syntheticExitPrice - order.entryPrice : order.entryPrice - syntheticExitPrice;
  const realizedPnlUsd = move * order.quantity;
  const updated = { ...order, status: "CLOSED" as const, exitPrice: syntheticExitPrice, realizedPnlUsd, updatedAt: now };
  const next = { ...state, orders: state.orders.map(o => o.id === orderId ? updated : o) };
  return { state: record(next, "ORDER_CLOSED", order.sourceDecisionId, "Demo order closed; P&L calculated from synthetic prices.", now,
    { orderId, syntheticExitPrice, realizedPnlUsd }), accepted: true, order: updated };
}
export function getDemoLedgerSummary(state: DemoLedgerState) {
  return {
    pending: state.orders.filter(o => o.status === "PENDING").length,
    filled: state.orders.filter(o => o.status === "FILLED").length,
    closed: state.orders.filter(o => o.status === "CLOSED").length,
    cancelled: state.orders.filter(o => o.status === "CANCELLED").length,
    realizedPnlUsd: state.orders.reduce((sum, o) => sum + (o.realizedPnlUsd ?? 0), 0),
  };
}
