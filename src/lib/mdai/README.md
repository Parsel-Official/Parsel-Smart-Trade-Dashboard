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

## Demo execution lifecycle

The demo execution core is isolated from React and browser APIs:
- `createDemoOrder(state, input)` re-runs `evaluateDecision` with the current active-order count and proposed order, then records a `PENDING` order only when MDAI and risk checks pass.
- Each pending order stores its synthetic reference price and synthetic quantity at creation. Filling does not depend on whichever opportunity is currently selected in the UI.
- `fillDemoOrder`, `cancelDemoOrder`, and `closeDemoOrder` enforce the allowed state transitions: PENDING → FILLED → CLOSED, or PENDING → CANCELLED.
- Closing computes realized P&L from synthetic entry and exit prices; BUY and SELL direction are handled separately.
- Invalid transitions append an `ORDER_REJECTED` event without mutating the order.
- `decision-log.ts` provides immutable append-only event operations. The UI persists the ledger through the separate `demo-ledger-storage.ts` adapter.
- Ledger storage uses the versioned `avenor:demo-ledger:v2` key. Legacy UI-only order records are not silently migrated into the new lifecycle model.
- This implementation accepts `SYNTHETIC` snapshots only. No broker, exchange, live-price, network, or real order execution path is present; `executionAllowed` remains `false`.

The displayed P&L is a deterministic simulation result, not a performance claim or a prediction of real-market outcomes.


## Demo performance evaluation

- `evaluateDemoPerformance(orders, startingCapitalUsd)` summarizes closed demo orders in chronological order.
- Reports win/loss/breakeven counts, win rate, gross profit/loss, net P&L, return, profit factor, expectancy, and maximum drawdown.
- Pending, filled, and cancelled orders are excluded. A closed order without a finite realized P&L is rejected.
- The equity curve is calculated from the supplied simulated starting capital and realized synthetic P&L.
- Reports are marked `SYNTHETIC_DEMO_LEDGER`; these metrics describe the simulator ledger only and do not predict or represent live-market performance.


## Synthetic scenario replay and robustness checks

- `runScenarioReplay(symbol, now)` runs nine deterministic synthetic cases across five timeframes (45 evaluations): bull, bear, balanced, volatility spike, trend reversal, extended sideways, noisy market, incomplete data, and invalid OHLC.
- Each snapshot is evaluated under conservative and balanced risk profiles using the same synthetic proposal where the base decision is directional.
- The report compares BUY/SELL/WAIT decisions, risk-gate outcomes, sample sizes, and data-quality classifications (`VALID`, `INSUFFICIENT`, `INVALID`).
- Incomplete and malformed candle sets are expected to fail closed into `WAIT`; they must not produce an eligible decision.
- Repeating the same symbol and timestamp produces the same scenario outcomes.
- This is a data-quality/decision regression harness, not historical backtesting: it does not simulate fills, returns, slippage, or future performance.
- Every decision remains `SIMULATION_ONLY` with `executionAllowed=false`.

## Synthetic ML training pipeline

- `trainSyntheticMDAIModel(now?, samplesPerClass?)` builds a deterministic, labeled synthetic dataset and trains a small multiclass softmax classifier.
- The three labels are generator-defined bullish, bearish, and neutral patterns; they are not future market outcomes.
- Features are trend spread, short momentum, and average candle range, extracted through the existing validated market-analysis function.
- Data is split by deterministic sample index into TRAIN, VALIDATION, and TEST partitions before fitting. Feature means and scales are fitted on TRAIN only to prevent preprocessing leakage.
- The classifier is evaluated independently on validation and test partitions and reports accuracy, per-class accuracy, and a confusion matrix.
- `classifySyntheticSnapshot(snapshot, model)` accepts SYNTHETIC snapshots only. The model is not connected to the decision engine, Smart Trading, or order lifecycle.
- All outputs are marked synthetic and simulation-only. High fixture accuracy is not evidence of predictive ability on real markets.

## Expanded synthetic ML benchmark and controlled decision gate

- `ml-benchmark.ts` extracts eight synthetic-only features: trend spread, momentum, average range, range expansion, return volatility, up/down balance, relative volume, and close location.
- Two candidate classifiers are trained on the same TRAIN partition: multiclass Softmax and Nearest Centroid. Feature scaling is fitted on TRAIN only.
- Validation Macro-F1 (accuracy as tie-breaker) selects the candidate. TEST remains isolated for final reporting and is never used for selection.
- Evaluation includes per-class precision/recall/F1, confusion matrix, and sample-level classification errors with confidence.
- `model-registry.ts` stores up to 12 validated synthetic models in browser localStorage, supports activation, and rejects non-synthetic models.
- `ml-decision-bridge.ts` is advisory-only: it accepts SYNTHETIC snapshots, invokes the existing rules decision first, and can only preserve an aligned eligible result or veto it to WAIT. It cannot independently create BUY/SELL, proposed orders, or execution permission.
- The dashboard exposes benchmark comparison, test confusion matrix/error examples, browser-local model registry, and an explicit opt-in ML gate.
- All model output is simulation-only. Synthetic labels are generator labels and do not represent real or future market outcomes.

## Synthetic model calibration and drift validation

- `ml-validation.ts` fits a single temperature-scaling parameter on the VALIDATION partition by minimizing multiclass negative log-likelihood; TEST remains separate for reporting.
- Calibration reporting includes multiclass Brier score, expected calibration error (ECE), mean confidence, and a ten-bin reliability table before and after scaling.
- Drift stress tests apply deterministic volatility, momentum, volume, and combined feature-distribution shifts to the held-out synthetic TEST features.
- Population Stability Index (PSI), drifted-feature count, accuracy, Macro-F1, Brier score, and ECE are reported for each synthetic perturbation.
- These controlled shifts are software robustness diagnostics only. They are not observed market regimes, real-market validation, or permission to produce live signals or execute orders.

## Synthetic walk-forward temporal validation

- `walk-forward-validation.ts` sorts deterministic synthetic samples by their generated timestamps and runs four expanding-window folds.
- Each fold trains on earlier timestamps and tests on the immediately following unseen time block; all samples sharing a timestamp stay in the same partition.
- Softmax and Nearest Centroid are independently retrained and compared on the same chronological windows.
- Each fold fits feature scaling on its training rows only. The report includes fold-level accuracy/Macro-F1, aggregate metrics, and Macro-F1 standard deviation as a descriptive stability measure.
- This is temporal leakage-control and software validation on synthetic generator data, not historical backtesting or evidence of real-market predictive performance.


## Model registry governance and portable backups

- Registry writes validate the complete model contract: semantic version, timestamp, fixed feature schema, class set, positive finite scales, and algorithm-specific parameter dimensions and numeric values.
- Invalid persisted models are excluded during hydration; the active pointer is retained only when it resolves to a valid registered model.
- Registry history is capped at 12 unique model IDs.
- Models can be removed; removing the active model selects the newest remaining registered model or clears the active pointer.
- JSON export bundles carry a format identifier and schema version. Import validates the entire bundle before writing, enforces a 2 MB payload limit and the 12-model cap, and supports merge or replace.
- Import/export is a local portability feature for synthetic simulation models only. It does not create model provenance, certify model quality, or permit live-market inference or execution.
## Decision Observability (Synthetic-only)

The Decision Observability layer records an explainable trace for each Market Intelligence analysis:
- Snapshot content fingerprint, symbol, timeframe, sample count, and local execution duration.
- Separate base-engine and final decisions, including the optional advisory ML gate.
- Ordered data-quality, market-analysis, entry-qualification, ML-advisory, and final-decision stages.
- Model identity/version metadata without copying model weights into each trace.
- Bounded browser-local history (100 traces), strict simulation-only validation, and JSON export.
- Health counters for decision outcomes, data warnings, blockers, ML-assisted traces, and average local runtime.
- Trace-to-trace comparison, including same-input detection, changed reason codes, and model identity.

The registered-model comparison action evaluates every registered synthetic model against the exact same currently selected synthetic snapshot. It records one trace per model and never creates demo orders. The fingerprint is a deterministic dual-lane 64-bit content identifier for comparison, not a cryptographic integrity signature.

These observability counters describe software behavior and trace completeness only. They are not a measure of profitability, real-market predictive validity, or investment suitability. Real execution remains disabled (executionAllowed=false).

## Decision Trace Integrity and Atomic Comparison

- Trace fingerprints now use a deterministic 64-bit, non-cryptographic content identifier; they are comparison keys, not tamper-proof signatures.
- Trace validation checks nested decision fields, source/mode/execution invariants, stage order, ML metadata ranges, and snapshot/decision identity before accepting persisted records.
- Multi-model comparison validates every generated trace before writing the batch once, preventing partially persisted comparison runs when a trace fails validation.
- A comparison report lists every registered model's synthetic prediction, confidence, advisory gate, final decision, and local evaluation duration on the same snapshot.
- The trace store remains browser-local and bounded to 100 entries. All outputs remain SYNTHETIC / SIMULATION_ONLY and executionAllowed=false.

## MDAI Model Governance History

- `model-governance.ts` stores bounded, browser-local governance events for synthetic model benchmarks, calibration/drift validation, and walk-forward runs.
- Each event is checked for its synthetic provenance, event identity, timestamp, model identifiers, finite metrics, metric ranges, and bounded notes before it can be persisted.
- Event history is deduplicated by event ID, chronologically ordered, capped at 40 records, and recovers by filtering malformed entries from damaged storage.
- Benchmark, validation, and walk-forward report adapters reject incomplete selections and invalid metric ranges rather than recording misleading summaries.
- Market Intelligence displays the latest governance events and aggregate run counts, and restores them after a page reload.
- Storage key: `avenor:mdai-model-governance:v1`.
- Governance history is browser-local and synthetic-only. It is not a certification, model approval for live use, or evidence of real-market performance.

## Model lifecycle and synthetic quality gate

- `model-lifecycle.ts` tracks each registered synthetic model version through `DRAFT`, `BENCHMARKED`, `IN_REVIEW`, `PASSED`, and `DISABLED`.
- Every transition is append-only in a bounded browser-local audit trail. Invalid transitions are rejected.
- A quality-gate evidence bundle must match the same model ID, algorithm, and semantic version across benchmark, calibration/drift, and walk-forward reports.
- The gate checks benchmark sample count, test accuracy/Macro-F1, calibration ECE/Brier, combined-shift PSI/Macro-F1, and chronological walk-forward accuracy/Macro-F1/stability.
- A `PASSED` state means only that configured synthetic software-quality thresholds were met. It is not real-market validation, certification, or permission to generate live signals or execute orders.
- The gate independently recomputes its result before recording evidence or accepting a pass transition.

## Synthetic drift intelligence

- `model-drift.ts` persists per-model synthetic validation observations and compares each new run with the preceding observation for that same model.
- Absolute alert/watch thresholds include combined-shift PSI and calibration ECE; trend thresholds monitor changes in test accuracy, combined-shift Macro-F1, and Brier score.
- The first observation establishes a baseline unless an absolute threshold already warrants a watch or alert.
- Drift history and assessments are bounded browser-local records. Malformed persisted entries are filtered during recovery.
- These alerts describe controlled synthetic perturbations and synthetic test metrics only. They are not live market monitoring or evidence of actual market drift.
