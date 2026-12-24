import type { AnalysisResult, MarketSnapshot, MarketRegime, TrendState, VolatilityState, TradeDirection, DecisionStatus, Timeframe, DecisionReason } from "./types";
import type { MLDecisionGateResult } from "./ml-decision-bridge";

export const DECISION_TRACE_STORAGE_KEY = "avenor:mdai-decision-traces:v1";
export const DECISION_TRACE_LIMIT = 100;

const TRACE_STAGE_IDS = ["DATA_QUALITY", "MARKET_ANALYSIS", "ENTRY_QUALIFICATION", "ML_ADVISORY", "FINAL_DECISION"] as const;
const DIRECTIONS: TradeDirection[] = ["BUY", "SELL", "WAIT"];
const STATUSES: DecisionStatus[] = ["ELIGIBLE", "INELIGIBLE", "WAIT"];
const TIMEFRAMES: Timeframe[] = ["5m", "15m", "1h", "4h", "1d", "1w"];
const REGIMES: MarketRegime[] = ["TRENDING", "RANGING", "VOLATILE", "INSUFFICIENT_DATA"];
const TRENDS: TrendState[] = ["BULLISH", "BEARISH", "NEUTRAL"];
const VOLATILITIES: VolatilityState[] = ["LOW", "NORMAL", "HIGH", "UNKNOWN"];
const ML_GATES = ["AGREEMENT", "DISAGREEMENT_WAIT", "LOW_CONFIDENCE_WAIT", "BASE_ENGINE_WAIT"] as const;

export interface DecisionTrace {
  schemaVersion: 1;
  traceId: string;
  createdAt: number;
  durationMs: number;
  source: "SYNTHETIC";
  requestId: string;
  symbol: string;
  timeframe: string;
  snapshotFingerprint: string;
  sampleCount: number;
  baseDecision: AnalysisResult;
  finalDecision: AnalysisResult;
  ml?: {
    modelId: string;
    algorithm: string;
    version: string;
    label: string;
    confidence: number;
    gate: MLDecisionGateResult["gate"];
    threshold: number;
  };
  stages: Array<{
    id: typeof TRACE_STAGE_IDS[number];
    status: "PASS" | "WARN" | "BLOCK";
    summary: string;
    details: string[];
  }>;
}

export interface DecisionTraceInput {
  snapshot: MarketSnapshot;
  decision: AnalysisResult;
  baseDecision?: AnalysisResult;
  mlGate?: MLDecisionGateResult | null;
  model?: { id: string; algorithm: string; version: string } | null;
  durationMs: number;
  createdAt?: number;
}

export interface DecisionHealthSummary {
  total: number;
  eligible: number;
  waiting: number;
  rejected: number;
  mlAssisted: number;
  dataWarnings: number;
  blockerCount: number;
  averageDurationMs: number;
  syntheticOnly: boolean;
  latestAt: number | null;
}

export interface DecisionTraceComparison {
  leftTraceId: string;
  rightTraceId: string;
  sameInput: boolean;
  directionChanged: boolean;
  statusChanged: boolean;
  modelChanged: boolean;
  leftModelLabel: string | null;
  rightModelLabel: string | null;
  scoreDelta: number;
  confidenceDelta: number;
  changedReasonCodes: string[];
}

export interface DecisionTraceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function fingerprint(snapshot: MarketSnapshot): string {
  const serialized = JSON.stringify({
    symbol: snapshot.symbol, timeframe: snapshot.timeframe,
    candles: snapshot.candles.map(c => [c.timestamp, c.open, c.high, c.low, c.close, c.volume ?? null]),
  });
  let first = 2166136261;
  let second = 0x9e3779b9;
  for (let i = 0; i < serialized.length; i += 1) {
    const code = serialized.charCodeAt(i);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ serialized.charCodeAt(serialized.length - i - 1), 2246822519);
  }
  return (first >>> 0).toString(16).padStart(8, "0") + (second >>> 0).toString(16).padStart(8, "0");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string");
}
function validDecision(value: unknown): value is AnalysisResult {
  if (!isRecord(value)) return false;
  const decision = value as unknown as AnalysisResult;
  const market = decision.market;
  const entry = decision.entry;
  const reasons = decision.reasons;
  if (decision.source !== "SYNTHETIC" || decision.mode !== "SIMULATION_ONLY" || decision.executionAllowed !== false) return false;
  if (typeof decision.requestId !== "string" || !decision.requestId || typeof decision.symbol !== "string" || !decision.symbol) return false;
  if (!TIMEFRAMES.includes(decision.timeframe) || !DIRECTIONS.includes(decision.direction) || !STATUSES.includes(decision.status)) return false;
  if (!isFiniteNumber(decision.createdAt) || decision.createdAt <= 0) return false;
  if (!isFiniteNumber(decision.score) || decision.score < 0 || decision.score > 100) return false;
  if (!isFiniteNumber(decision.confidence) || decision.confidence < 0 || decision.confidence > 100) return false;
  if (!isRecord(market) || market.symbol !== decision.symbol || market.timeframe !== decision.timeframe) return false;
  if (!REGIMES.includes(market.regime) || !TRENDS.includes(market.trend) || !VOLATILITIES.includes(market.volatility)) return false;
  if (!Number.isInteger(market.sampleSize) || market.sampleSize < 0 || !isStringArray(market.warnings)) return false;
  for (const key of ["lastClose", "fastAverage", "slowAverage", "momentumPct", "averageRangePct"] as const) {
    if (market[key] !== null && !isFiniteNumber(market[key])) return false;
  }
  if (!isRecord(entry) || !STATUSES.includes(entry.status) || !DIRECTIONS.includes(entry.direction)) return false;
  if (!isFiniteNumber(entry.score) || entry.score < 0 || entry.score > 100) return false;
  if (!isFiniteNumber(entry.confidence) || entry.confidence < 0 || entry.confidence > 100) return false;
  if (!isStringArray(entry.reasons) || !isStringArray(entry.blockers)) return false;
  if (!Array.isArray(reasons) || !reasons.every((reason: DecisionReason) =>
    isRecord(reason) && typeof reason.code === "string" && typeof reason.message === "string"
    && ["INFO", "WARNING", "BLOCKER"].includes(reason.severity))) return false;
  return true;
}

export function createDecisionTrace(input: DecisionTraceInput): DecisionTrace {
  const snapshot = input.snapshot;
  const decision = input.decision;
  if (snapshot.source !== "SYNTHETIC" || decision.source !== "SYNTHETIC") {
    throw new Error("Decision observability accepts SYNTHETIC data only.");
  }
  if (decision.executionAllowed !== false || decision.mode !== "SIMULATION_ONLY") {
    throw new Error("Decision trace must be simulation-only.");
  }
  if (snapshot.symbol !== decision.symbol || snapshot.timeframe !== decision.timeframe) {
    throw new Error("Snapshot and decision identity must match.");
  }
  if (!validDecision(decision)) throw new Error("Decision payload failed integrity validation.");
  const baseDecision = input.baseDecision ?? decision;
  if (!validDecision(baseDecision) || baseDecision.symbol !== snapshot.symbol || baseDecision.timeframe !== snapshot.timeframe) {
    throw new Error("Base decision failed integrity validation or does not match the snapshot.");
  }
  if (!isFiniteNumber(input.durationMs) || input.durationMs < 0) {
    throw new Error("Decision duration must be a finite non-negative number.");
  }
  const now = input.createdAt ?? decision.createdAt;
  if (!isFiniteNumber(now) || now <= 0) throw new Error("Trace timestamp must be a positive finite number.");
  const mlGate = input.mlGate ?? null;
  if (mlGate && (!input.model || mlGate.simulationOnly !== true || mlGate.decision.requestId !== decision.requestId
    || !ML_GATES.includes(mlGate.gate) || !isFiniteNumber(mlGate.modelPrediction.confidence)
    || mlGate.modelPrediction.confidence < 0 || mlGate.modelPrediction.confidence > 1
    || !isFiniteNumber(mlGate.threshold) || mlGate.threshold < 0.5 || mlGate.threshold > 0.95
    || input.model.id.length === 0 || input.model.algorithm.length === 0 || input.model.version.length === 0)) {
    throw new Error("ML trace metadata must be complete and simulation-only.");
  }
  if (!mlGate && input.model) throw new Error("Model metadata requires a corresponding ML gate result.");

  const stages: DecisionTrace["stages"] = [
    {
      id: "DATA_QUALITY",
      status: snapshot.candles.length >= 20 ? "PASS" : "WARN",
      summary: snapshot.candles.length >= 20 ? "Synthetic snapshot received." : "Snapshot has limited history.",
      details: ["source=" + snapshot.source, "samples=" + snapshot.candles.length, ...decision.market.warnings],
    },
    {
      id: "MARKET_ANALYSIS",
      status: decision.market.regime === "INSUFFICIENT_DATA" ? "BLOCK" : "PASS",
      summary: "Regime " + decision.market.regime + "; trend " + decision.market.trend + "; volatility " + decision.market.volatility + ".",
      details: ["lastClose=" + (decision.market.lastClose ?? "n/a"), "momentumPct=" + (decision.market.momentumPct ?? "n/a")],
    },
    {
      id: "ENTRY_QUALIFICATION",
      status: decision.entry.blockers.length ? "BLOCK" : decision.entry.status === "ELIGIBLE" ? "PASS" : "WARN",
      summary: "Entry " + decision.entry.status + "; " + decision.entry.direction + "; score " + decision.entry.score + "/100.",
      details: [...decision.entry.reasons, ...decision.entry.blockers],
    },
  ];
  if (mlGate) {
    stages.push({
      id: "ML_ADVISORY",
      status: mlGate.gate === "AGREEMENT" ? "PASS" : "WARN",
      summary: "ML gate " + mlGate.gate + "; prediction " + mlGate.modelPrediction.label + ".",
      details: ["confidence=" + mlGate.modelPrediction.confidence.toFixed(4), "threshold=" + mlGate.threshold.toFixed(2), "Advisory only; ML cannot create a BUY/SELL direction."],
    });
  }
  stages.push({
    id: "FINAL_DECISION",
    status: decision.status === "ELIGIBLE" ? "PASS" : decision.status === "INELIGIBLE" ? "BLOCK" : "WARN",
    summary: "Final " + decision.direction + " / " + decision.status + ".",
    details: decision.reasons.map(reason => reason.code + " [" + reason.severity + "]: " + reason.message),
  });
  const snapshotFingerprint = fingerprint(snapshot);
  return {
    schemaVersion: 1,
    traceId: decision.requestId + "-" + now.toString(36) + "-" + snapshotFingerprint,
    createdAt: now,
    durationMs: Math.round(input.durationMs * 100) / 100,
    source: "SYNTHETIC",
    requestId: decision.requestId,
    symbol: snapshot.symbol,
    timeframe: snapshot.timeframe,
    snapshotFingerprint,
    sampleCount: snapshot.candles.length,
    baseDecision,
    finalDecision: decision,
    ml: mlGate && input.model ? {
      modelId: input.model.id,
      algorithm: input.model.algorithm,
      version: input.model.version,
      label: mlGate.modelPrediction.label,
      confidence: mlGate.modelPrediction.confidence,
      gate: mlGate.gate,
      threshold: mlGate.threshold,
    } : undefined,
    stages,
  };
}

function isTrace(value: unknown): value is DecisionTrace {
  if (!isRecord(value)) return false;
  const trace = value as unknown as DecisionTrace;
  const validStages = Array.isArray(trace.stages) && trace.stages.length >= 4
    && trace.stages.every(stage => isRecord(stage) && TRACE_STAGE_IDS.includes(stage.id)
      && ["PASS", "WARN", "BLOCK"].includes(stage.status)
      && typeof stage.summary === "string" && isStringArray(stage.details));
  const ids = validStages ? trace.stages.map(stage => stage.id) : [];
  const validOrder = ids[0] === "DATA_QUALITY" && ids[1] === "MARKET_ANALYSIS"
    && ids[2] === "ENTRY_QUALIFICATION" && ids[ids.length - 1] === "FINAL_DECISION"
    && ids.filter(id => id === "ML_ADVISORY").length <= 1;
  const validMl = trace.ml === undefined || (isRecord(trace.ml)
    && typeof trace.ml.modelId === "string" && trace.ml.modelId.length > 0
    && typeof trace.ml.algorithm === "string" && trace.ml.algorithm.length > 0
    && typeof trace.ml.version === "string" && trace.ml.version.length > 0
    && ["BEARISH", "NEUTRAL", "BULLISH"].includes(trace.ml.label)
    && isFiniteNumber(trace.ml.confidence) && trace.ml.confidence >= 0 && trace.ml.confidence <= 1
    && ML_GATES.includes(trace.ml.gate)
    && isFiniteNumber(trace.ml.threshold) && trace.ml.threshold >= 0.5 && trace.ml.threshold <= 0.95);
  return trace.schemaVersion === 1
    && typeof trace.traceId === "string" && trace.traceId.length > 0
    && trace.source === "SYNTHETIC"
    && isFiniteNumber(trace.createdAt) && trace.createdAt > 0
    && isFiniteNumber(trace.durationMs) && trace.durationMs >= 0
    && typeof trace.requestId === "string" && trace.requestId.length > 0
    && typeof trace.symbol === "string" && trace.symbol.length > 0
    && TIMEFRAMES.includes(trace.timeframe as Timeframe)
    && /^[a-f0-9]{16}$/.test(trace.snapshotFingerprint)
    && Number.isInteger(trace.sampleCount) && trace.sampleCount >= 0
    && validDecision(trace.baseDecision) && validDecision(trace.finalDecision)
    && trace.baseDecision.symbol === trace.symbol && trace.finalDecision.symbol === trace.symbol
    && trace.baseDecision.timeframe === trace.timeframe && trace.finalDecision.timeframe === trace.timeframe
    && trace.finalDecision.requestId === trace.requestId
    && validStages && validOrder && validMl
    && (trace.ml === undefined || ids.includes("ML_ADVISORY"));
}

export function validateDecisionTrace(value: unknown): value is DecisionTrace {
  return isTrace(value);
}

export function readDecisionTraces(storage: Pick<DecisionTraceStorage, "getItem">): DecisionTrace[] {
  try {
    const raw = storage.getItem(DECISION_TRACE_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const unique = new Map<string, DecisionTrace>();
    parsed.filter(isTrace).forEach(trace => unique.set(trace.traceId, trace));
    return [...unique.values()].slice(-DECISION_TRACE_LIMIT);
  } catch {
    return [];
  }
}

export function getLatestModelComparisonTraces(traces: readonly DecisionTrace[]): DecisionTrace[] {
  const candidates = traces.filter(trace => isTrace(trace) && trace.requestId.startsWith("model-compare-") && Boolean(trace.ml));
  const latest = candidates[candidates.length - 1];
  if (!latest) return [];
  const runId = latest.requestId.replace(/-\d+$/, "");
  return candidates.filter(trace => trace.requestId.replace(/-\d+$/, "") === runId
    && trace.snapshotFingerprint === latest.snapshotFingerprint);
}
export function appendDecisionTraces(
  storage: Pick<DecisionTraceStorage, "getItem" | "setItem">,
  traces: readonly DecisionTrace[],
): DecisionTrace[] {
  if (!Array.isArray(traces) || traces.length === 0) throw new Error("At least one decision trace is required.");
  if (!traces.every(isTrace)) throw new Error("Trace batch rejected: one or more records failed integrity validation.");
  const current = readDecisionTraces(storage);
  const nextById = new Map(current.map(trace => [trace.traceId, trace]));
  traces.forEach(trace => nextById.set(trace.traceId, trace));
  const next = [...nextById.values()].slice(-DECISION_TRACE_LIMIT);
  storage.setItem(DECISION_TRACE_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function appendDecisionTrace(
  storage: Pick<DecisionTraceStorage, "getItem" | "setItem">,
  trace: DecisionTrace,
): DecisionTrace[] {
  return appendDecisionTraces(storage, [trace]);
}

export function clearDecisionTraces(storage: DecisionTraceStorage): void {
  if (storage.removeItem) storage.removeItem(DECISION_TRACE_STORAGE_KEY);
  else storage.setItem(DECISION_TRACE_STORAGE_KEY, "[]");
}

export function summarizeDecisionHealth(traces: readonly DecisionTrace[]): DecisionHealthSummary {
  const safe = traces.filter(isTrace);
  return {
    total: safe.length,
    eligible: safe.filter(t => t.finalDecision.status === "ELIGIBLE").length,
    waiting: safe.filter(t => t.finalDecision.status === "WAIT").length,
    rejected: safe.filter(t => t.finalDecision.status === "INELIGIBLE").length,
    mlAssisted: safe.filter(t => Boolean(t.ml)).length,
    dataWarnings: safe.filter(t => t.stages.some(s => s.id === "DATA_QUALITY" && s.status !== "PASS")).length,
    blockerCount: safe.reduce((sum, t) => sum + t.finalDecision.reasons.filter(r => r.severity === "BLOCKER").length, 0),
    averageDurationMs: safe.length ? Math.round(safe.reduce((sum, t) => sum + t.durationMs, 0) / safe.length * 100) / 100 : 0,
    syntheticOnly: safe.length > 0 && safe.every(t => t.source === "SYNTHETIC" && t.finalDecision.executionAllowed === false),
    latestAt: safe.length ? Math.max(...safe.map(t => t.createdAt)) : null,
  };
}

export function compareDecisionTraces(left: DecisionTrace, right: DecisionTrace): DecisionTraceComparison {
  const leftCodes = new Set(left.finalDecision.reasons.map(reason => reason.code));
  const rightCodes = new Set(right.finalDecision.reasons.map(reason => reason.code));
  const changedReasonCodes = [...new Set([...leftCodes, ...rightCodes])]
    .filter(code => leftCodes.has(code) !== rightCodes.has(code)).sort();
  return {
    leftTraceId: left.traceId,
    rightTraceId: right.traceId,
    sameInput: left.snapshotFingerprint === right.snapshotFingerprint,
    directionChanged: left.finalDecision.direction !== right.finalDecision.direction,
    statusChanged: left.finalDecision.status !== right.finalDecision.status,
    modelChanged: (left.ml?.modelId ?? null) !== (right.ml?.modelId ?? null),
    leftModelLabel: left.ml ? left.ml.algorithm + " v" + left.ml.version : null,
    rightModelLabel: right.ml ? right.ml.algorithm + " v" + right.ml.version : null,
    scoreDelta: right.finalDecision.score - left.finalDecision.score,
    confidenceDelta: right.finalDecision.confidence - left.finalDecision.confidence,
    changedReasonCodes,
  };
}
