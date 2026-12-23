import type { DemoOrderRequest, RiskAssessment, RiskPolicy } from "./types";

export function assessRisk(
  policy: RiskPolicy,
  order?: DemoOrderRequest,
): RiskAssessment {
  const reasons: string[] = [];
  const finitePositive = (value: number) => Number.isFinite(value) && value > 0;
  if (!finitePositive(policy.capitalUsd)) reasons.push("Capital must be a positive finite amount.");
  if (!Number.isFinite(policy.maxRiskPct) || policy.maxRiskPct <= 0 || policy.maxRiskPct > 2) {
    reasons.push("Maximum risk must be greater than 0 and no more than 2%.");
  }
  if (!Number.isInteger(policy.maxConcurrentOrders) || policy.maxConcurrentOrders < 1 || policy.maxConcurrentOrders > 10) {
    reasons.push("Concurrent order limit must be an integer between 1 and 10.");
  }
  if (!Number.isInteger(policy.activeOrderCount) || policy.activeOrderCount < 0) {
    reasons.push("Active order count must be a non-negative integer.");
  }
  if (policy.activeOrderCount >= policy.maxConcurrentOrders) reasons.push("Concurrent order limit has been reached.");

  const notionalUsd = order?.notionalUsd ?? 0;
  const riskAmountUsd = order ? notionalUsd * (order.stopDistancePct / 100) : 0;
  const riskBudgetUsd = finitePositive(policy.capitalUsd) && Number.isFinite(policy.maxRiskPct)
    ? policy.capitalUsd * policy.maxRiskPct / 100 : 0;

  if (order) {
    if (!order.symbol.trim()) reasons.push("Order symbol is required.");
    if (!finitePositive(notionalUsd)) reasons.push("Order notional must be positive and finite.");
    if (!Number.isFinite(order.stopDistancePct) || order.stopDistancePct <= 0 || order.stopDistancePct > 100) {
      reasons.push("Stop distance must be greater than 0% and no more than 100%.");
    }
    if (policy.maxNotionalUsd !== undefined
      && (!finitePositive(policy.maxNotionalUsd) || notionalUsd > policy.maxNotionalUsd)) {
      reasons.push("Order notional exceeds the configured maximum.");
    }
    if (riskAmountUsd > riskBudgetUsd) reasons.push("Estimated order risk exceeds the configured risk budget.");
  }

  return {
    allowed: reasons.length === 0,
    riskAmountUsd: Number.isFinite(riskAmountUsd) ? riskAmountUsd : 0,
    riskBudgetUsd, notionalUsd, reasons,
  };
}
