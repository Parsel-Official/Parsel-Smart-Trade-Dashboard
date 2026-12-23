import {
  generateSyntheticMLSamples,
  predictWithMLModel,
  type MLClass,
  type MLFeatureVector,
  type MLModel,
  type MLSyntheticSample,
} from "./ml-benchmark";

const CLASSES: MLClass[] = ["BEARISH", "NEUTRAL", "BULLISH"];
const mean = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;

export interface CalibrationMetrics {
  sampleCount: number;
  accuracy: number;
  brierScore: number;
  expectedCalibrationError: number;
  meanConfidence: number;
  reliability: Array<{ bin: number; count: number; confidence: number; accuracy: number }>;
}
export interface DriftFeature {
  name: string;
  populationStabilityIndex: number;
}
export interface DriftScenarioResult {
  scenario: "VOLATILITY_SHIFT" | "MOMENTUM_SHIFT" | "VOLUME_SHIFT" | "COMBINED_SHIFT";
  accuracy: number;
  macroF1: number;
  brierScore: number;
  expectedCalibrationError: number;
  meanFeaturePsi: number;
  driftedFeatures: number;
  featureDrift: DriftFeature[];
}
export interface SyntheticModelValidationReport {
  source: "SYNTHETIC_VALIDATION_ONLY";
  generatedAt: number;
  modelId: string;
  temperature: number;
  validationBefore: CalibrationMetrics;
  validationAfter: CalibrationMetrics;
  testBefore: CalibrationMetrics;
  testAfter: CalibrationMetrics;
  driftScenarios: DriftScenarioResult[];
  limitations: string[];
}
interface ScoredRow {
  label: MLClass;
  probabilities: number[];
  features: MLFeatureVector;
}
function orderedProbabilities(row: MLSyntheticSample, model: MLModel): number[] {
  const prediction = predictWithMLModel(row.features, model);
  return CLASSES.map((label) => prediction.probabilities[label]);
}
function temperatureScale(probabilities: number[], temperature: number): number[] {
  const logits = probabilities.map((probability) => Math.log(Math.max(probability, 1e-12)) / temperature);
  const max = Math.max(...logits);
  const exp = logits.map((value) => Math.exp(value - max));
  const total = exp.reduce((sum, value) => sum + value, 0);
  return exp.map((value) => value / total);
}
function nll(rows: MLSyntheticSample[], model: MLModel, temperature: number): number {
  return mean(rows.map((row) => {
    const probabilities = temperatureScale(orderedProbabilities(row, model), temperature);
    return -Math.log(Math.max(probabilities[CLASSES.indexOf(row.label)], 1e-12));
  }));
}
function metrics(rows: ScoredRow[]): CalibrationMetrics {
  const bins = Array.from({ length: 10 }, (_, bin) => ({ bin, count: 0, confidenceSum: 0, correct: 0 }));
  let correct = 0;
  let brier = 0;
  let confidence = 0;
  rows.forEach((row) => {
    const predictedIndex = row.probabilities.indexOf(Math.max(...row.probabilities));
    const isCorrect = CLASSES[predictedIndex] === row.label;
    const topConfidence = row.probabilities[predictedIndex] ?? 0;
    if (isCorrect) correct += 1;
    confidence += topConfidence;
    row.probabilities.forEach((probability, index) => {
      brier += (probability - (index === CLASSES.indexOf(row.label) ? 1 : 0)) ** 2;
    });
    const binIndex = Math.min(9, Math.floor(topConfidence * 10));
    bins[binIndex].count += 1;
    bins[binIndex].confidenceSum += topConfidence;
    if (isCorrect) bins[binIndex].correct += 1;
  });
  const total = Math.max(rows.length, 1);
  const reliability = bins.map((bin) => ({
    bin: bin.bin, count: bin.count,
    confidence: bin.count ? bin.confidenceSum / bin.count : 0,
    accuracy: bin.count ? bin.correct / bin.count : 0,
  }));
  const ece = bins.reduce((sum, bin) => sum + bin.count / total
    * (bin.count ? Math.abs(bin.correct / bin.count - bin.confidenceSum / bin.count) : 0), 0);
  return {
    sampleCount: rows.length, accuracy: correct / total, brierScore: brier / total,
    expectedCalibrationError: ece, meanConfidence: confidence / total, reliability,
  };
}
function scoreRows(rows: MLSyntheticSample[], model: MLModel, temperature: number): ScoredRow[] {
  return rows.map((row) => ({
    label: row.label,
    probabilities: temperatureScale(orderedProbabilities(row, model), temperature),
    features: row.features,
  }));
}
function macroF1(rows: ScoredRow[]): number {
  const values = CLASSES.map((label) => {
    let tp = 0; let fp = 0; let fn = 0;
    rows.forEach((row) => {
      const predicted = CLASSES[row.probabilities.indexOf(Math.max(...row.probabilities))];
      if (predicted === label && row.label === label) tp += 1;
      else if (predicted === label) fp += 1;
      else if (row.label === label) fn += 1;
    });
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    return precision + recall ? 2 * precision * recall / (precision + recall) : 0;
  });
  return mean(values);
}
function shiftFeatures(features: MLFeatureVector, scenario: DriftScenarioResult["scenario"]): MLFeatureVector {
  const shifted = [...features] as MLFeatureVector;
  if (scenario === "VOLATILITY_SHIFT" || scenario === "COMBINED_SHIFT") {
    shifted[2] *= 1.9; shifted[3] *= 1.8; shifted[4] *= 2.1;
  }
  if (scenario === "MOMENTUM_SHIFT" || scenario === "COMBINED_SHIFT") {
    shifted[0] *= 0.45; shifted[1] *= 0.4; shifted[5] *= 0.55;
  }
  if (scenario === "VOLUME_SHIFT" || scenario === "COMBINED_SHIFT") shifted[6] *= 2.4;
  return shifted;
}
function psi(reference: number[], current: number[]): number {
  if (!reference.length || !current.length) return 0;
  const sorted = reference.slice().sort((a, b) => a - b);
  const quantile = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))];
  const cuts = [quantile(0.2), quantile(0.4), quantile(0.6), quantile(0.8)];
  const count = (values: number[], bucket: number) => values.filter((value) =>
    bucket === 0 ? value <= cuts[0] : bucket === 4 ? value > cuts[3]
      : value > cuts[bucket - 1] && value <= cuts[bucket]).length;
  let result = 0;
  for (let bucket = 0; bucket < 5; bucket += 1) {
    const expected = Math.max(count(reference, bucket) / reference.length, 0.0001);
    const actual = Math.max(count(current, bucket) / current.length, 0.0001);
    result += (actual - expected) * Math.log(actual / expected);
  }
  return result;
}
function driftEvaluation(
  baseline: MLSyntheticSample[], model: MLModel, temperature: number,
  scenario: DriftScenarioResult["scenario"],
): DriftScenarioResult {
  const shifted = baseline.map((row) => ({ ...row, features: shiftFeatures(row.features, scenario) }));
  const baselineRows = scoreRows(baseline, model, temperature);
  const shiftedRows = scoreRows(shifted, model, temperature);
  const before = metrics(baselineRows);
  const after = metrics(shiftedRows);
  const featureDrift = shifted[0].features.map((_, index) => ({
    name: model.featureNames[index],
    populationStabilityIndex: psi(baseline.map((row) => row.features[index]), shifted.map((row) => row.features[index])),
  }));
  const meanFeaturePsi = mean(featureDrift.map((item) => item.populationStabilityIndex));
  return {
    scenario, accuracy: after.accuracy, macroF1: macroF1(shiftedRows),
    brierScore: after.brierScore, expectedCalibrationError: after.expectedCalibrationError,
    meanFeaturePsi, driftedFeatures: featureDrift.filter((item) => item.populationStabilityIndex >= 0.2).length,
    featureDrift,
  };
}

export function runSyntheticModelValidation(
  model: MLModel, now = 1_800_000_000_000, samplesPerClass = 100,
): SyntheticModelValidationReport {
  if (model.source !== "SYNTHETIC" || model.simulationOnly !== true) {
    throw new Error("Validation accepts SYNTHETIC simulation-only models.");
  }
  const samples = generateSyntheticMLSamples(now, samplesPerClass);
  const validation = samples.filter((row) => row.split === "VALIDATION");
  const test = samples.filter((row) => row.split === "TEST");
  let bestTemperature = 1;
  let bestLoss = Number.POSITIVE_INFINITY;
  for (let step = 0; step <= 80; step += 1) {
    const temperature = Math.exp(-1 + step * 0.025);
    const loss = nll(validation, model, temperature);
    if (loss < bestLoss) { bestLoss = loss; bestTemperature = temperature; }
  }
  const validationBefore = metrics(scoreRows(validation, model, 1));
  const validationAfter = metrics(scoreRows(validation, model, bestTemperature));
  const testBefore = metrics(scoreRows(test, model, 1));
  const testAfter = metrics(scoreRows(test, model, bestTemperature));
  const driftScenarios = (["VOLATILITY_SHIFT", "MOMENTUM_SHIFT", "VOLUME_SHIFT", "COMBINED_SHIFT"] as const)
    .map((scenario) => driftEvaluation(test, model, bestTemperature, scenario));
  return {
    source: "SYNTHETIC_VALIDATION_ONLY", generatedAt: now, modelId: model.id,
    temperature: bestTemperature, validationBefore, validationAfter, testBefore, testAfter, driftScenarios,
    limitations: [
      "Temperature is fitted on the validation partition only; the test partition is kept separate.",
      "Drift cases are controlled feature perturbations, not observed market regime changes.",
      "Calibration and PSI thresholds are diagnostic indicators on synthetic fixtures only.",
      "No real-market predictive validity, investment signal, or execution permission is established.",
    ],
  };
}
