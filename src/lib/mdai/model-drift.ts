import type { SyntheticModelValidationReport } from "./ml-validation";

export const MODEL_DRIFT_KEY = "avenor:mdai-model-drift:v1";
export const MODEL_DRIFT_LIMIT = 40;
export type DriftSeverity = "CLEAR" | "WATCH" | "ALERT" | "BASELINE_REQUIRED";
export interface SyntheticDriftObservation {
  id: string;
  modelId: string;
  evaluatedAt: number;
  source: "SYNTHETIC_ONLY";
  accuracy: number;
  ece: number;
  brierScore: number;
  combinedPsi: number;
  combinedMacroF1: number;
}
export interface SyntheticDriftAssessment {
  modelId: string;
  evaluatedAt: number;
  severity: DriftSeverity;
  reasons: string[];
  current: SyntheticDriftObservation;
  previous: SyntheticDriftObservation | null;
}
export interface ModelDriftHistory {
  schemaVersion: 1;
  updatedAt: number;
  observations: SyntheticDriftObservation[];
  assessments: SyntheticDriftAssessment[];
}
export interface DriftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
const EMPTY: ModelDriftHistory = { schemaVersion: 1, updatedAt: 0, observations: [], assessments: [] };
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const validObservation = (value: unknown): value is SyntheticDriftObservation => {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<SyntheticDriftObservation>;
  return typeof item.id === "string" && item.id.length > 0 && typeof item.modelId === "string"
    && item.modelId.length > 0 && finite(item.evaluatedAt) && item.evaluatedAt > 0
    && item.source === "SYNTHETIC_ONLY"
    && finite(item.accuracy) && item.accuracy >= 0 && item.accuracy <= 1
    && finite(item.ece) && item.ece >= 0 && item.ece <= 1
    && finite(item.brierScore) && item.brierScore >= 0 && item.brierScore <= 2
    && finite(item.combinedPsi) && item.combinedPsi >= 0 && item.combinedPsi <= 10
    && finite(item.combinedMacroF1) && item.combinedMacroF1 >= 0 && item.combinedMacroF1 <= 1;
};
function validAssessment(value: unknown): value is SyntheticDriftAssessment {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<SyntheticDriftAssessment>;
  return typeof item.modelId === "string" && finite(item.evaluatedAt)
    && ["CLEAR", "WATCH", "ALERT", "BASELINE_REQUIRED"].includes(String(item.severity))
    && Array.isArray(item.reasons) && item.reasons.every((reason) => typeof reason === "string")
    && validObservation(item.current)
    && (item.previous === null || validObservation(item.previous));
}
export function readModelDriftHistory(storage: DriftStorage): ModelDriftHistory {
  try {
    const raw = storage.getItem(MODEL_DRIFT_KEY);
    if (!raw) return { ...EMPTY, observations: [], assessments: [] };
    const parsed = JSON.parse(raw) as Partial<ModelDriftHistory>;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.observations) || !Array.isArray(parsed.assessments)) {
      return { ...EMPTY, observations: [], assessments: [] };
    }
    return {
      schemaVersion: 1,
      updatedAt: finite(parsed.updatedAt) ? parsed.updatedAt : 0,
      observations: parsed.observations.filter(validObservation).sort((a, b) => a.evaluatedAt - b.evaluatedAt).slice(-MODEL_DRIFT_LIMIT),
      assessments: parsed.assessments.filter(validAssessment).sort((a, b) => a.evaluatedAt - b.evaluatedAt).slice(-MODEL_DRIFT_LIMIT),
    };
  } catch {
    return { ...EMPTY, observations: [], assessments: [] };
  }
}
export function createSyntheticDriftObservation(report: SyntheticModelValidationReport): SyntheticDriftObservation {
  if (report.source !== "SYNTHETIC_VALIDATION_ONLY" || !report.modelId
    || !finite(report.generatedAt) || report.generatedAt <= 0
    || !finite(report.testAfter.accuracy) || report.testAfter.accuracy < 0 || report.testAfter.accuracy > 1
    || !finite(report.testAfter.expectedCalibrationError) || report.testAfter.expectedCalibrationError < 0 || report.testAfter.expectedCalibrationError > 1
    || !finite(report.testAfter.brierScore) || report.testAfter.brierScore < 0 || report.testAfter.brierScore > 2) {
    throw new Error("Drift monitoring accepts complete synthetic validation reports only.");
  }
  const combined = report.driftScenarios.find((item) => item.scenario === "COMBINED_SHIFT");
  if (!combined || !finite(combined.meanFeaturePsi) || combined.meanFeaturePsi < 0
    || !finite(combined.macroF1) || combined.macroF1 < 0 || combined.macroF1 > 1) {
    throw new Error("Combined synthetic drift evidence is missing or invalid.");
  }
  return {
    id: report.modelId + "-" + report.generatedAt.toString(36),
    modelId: report.modelId, evaluatedAt: report.generatedAt, source: "SYNTHETIC_ONLY",
    accuracy: report.testAfter.accuracy, ece: report.testAfter.expectedCalibrationError,
    brierScore: report.testAfter.brierScore, combinedPsi: combined.meanFeaturePsi,
    combinedMacroF1: combined.macroF1,
  };
}
export function evaluateSyntheticDrift(
  current: SyntheticDriftObservation,
  previous: SyntheticDriftObservation | null = null,
): SyntheticDriftAssessment {
  if (!validObservation(current) || (previous && (!validObservation(previous) || previous.modelId !== current.modelId
    || previous.evaluatedAt >= current.evaluatedAt))) {
    throw new Error("Drift comparison requires valid, chronologically ordered synthetic observations for one model.");
  }
  const reasons: string[] = [];
  let severity: DriftSeverity = previous ? "CLEAR" : "BASELINE_REQUIRED";
  const raise = (level: "WATCH" | "ALERT", reason: string) => {
    reasons.push(reason);
    if (level === "ALERT" || (level === "WATCH" && (severity === "CLEAR" || severity === "BASELINE_REQUIRED"))) severity = level;
  };
  if (current.combinedPsi >= 0.25) raise("ALERT", "Combined-shift PSI reached or exceeded 0.25.");
  else if (current.combinedPsi >= 0.15) raise("WATCH", "Combined-shift PSI reached the 0.15 watch threshold.");
  if (current.ece >= 0.2) raise("ALERT", "Expected calibration error reached or exceeded 0.20.");
  else if (current.ece >= 0.12) raise("WATCH", "Expected calibration error reached the 0.12 watch threshold.");
  if (previous) {
    const accuracyDrop = previous.accuracy - current.accuracy;
    const f1Drop = previous.combinedMacroF1 - current.combinedMacroF1;
    const brierIncrease = current.brierScore - previous.brierScore;
    if (accuracyDrop >= 0.1) raise("ALERT", "Test accuracy dropped by at least 10 percentage points versus the previous synthetic run.");
    else if (accuracyDrop >= 0.05) raise("WATCH", "Test accuracy dropped by at least 5 percentage points versus the previous synthetic run.");
    if (f1Drop >= 0.1) raise("ALERT", "Combined-shift Macro-F1 dropped by at least 0.10 versus the previous synthetic run.");
    else if (f1Drop >= 0.05) raise("WATCH", "Combined-shift Macro-F1 dropped by at least 0.05 versus the previous synthetic run.");
    if (brierIncrease >= 0.1) raise("ALERT", "Brier score increased by at least 0.10 versus the previous synthetic run.");
    else if (brierIncrease >= 0.05) raise("WATCH", "Brier score increased by at least 0.05 versus the previous synthetic run.");
  } else {
    reasons.push("A second synthetic validation run is required to establish a per-model comparison baseline.");
  }
  if (severity === "CLEAR") reasons.push("No configured synthetic drift threshold was breached.");
  return { modelId: current.modelId, evaluatedAt: current.evaluatedAt, severity, reasons, current, previous };
}
export function recordSyntheticDriftObservation(
  storage: DriftStorage,
  report: SyntheticModelValidationReport,
): { history: ModelDriftHistory; assessment: SyntheticDriftAssessment } {
  const observation = createSyntheticDriftObservation(report);
  const current = readModelDriftHistory(storage);
  const previous = current.observations.filter((item) => item.modelId === observation.modelId
    && item.evaluatedAt < observation.evaluatedAt).at(-1) ?? null;
  const assessment = evaluateSyntheticDrift(observation, previous);
  const observations = [...current.observations.filter((item) => item.id !== observation.id), observation]
    .sort((a, b) => a.evaluatedAt - b.evaluatedAt).slice(-MODEL_DRIFT_LIMIT);
  const assessments = [...current.assessments.filter((item) => item.current.id !== observation.id), assessment]
    .sort((a, b) => a.evaluatedAt - b.evaluatedAt).slice(-MODEL_DRIFT_LIMIT);
  const history = { schemaVersion: 1 as const, updatedAt: Date.now(), observations, assessments };
  storage.setItem(MODEL_DRIFT_KEY, JSON.stringify(history));
  return { history, assessment };
}
export function summarizeModelDrift(history: ModelDriftHistory) {
  return {
    observations: history.observations.length,
    alerts: history.assessments.filter((item) => item.severity === "ALERT").length,
    watches: history.assessments.filter((item) => item.severity === "WATCH" || item.severity === "BASELINE_REQUIRED").length,
    latestAt: history.assessments.at(-1)?.evaluatedAt ?? null,
  };
}
