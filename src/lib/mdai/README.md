# MDAI Decision Engine

## Purpose
A deterministic, UI-independent TypeScript decision core for AVENOR's simulation environment. It has no React, browser, storage, network, exchange, broker, or order-routing dependency.

## Pipeline
1. Validate the snapshot and its OHLCV candles.
2. Derive trend, momentum, average range, volatility, and market regime.
3. Qualify a simulated directional scenario.
4. If an order proposal is supplied, validate its notional and estimated loss against the risk policy.
5. Return a structured decision with reasons and blockers.

## Public API
Import from `src/lib/mdai`:
- `validateSnapshot(snapshot)`
- `analyzeMarket(snapshot)`
- `assessEntry(market)`
- `assessRisk(policy, order?)`
- `evaluateDecision(request)`

## Decision semantics
- `ELIGIBLE`: the synthetic/historical-fixture snapshot passed the configured entry rules. This is not permission to execute.
- `WAIT`: data is insufficient or the entry conditions do not agree.
- `INELIGIBLE`: a supplied demo order failed a risk or direction check.
- `executionAllowed` is permanently `false` in this version.
- Only `SYNTHETIC` and `HISTORICAL_FIXTURE` data sources are supported.

## Initial rule thresholds
- At least 30 valid, chronologically ordered candles.
- Fast average: last 7 closes; slow average: last 25 closes.
- Directional trend requires average spread above/below 0.12% and 5-candle momentum above/below 0.05%.
- Momentum confirmation requires magnitude above 0.15%.
- Normal volatility contributes the full volatility score; high/unknown volatility blocks qualification.
- Qualification threshold: 70/100 with no blockers.
- Risk policy: maximum risk 2% of simulated capital; 1–10 concurrent orders.
- Estimated order risk = notional USD × stop-distance percentage.

These are explicit prototype rules, not calibrated or validated trading strategies. They must be versioned and evaluated against labeled fixtures before any claim about model quality.

## Example
```ts
const result = evaluateDecision({
  snapshot,
  riskPolicy: {
    capitalUsd: 10_000,
    maxRiskPct: 1,
    maxConcurrentOrders: 3,
    activeOrderCount: 0,
  },
});
```

The caller may display `result` in any UI or send it to a backend later. UI code must not duplicate these calculations.

## UI integration
- Market Intelligence creates an 80-candle deterministic synthetic fixture via `createSyntheticSnapshot`.
- It calls `evaluateDecision` and renders the returned market analysis, entry score, decision status, reasons, and blockers.
- The opportunity envelope carries both the complete snapshot and complete `AnalysisResult`; it is persisted in localStorage by the dashboard.
- Legacy opportunity records without a snapshot and engine result are discarded during hydration.
- Smart Trading imports that exact snapshot, re-evaluates it against the current local risk policy, and calls `evaluateDecision` again with the proposed demo order before adding anything to its local order ledger.
- The engine rejects asset/snapshot mismatches, direction mismatches, risk-budget violations, and exhausted concurrent-order capacity.
- The UI does not submit network requests or execute trades. `executionAllowed` remains `false`.

## Fixture scenarios
`createSyntheticSnapshot(symbol, timeframe, scenario, now?)` supports `bull`, `bear`, and `balanced`. Fixtures are deterministic and clearly labeled `SYNTHETIC`; they are for product-flow integration and regression tests only.
