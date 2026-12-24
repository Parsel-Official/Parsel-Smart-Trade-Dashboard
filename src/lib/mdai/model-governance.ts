import type { MLTrainingComparison } from "./ml-benchmark";
import type { SyntheticModelValidationReport } from "./ml-validation";
import type { SyntheticWalkForwardReport } from "./walk-forward-validation";

export const MODEL_GOVERNANCE_KEY = "avenor:mdai-model-governance:v1";
export const MODEL_GOVERNANCE_LIMIT = 40;

export type GovernanceEventType = "BENCHMARK" | "VALIDATION" | "WALK_FORWARD";
export interface ModelGovernanceEvent {
  id: string;
  type: GovernanceEventType;
  createdAt: number;
  source: "SYNTHETIC_ONLY";
  modelIds: string[];
  summary: Record<string, number>;
  notes: string[];
}
export interface ModelGovernanceRecord {
  schemaVersion: 1;
  updatedAt: number;
  events: ModelGovernanceEvent[];
}
export interface ModelGovernanceStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
const EMPTY: ModelGovernanceRecord = { schemaVersion: 1, updatedAt: 0, events: [] };
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const validEvent = (value: unknown): value is ModelGovernanceEvent => {
  if (!value || typeof value !== "object") return false;
  const event = value as Partial<ModelGovernanceEvent>;
  if (typeof event.id !== "string" || !/^[a-z0-9._-]{3,120}$/i.test(event.id)) return false;
  if (!["BENCHMARK", "VALIDATION", "WALK_FORWARD"].includes(String(event.type))) return false;
  if (!finite(event.createdAt) || event.createdAt <= 0 || event.source !== "SYNTHETIC_ONLY") return false;
  if (!Array.isArray(event.modelIds) || event.modelIds.length > 12
    || !event.modelIds.every((id) => typeof id === "string" && id.length > 0 && id.length <= 100)) return false;
  if (!event.summary || typeof event.summary !== "object"
    || Object.keys(event.summary).length < 1 || Object.keys(event.summary).length > 20
    || !Object.entries(event.summary).every(([key, value]) => /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(key) && finite(value))) return false;
  if (!Array.isArray(event.notes) || event.notes.length > 12
    || !event.notes.every((note) => typeof note === "string" && note.length <= 500)) return false;
  return true;
};

export function readModelGovernance(storage: ModelGovernanceStorage): ModelGovernanceRecord {
  try {
    const raw = storage.getItem(MODEL_GOVERNANCE_KEY);
    if (!raw) return { ...EMPTY, events: [] };
    const parsed = JSON.parse(raw) as Partial<ModelGovernanceRecord>;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.events)) return { ...EMPTY, events: [] };
    const events = parsed.events.filter(validEvent);
    const unique = new Map<string, ModelGovernanceEvent>();
    events.forEach((event) => unique.set(event.id, event));
    return {
      schemaVersion: 1,
      updatedAt: finite(parsed.updatedAt) && parsed.updatedAt > 0 ? parsed.updatedAt : 0,
      events: [...unique.values()].sort((a, b) => a.createdAt - b.createdAt).slice(-MODEL_GOVERNANCE_LIMIT),
    };
  } catch {
    return { ...EMPTY, events: [] };
  }
}

export function appendModelGovernanceEvent(
  storage: ModelGovernanceStorage,
  event: ModelGovernanceEvent,
): ModelGovernanceRecord {
  if (!validEvent(event)) throw new Error("Governance event failed schema or synthetic provenance validation.");
  const current = readModelGovernance(storage);
  const events = [...current.events.filter((item) => item.id !== event.id), event]
    .sort((a, b) => a.createdAt - b.createdAt).slice(-MODEL_GOVERNANCE_LIMIT);
  const next = { schemaVersion: 1 as const, updatedAt: Date.now(), events };
  storage.setItem(MODEL_GOVERNANCE_KEY, JSON.stringify(next));
  return next;
}

export function createBenchmarkGovernanceEvent(report: MLTrainingComparison): ModelGovernanceEvent {
  if (report.source !== "SYNTHETIC_ML_BENCHMARK" || !finite(report.generatedAt) || report.generatedAt <= 0
    || !Array.isArray(report.evaluations) || report.evaluations.length < 1 || report.evaluations.length > 12) {
    throw new Error("Only a valid synthetic benchmark can enter model governance history.");
  }
  const evaluations = report.evaluations;
  if (!Number.isInteger(report.datasetSize) || report.datasetSize <= 0
    || typeof report.selectedModelId !== "string"
    || !evaluations.some((item) => item.model?.id === report.selectedModelId)
    || evaluations.some((item) => !item.model?.id || !finite(item.test.accuracy)
      || item.test.accuracy < 0 || item.test.accuracy > 1 || !finite(item.test.macroF1)
      || item.test.macroF1 < 0 || item.test.macroF1 > 1 || !finite(item.validation.macroF1)
      || item.validation.macroF1 < 0 || item.validation.macroF1 > 1)) {
    throw new Error("Benchmark contains incomplete, out-of-range, or non-finite model metrics.");
  }
  return {
    id: "benchmark-" + report.generatedAt.toString(36) + "-" + report.selectedModelId,
    type: "BENCHMARK", createdAt: report.generatedAt, source: "SYNTHETIC_ONLY",
    modelIds: evaluations.map((item) => item.model.id),
    summary: {
      datasetSize: report.datasetSize,
      modelCount: evaluations.length,
      selectedTestAccuracy: evaluations.find((item) => item.model.id === report.selectedModelId)!.test.accuracy,
      selectedTestMacroF1: evaluations.find((item) => item.model.id === report.selectedModelId)!.test.macroF1,
      selectedValidationMacroF1: evaluations.find((item) => item.model.id === report.selectedModelId)!.validation.macroF1,
    },
    notes: ["Metrics are generated from synthetic labels and fixtures only.", ...report.limitations].slice(0, 12),
  };
}

export function createValidationGovernanceEvent(report: SyntheticModelValidationReport): ModelGovernanceEvent {
  if (report.source !== "SYNTHETIC_VALIDATION_ONLY" || !finite(report.generatedAt) || report.generatedAt <= 0
    || !report.modelId || !finite(report.temperature) || report.temperature <= 0
    || !Number.isInteger(report.testAfter.sampleCount) || report.testAfter.sampleCount <= 0
    || !finite(report.testAfter.accuracy) || report.testAfter.accuracy < 0 || report.testAfter.accuracy > 1
    || !finite(report.testAfter.expectedCalibrationError) || report.testAfter.expectedCalibrationError < 0 || report.testAfter.expectedCalibrationError > 1
    || !finite(report.testAfter.brierScore) || report.testAfter.brierScore < 0 || report.testAfter.brierScore > 2
    || !Array.isArray(report.driftScenarios) || report.driftScenarios.length !== 4
    || !report.driftScenarios.every((item) => finite(item.meanFeaturePsi) && item.meanFeaturePsi >= 0
      && finite(item.macroF1) && item.macroF1 >= 0 && item.macroF1 <= 1)) {
    throw new Error("Only a complete synthetic validation report can enter governance history.");
  }
  const combined = report.driftScenarios.find((item) => item.scenario === "COMBINED_SHIFT");
  return {
    id: "validation-" + report.generatedAt.toString(36) + "-" + report.modelId,
    type: "VALIDATION", createdAt: report.generatedAt, source: "SYNTHETIC_ONLY",
    modelIds: [report.modelId],
    summary: {
      testAccuracy: report.testAfter.accuracy,
      testEce: report.testAfter.expectedCalibrationError,
      testBrier: report.testAfter.brierScore,
      temperature: report.temperature,
      combinedDriftPsi: combined?.meanFeaturePsi ?? 0,
      combinedDriftMacroF1: combined?.macroF1 ?? 0,
    },
    notes: ["Calibration and drift results are synthetic diagnostics, not market performance.", ...report.limitations].slice(0, 12),
  };
}

export function createWalkForwardGovernanceEvent(report: SyntheticWalkForwardReport): ModelGovernanceEvent {
  if (report.source !== "SYNTHETIC_WALK_FORWARD_ONLY" || !finite(report.generatedAt) || report.generatedAt <= 0
    || !Number.isInteger(report.foldCount) || report.foldCount < 1 || report.folds.length !== report.foldCount
    || !report.summary.length || !report.summary.every((item) => finite(item.averageMacroF1)
      && item.averageMacroF1 >= 0 && item.averageMacroF1 <= 1 && finite(item.averageAccuracy)
      && item.averageAccuracy >= 0 && item.averageAccuracy <= 1 && finite(item.foldStability) && item.foldStability >= 0)) {
    throw new Error("Only a complete synthetic walk-forward report can enter governance history.");
  }
  const selected = report.summary.find((item) => item.algorithm === report.selectedAlgorithm);
  if (!selected) throw new Error("Selected walk-forward model is missing from the report.");
  return {
    id: "walkforward-" + report.generatedAt.toString(36) + "-" + report.selectedAlgorithm.toLowerCase(),
    type: "WALK_FORWARD", createdAt: report.generatedAt, source: "SYNTHETIC_ONLY",
    modelIds: [report.selectedAlgorithm],
    summary: {
      foldCount: report.foldCount,
      selectedAverageAccuracy: selected.averageAccuracy,
      selectedAverageMacroF1: selected.averageMacroF1,
      selectedFoldStability: selected.foldStability,
      evaluatedSamples: selected.totalSamples,
    },
    notes: ["Chronological validation uses generated synthetic samples only.", ...report.limitations].slice(0, 12),
  };
}

export function summarizeModelGovernance(record: ModelGovernanceRecord) {
  return {
    totalEvents: record.events.length,
    benchmarks: record.events.filter((event) => event.type === "BENCHMARK").length,
    validations: record.events.filter((event) => event.type === "VALIDATION").length,
    walkForwardRuns: record.events.filter((event) => event.type === "WALK_FORWARD").length,
    latestAt: record.events.at(-1)?.createdAt ?? null,
    uniqueModels: new Set(record.events.flatMap((event) => event.modelIds)).size,
  };
}
