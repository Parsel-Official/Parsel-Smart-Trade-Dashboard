import type { MLModel, MLTrainingComparison } from "./ml-benchmark";
import type { SyntheticModelValidationReport } from "./ml-validation";
import type { SyntheticWalkForwardReport } from "./walk-forward-validation";

export const MODEL_LIFECYCLE_KEY = "avenor:mdai-model-lifecycle:v1";
export const MODEL_LIFECYCLE_LIMIT = 12;
export const MODEL_LIFECYCLE_EVENT_LIMIT = 100;

export type ModelLifecycleStatus = "DRAFT" | "BENCHMARKED" | "IN_REVIEW" | "PASSED" | "DISABLED";
export type ModelLifecycleAction = "BENCHMARK" | "SUBMIT_REVIEW" | "PASS" | "DISABLE" | "REOPEN";

export interface SyntheticQualityEvidence {
  source: "SYNTHETIC_ONLY";
  modelId: string;
  algorithm: MLModel["algorithm"];
  version: string;
  generatedAt: number;
  benchmark: { datasetSize: number; testAccuracy: number; testMacroF1: number };
  validation: { testAccuracy: number; ece: number; brierScore: number; combinedPsi: number; combinedMacroF1: number };
  walkForward: { averageAccuracy: number; averageMacroF1: number; foldStability: number; foldCount: number };
}
export interface QualityGateResult {
  modelId: string;
  evaluatedAt: number;
  passed: boolean;
  failures: string[];
  warnings: string[];
  evidence: SyntheticQualityEvidence;
}
export interface ModelLifecycleEvent {
  id: string;
  modelId: string;
  from: ModelLifecycleStatus | null;
  to: ModelLifecycleStatus;
  action: ModelLifecycleAction;
  at: number;
  reason: string;
  source: "SYNTHETIC_ONLY";
}
export interface ModelLifecycleEntry {
  modelId: string;
  algorithm: MLModel["algorithm"];
  version: string;
  status: ModelLifecycleStatus;
  createdAt: number;
  updatedAt: number;
  latestQualityGate: QualityGateResult | null;
}
export interface ModelLifecycleRecord {
  schemaVersion: 1;
  updatedAt: number;
  entries: ModelLifecycleEntry[];
  events: ModelLifecycleEvent[];
}
export interface LifecycleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
const EMPTY: ModelLifecycleRecord = { schemaVersion: 1, updatedAt: 0, entries: [], events: [] };
const STATUSES: ModelLifecycleStatus[] = ["DRAFT", "BENCHMARKED", "IN_REVIEW", "PASSED", "DISABLED"];
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const inRange = (value: unknown, min = 0, max = 1): value is number => finite(value) && value >= min && value <= max;

export function createSyntheticQualityEvidence(
  model: MLModel,
  benchmark: MLTrainingComparison,
  validation: SyntheticModelValidationReport,
  walkForward: SyntheticWalkForwardReport,
): SyntheticQualityEvidence {
  if (model.source !== "SYNTHETIC" || model.simulationOnly !== true
    || benchmark.source !== "SYNTHETIC_ML_BENCHMARK"
    || validation.source !== "SYNTHETIC_VALIDATION_ONLY"
    || walkForward.source !== "SYNTHETIC_WALK_FORWARD_ONLY") {
    throw new Error("Quality evidence must come exclusively from synthetic MDAI reports.");
  }
  const evaluation = benchmark.evaluations.find((item) => item.model?.id === model.id);
  const validationMatches = validation.modelId === model.id;
  const walkForwardSummary = walkForward.summary.find((item) => item.algorithm === model.algorithm);
  if (!evaluation || !validationMatches || !walkForwardSummary || !finite(benchmark.generatedAt)
    || !finite(validation.generatedAt) || !finite(walkForward.generatedAt)
    || !Number.isInteger(benchmark.datasetSize) || benchmark.datasetSize <= 0) {
    throw new Error("Quality evidence is incomplete or does not refer to the same model.");
  }
  const combined = validation.driftScenarios.find((item) => item.scenario === "COMBINED_SHIFT");
  if (!combined) throw new Error("Combined-shift drift evidence is missing.");
  const values = [
    evaluation.test.accuracy, evaluation.test.macroF1,
    validation.testAfter.accuracy, validation.testAfter.expectedCalibrationError,
    validation.testAfter.brierScore, combined.meanFeaturePsi, combined.macroF1,
    walkForwardSummary.averageAccuracy, walkForwardSummary.averageMacroF1,
    walkForwardSummary.foldStability,
  ];
  if (!values.every(finite)) throw new Error("Quality evidence contains non-finite metrics.");
  return {
    source: "SYNTHETIC_ONLY", modelId: model.id, algorithm: model.algorithm, version: model.version,
    generatedAt: Math.max(benchmark.generatedAt, validation.generatedAt, walkForward.generatedAt),
    benchmark: { datasetSize: benchmark.datasetSize, testAccuracy: evaluation.test.accuracy, testMacroF1: evaluation.test.macroF1 },
    validation: {
      testAccuracy: validation.testAfter.accuracy,
      ece: validation.testAfter.expectedCalibrationError,
      brierScore: validation.testAfter.brierScore,
      combinedPsi: combined.meanFeaturePsi,
      combinedMacroF1: combined.macroF1,
    },
    walkForward: {
      averageAccuracy: walkForwardSummary.averageAccuracy,
      averageMacroF1: walkForwardSummary.averageMacroF1,
      foldStability: walkForwardSummary.foldStability,
      foldCount: walkForward.foldCount,
    },
  };
}

export function evaluateSyntheticQualityGate(
  model: MLModel,
  evidence: SyntheticQualityEvidence,
  now = Date.now(),
): QualityGateResult {
  if (model.source !== "SYNTHETIC" || model.simulationOnly !== true || !validEvidence(evidence)
    || evidence.source !== "SYNTHETIC_ONLY" || evidence.modelId !== model.id
    || evidence.algorithm !== model.algorithm || evidence.version !== model.version) {
    throw new Error("Quality gate rejected mismatched or non-synthetic model evidence.");
  }
  const failures: string[] = [];
  const b = evidence.benchmark;
  const v = evidence.validation;
  const w = evidence.walkForward;
  if (!Number.isInteger(b.datasetSize) || b.datasetSize < 100) failures.push("Benchmark dataset must contain at least 100 samples.");
  if (!inRange(b.testAccuracy, 0.5)) failures.push("Benchmark test accuracy is below 50% or invalid.");
  if (!inRange(b.testMacroF1, 0.45)) failures.push("Benchmark test Macro-F1 is below 0.45 or invalid.");
  if (!inRange(v.testAccuracy, 0.5)) failures.push("Validation test accuracy is below 50% or invalid.");
  if (!inRange(v.ece, 0, 0.2)) failures.push("Expected calibration error exceeds 0.20 or is invalid.");
  if (!inRange(v.brierScore, 0, 0.65)) failures.push("Brier score exceeds 0.65 or is invalid.");
  if (!inRange(v.combinedPsi, 0, 0.25)) failures.push("Combined-shift PSI exceeds 0.25 or is invalid.");
  if (!inRange(v.combinedMacroF1, 0.4)) failures.push("Combined-shift Macro-F1 is below 0.40 or invalid.");
  if (!inRange(w.averageAccuracy, 0.5)) failures.push("Walk-forward average accuracy is below 50% or invalid.");
  if (!inRange(w.averageMacroF1, 0.45)) failures.push("Walk-forward average Macro-F1 is below 0.45 or invalid.");
  if (!finite(w.foldStability) || w.foldStability > 0.2) failures.push("Walk-forward Macro-F1 instability exceeds 0.20 or is invalid.");
  if (!Number.isInteger(w.foldCount) || w.foldCount < 4) failures.push("At least four chronological synthetic folds are required.");
  return {
    modelId: model.id, evaluatedAt: now, passed: failures.length === 0, failures,
    warnings: [
      "A pass means only that the configured synthetic software-quality thresholds were met.",
      "Synthetic labels and perturbations do not establish real-market predictive validity or readiness.",
      "This gate never enables live signals, broker access, or order execution.",
    ],
    evidence,
  };
}

function validEvidence(value: unknown): value is SyntheticQualityEvidence {
  if (!value || typeof value !== "object") return false;
  const e = value as Partial<SyntheticQualityEvidence>;
  return e.source === "SYNTHETIC_ONLY" && typeof e.modelId === "string" && e.modelId.length > 0
    && (e.algorithm === "SOFTMAX" || e.algorithm === "NEAREST_CENTROID")
    && typeof e.version === "string" && /^\d+\.\d+\.\d+$/.test(e.version)
    && finite(e.generatedAt) && e.generatedAt > 0
    && !!e.benchmark && Number.isInteger(e.benchmark.datasetSize) && e.benchmark.datasetSize > 0
    && inRange(e.benchmark.testAccuracy) && inRange(e.benchmark.testMacroF1)
    && !!e.validation && inRange(e.validation.testAccuracy) && inRange(e.validation.ece)
    && inRange(e.validation.brierScore, 0, 2) && inRange(e.validation.combinedPsi, 0, 10)
    && inRange(e.validation.combinedMacroF1)
    && !!e.walkForward && inRange(e.walkForward.averageAccuracy)
    && inRange(e.walkForward.averageMacroF1) && finite(e.walkForward.foldStability)
    && e.walkForward.foldStability >= 0 && Number.isInteger(e.walkForward.foldCount)
    && e.walkForward.foldCount >= 1;
}
function validEntry(value: unknown): value is ModelLifecycleEntry {
  if (!value || typeof value !== "object") return false;
  const entry = value as Partial<ModelLifecycleEntry>;
  return typeof entry.modelId === "string" && entry.modelId.length > 0
    && (entry.algorithm === "SOFTMAX" || entry.algorithm === "NEAREST_CENTROID")
    && typeof entry.version === "string" && /^\d+\.\d+\.\d+$/.test(entry.version)
    && STATUSES.includes(entry.status as ModelLifecycleStatus)
    && finite(entry.createdAt) && entry.createdAt > 0 && finite(entry.updatedAt) && entry.updatedAt > 0
    && (entry.latestQualityGate === null || (!!entry.latestQualityGate
      && entry.latestQualityGate.modelId === entry.modelId
      && finite(entry.latestQualityGate.evaluatedAt)
      && typeof entry.latestQualityGate.passed === "boolean"
      && Array.isArray(entry.latestQualityGate.failures)
      && entry.latestQualityGate.failures.every((item) => typeof item === "string")
      && validEvidence(entry.latestQualityGate.evidence)));
}
export function readModelLifecycle(storage: LifecycleStorage): ModelLifecycleRecord {
  try {
    const raw = storage.getItem(MODEL_LIFECYCLE_KEY);
    if (!raw) return { ...EMPTY, entries: [], events: [] };
    const parsed = JSON.parse(raw) as Partial<ModelLifecycleRecord>;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.entries) || !Array.isArray(parsed.events)) {
      return { ...EMPTY, entries: [], events: [] };
    }
    const entries = new Map<string, ModelLifecycleEntry>();
    parsed.entries.filter(validEntry).forEach((entry) => entries.set(entry.modelId, entry));
    const events = parsed.events.filter((event): event is ModelLifecycleEvent => {
      if (!event || typeof event !== "object") return false;
      const item = event as Partial<ModelLifecycleEvent>;
      return typeof item.id === "string" && typeof item.modelId === "string"
        && (item.from === null || STATUSES.includes(item.from as ModelLifecycleStatus))
        && STATUSES.includes(item.to as ModelLifecycleStatus)
        && ["BENCHMARK", "SUBMIT_REVIEW", "PASS", "DISABLE", "REOPEN"].includes(String(item.action))
        && finite(item.at) && item.at > 0 && typeof item.reason === "string"
        && item.reason.length <= 500 && item.source === "SYNTHETIC_ONLY";
    }).slice(-MODEL_LIFECYCLE_EVENT_LIMIT);
    return {
      schemaVersion: 1,
      updatedAt: finite(parsed.updatedAt) ? parsed.updatedAt : 0,
      entries: [...entries.values()].slice(-MODEL_LIFECYCLE_LIMIT),
      events,
    };
  } catch {
    return { ...EMPTY, entries: [], events: [] };
  }
}
function persist(storage: LifecycleStorage, record: ModelLifecycleRecord): ModelLifecycleRecord {
  const next = { ...record, updatedAt: Date.now() };
  storage.setItem(MODEL_LIFECYCLE_KEY, JSON.stringify(next));
  return next;
}
export function transitionModelLifecycle(
  storage: LifecycleStorage,
  model: MLModel,
  action: ModelLifecycleAction,
  qualityGate?: QualityGateResult,
  now = Date.now(),
): ModelLifecycleRecord {
  if (model.source !== "SYNTHETIC" || model.simulationOnly !== true) {
    throw new Error("Lifecycle only accepts synthetic simulation-only models.");
  }
  const current = readModelLifecycle(storage);
  const existing = current.entries.find((entry) => entry.modelId === model.id);
  const from = existing?.status ?? null;
  let to: ModelLifecycleStatus;
  if (action === "BENCHMARK" && (from === null || from === "DRAFT" || from === "BENCHMARKED")) to = "BENCHMARKED";
  else if (action === "SUBMIT_REVIEW" && from === "BENCHMARKED") to = "IN_REVIEW";
  else if (action === "PASS" && from === "IN_REVIEW" && qualityGate?.modelId === model.id
    && qualityGate.passed && validEvidence(qualityGate.evidence)
    && evaluateSyntheticQualityGate(model, qualityGate.evidence, qualityGate.evaluatedAt).passed) to = "PASSED";
  else if (action === "DISABLE" && from !== "DISABLED") to = "DISABLED";
  else if (action === "REOPEN" && from === "DISABLED") to = "DRAFT";
  else throw new Error("Invalid lifecycle transition or missing passing quality-gate evidence.");
  if (qualityGate && qualityGate.modelId !== model.id) throw new Error("Quality-gate evidence belongs to another model.");
  const entry: ModelLifecycleEntry = {
    modelId: model.id, algorithm: model.algorithm, version: model.version, status: to,
    createdAt: existing?.createdAt ?? now, updatedAt: now,
    latestQualityGate: qualityGate ?? existing?.latestQualityGate ?? null,
  };
  const entries = [...current.entries.filter((item) => item.modelId !== model.id), entry].slice(-MODEL_LIFECYCLE_LIMIT);
  const event: ModelLifecycleEvent = {
    id: model.id + "-" + now.toString(36) + "-" + action.toLowerCase(),
    modelId: model.id, from, to, action, at: now, source: "SYNTHETIC_ONLY",
    reason: action === "PASS" ? "Synthetic quality gate passed." : "Lifecycle action recorded for synthetic model governance.",
  };
  return persist(storage, { ...current, entries, events: [...current.events, event].slice(-MODEL_LIFECYCLE_EVENT_LIMIT) });
}
export function recordModelQualityGate(
  storage: LifecycleStorage,
  model: MLModel,
  result: QualityGateResult,
  now = Date.now(),
): ModelLifecycleRecord {
  if (result.modelId !== model.id || result.evidence.modelId !== model.id || !validEvidence(result.evidence)) {
    throw new Error("Quality-gate result does not match the model or contains invalid evidence.");
  }
  const verified = evaluateSyntheticQualityGate(model, result.evidence, result.evaluatedAt);
  if (verified.passed !== result.passed || verified.failures.join("|") !== result.failures.join("|")) {
    throw new Error("Quality-gate result failed independent verification.");
  }
  const current = readModelLifecycle(storage);
  const existing = current.entries.find((entry) => entry.modelId === model.id);
  const status = existing?.status ?? "BENCHMARKED";
  const entry: ModelLifecycleEntry = {
    modelId: model.id, algorithm: model.algorithm, version: model.version, status,
    createdAt: existing?.createdAt ?? now, updatedAt: now, latestQualityGate: verified,
  };
  return persist(storage, { ...current, entries: [...current.entries.filter((item) => item.modelId !== model.id), entry].slice(-MODEL_LIFECYCLE_LIMIT) });
}
export function summarizeModelLifecycle(record: ModelLifecycleRecord) {
  return {
    total: record.entries.length,
    draft: record.entries.filter((item) => item.status === "DRAFT").length,
    benchmarked: record.entries.filter((item) => item.status === "BENCHMARKED").length,
    inReview: record.entries.filter((item) => item.status === "IN_REVIEW").length,
    passed: record.entries.filter((item) => item.status === "PASSED").length,
    disabled: record.entries.filter((item) => item.status === "DISABLED").length,
    failedQualityGates: record.entries.filter((item) => item.latestQualityGate && !item.latestQualityGate.passed).length,
  };
}
