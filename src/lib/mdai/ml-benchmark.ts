import { analyzeMarket } from "./market-analysis";
import type { Candle, MarketSnapshot, Timeframe, TrendState } from "./types";

export type MLClass = "BULLISH" | "BEARISH" | "NEUTRAL";
export type MLModelAlgorithm = "SOFTMAX" | "NEAREST_CENTROID";
export type MLFeatureVector = [number, number, number, number, number, number, number, number];
export const ML_FEATURE_NAMES = [
  "trendSpreadPct", "momentumPct", "averageRangePct", "rangeExpansion",
  "returnVolatilityPct", "upDownBalance", "volumeRatio", "closeLocation",
] as const;

export interface MLModel {
  id: string;
  algorithm: MLModelAlgorithm;
  version: string;
  trainedAt: number;
  featureNames: typeof ML_FEATURE_NAMES;
  means: MLFeatureVector;
  scales: MLFeatureVector;
  classes: MLClass[];
  weights?: number[][];
  bias?: number[];
  centroids?: number[][];
  source: "SYNTHETIC";
  simulationOnly: true;
}
export interface MLConfusion {
  actual: Record<MLClass, Record<MLClass, number>>;
}
export interface MLClassMetrics { support: number; correct: number; precision: number; recall: number; f1: number; }
export interface MLClassificationError {
  sampleId: string;
  actual: MLClass;
  predicted: MLClass;
  confidence: number;
  features: MLFeatureVector;
}
export interface MLModelMetrics {
  accuracy: number;
  macroF1: number;
  total: number;
  correct: number;
  confusion: MLConfusion;
  byClass: Record<MLClass, MLClassMetrics>;
  errors: MLClassificationError[];
}
export interface MLModelEvaluation {
  model: MLModel;
  validation: MLModelMetrics;
  test: MLModelMetrics;
}
export interface MLTrainingComparison {
  source: "SYNTHETIC_ML_BENCHMARK";
  generatedAt: number;
  datasetSize: number;
  splitCounts: { TRAIN: number; VALIDATION: number; TEST: number };
  featureNames: typeof ML_FEATURE_NAMES;
  evaluations: MLModelEvaluation[];
  selectedModelId: string;
  limitations: string[];
}
export interface MLPrediction {
  label: MLClass;
  confidence: number;
  probabilities: Record<MLClass, number>;
  source: "SYNTHETIC";
  simulationOnly: true;
}
type Split = "TRAIN" | "VALIDATION" | "TEST";
export interface MLSyntheticSample { id: string; label: MLClass; split: Split; timestamp: number; features: MLFeatureVector; }
type Sample = MLSyntheticSample;
const CLASSES: MLClass[] = ["BEARISH", "NEUTRAL", "BULLISH"];
const TIMEFRAME: Timeframe = "1h";
const INTERVAL = 3_600_000;
const argmax = (values: number[]) => values.indexOf(Math.max(...values));

function rng(seed: number) {
  let state = seed >>> 0;
  return () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4_294_967_296; };
}
function syntheticSnapshot(label: MLClass, seed: number, now: number): MarketSnapshot {
  const random = rng(seed);
  const base = 80 + random() * 40;
  const drift = label === "BULLISH" ? 0.12 + random() * 0.22
    : label === "BEARISH" ? -0.12 - random() * 0.22 : (random() - 0.5) * 0.025;
  const noise = label === "NEUTRAL" ? 0.12 + random() * 0.13 : 0.025 + random() * 0.13;
  const candles: Candle[] = [];
  let close = base;
  for (let i = 0; i < 96; i += 1) {
    const open = close + (random() - 0.5) * noise * 2;
    close = Math.max(3, base + drift * i + (random() - 0.5) * noise * 9);
    const range = (0.04 + random() * 0.13) * (i > 72 && label === "NEUTRAL" ? 1.5 : 1);
    candles.push({
      timestamp: now - (95 - i) * INTERVAL,
      open, close, high: Math.max(open, close) + range,
      low: Math.min(open, close) - range,
      volume: 700 + random() * 1700 + (label === "BULLISH" && close > open ? 500 : 0),
    });
  }
  return { symbol: "SYNTHETIC/ML", timeframe: TIMEFRAME, source: "SYNTHETIC", generatedAt: now, candles };
}

export function extractMLFeatures(snapshot: MarketSnapshot): MLFeatureVector {
  if (snapshot.source !== "SYNTHETIC") throw new Error("ML benchmark accepts SYNTHETIC snapshots only.");
  const market = analyzeMarket(snapshot);
  if (market.warnings.length || market.fastAverage === null || market.slowAverage === null
    || market.momentumPct === null || market.averageRangePct === null || market.slowAverage <= 0) {
    throw new Error("Snapshot failed feature extraction validation.");
  }
  const candles = snapshot.candles;
  const returns = candles.slice(1).map((candle, index) =>
    ((candle.close - candles[index].close) / Math.max(candles[index].close, 1e-9)) * 100);
  const meanReturn = returns.reduce((sum, value) => sum + value, 0) / Math.max(returns.length, 1);
  const returnVolatility = Math.sqrt(returns.reduce((sum, value) => sum + (value - meanReturn) ** 2, 0) / Math.max(returns.length, 1));
  const recent = candles.slice(-12);
  const recentRange = recent.reduce((sum, candle) => sum + (candle.high - candle.low) / candle.close * 100, 0) / recent.length;
  const avgVolume = candles.reduce((sum, candle) => sum + (candle.volume ?? 0), 0) / candles.length;
  const recentVolume = recent.reduce((sum, candle) => sum + (candle.volume ?? 0), 0) / recent.length;
  const up = candles.filter((candle) => candle.close > candle.open).length;
  const down = candles.filter((candle) => candle.close < candle.open).length;
  const last = candles[candles.length - 1];
  const lastRange = Math.max(last.high - last.low, 1e-9);
  const features: MLFeatureVector = [
    ((market.fastAverage - market.slowAverage) / market.slowAverage) * 100,
    market.momentumPct,
    market.averageRangePct,
    recentRange / Math.max(market.averageRangePct, 1e-9),
    returnVolatility,
    (up - down) / candles.length,
    recentVolume / Math.max(avgVolume, 1e-9),
    ((last.close - last.low) / lastRange) * 2 - 1,
  ];
  if (features.some((value) => !Number.isFinite(value))) throw new Error("Feature vector contains non-finite values.");
  return features;
}

function dataset(now: number, perClass: number): Sample[] {
  const rows: Sample[] = [];
  CLASSES.forEach((label, classIndex) => {
    for (let i = 0; i < perClass; i += 1) {
      const split: Split = i % 5 === 0 ? "TEST" : i % 5 === 1 ? "VALIDATION" : "TRAIN";
      const snapshot = syntheticSnapshot(label, 91_117 + classIndex * 91_009 + i * 131, now - i * INTERVAL);
      rows.push({ id: label.toLowerCase() + "-" + i, label, split, timestamp: snapshot.generatedAt, features: extractMLFeatures(snapshot) });
    }
  });
  return rows;
}
function fitScaler(rows: Sample[]) {
  const means = Array(8).fill(0) as MLFeatureVector;
  const scales = Array(8).fill(0) as MLFeatureVector;
  rows.forEach((row) => row.features.forEach((value, index) => { means[index] += value; }));
  means.forEach((_, index) => { means[index] /= rows.length; });
  rows.forEach((row) => row.features.forEach((value, index) => { scales[index] += (value - means[index]) ** 2; }));
  scales.forEach((_, index) => { scales[index] = Math.sqrt(scales[index] / rows.length) || 1; });
  return { means, scales };
}
function normalize(features: MLFeatureVector, means: MLFeatureVector, scales: MLFeatureVector) {
  return features.map((value, index) => (value - means[index]) / scales[index]);
}
function softmax(values: number[]) {
  const max = Math.max(...values);
  const exp = values.map((value) => Math.exp(value - max));
  const total = exp.reduce((sum, value) => sum + value, 0);
  return exp.map((value) => value / total);
}
function probabilities(features: MLFeatureVector, model: MLModel): number[] {
  const x = normalize(features, model.means, model.scales);
  if (model.algorithm === "SOFTMAX" && model.weights && model.bias) {
    return softmax(model.weights.map((weights, index) =>
      weights.reduce((sum, weight, feature) => sum + weight * x[feature], model.bias![index])));
  }
  if (model.centroids) {
    const distances = model.centroids.map((center) => Math.sqrt(center.reduce((sum, value, index) => sum + (x[index] - value) ** 2, 0)));
    return softmax(distances.map((distance) => -distance));
  }
  throw new Error("Model parameters are incomplete.");
}
export function predictWithMLModel(features: MLFeatureVector, model: MLModel): MLPrediction {
  const scores = probabilities(features, model);
  const index = argmax(scores);
  return {
    label: model.classes[index],
    confidence: scores[index],
    probabilities: Object.fromEntries(CLASSES.map((label, classIndex) => [label, scores[model.classes.indexOf(label)] ?? 0])) as Record<MLClass, number>,
    source: "SYNTHETIC", simulationOnly: true,
  };
}
function trainModel(algorithm: MLModelAlgorithm, rows: Sample[], scaler: ReturnType<typeof fitScaler>, now: number): MLModel {
  const classes = [...CLASSES];
  const model: MLModel = {
    id: algorithm.toLowerCase() + "-" + now.toString(36), algorithm, version: "1.0.0",
    trainedAt: now, featureNames: ML_FEATURE_NAMES, means: scaler.means, scales: scaler.scales,
    classes, source: "SYNTHETIC", simulationOnly: true,
  };
  const normalized = rows.map((row) => ({ ...row, x: normalize(row.features, scaler.means, scaler.scales) }));
  if (algorithm === "NEAREST_CENTROID") {
    model.centroids = classes.map((label) => {
      const subset = normalized.filter((row) => row.label === label);
      return Array.from({ length: 8 }, (_, index) =>
        subset.reduce((sum, row) => sum + row.x[index], 0) / Math.max(subset.length, 1));
    });
    return model;
  }
  const weights = classes.map(() => Array(8).fill(0));
  const bias = classes.map(() => 0);
  for (let epoch = 0; epoch < 220; epoch += 1) {
    const gradient = classes.map(() => Array(8).fill(0));
    const biasGradient = classes.map(() => 0);
    normalized.forEach((row) => {
      const p = softmax(weights.map((w, index) => w.reduce((sum, value, feature) => sum + value * row.x[feature], bias[index])));
      classes.forEach((label, index) => {
        const error = p[index] - (row.label === label ? 1 : 0);
        row.x.forEach((value, feature) => { gradient[index][feature] += error * value; });
        biasGradient[index] += error;
      });
    });
    const rate = 0.045 / normalized.length;
    classes.forEach((_, index) => {
      weights[index].forEach((weight, feature) => { weights[index][feature] -= rate * (gradient[index][feature] + 0.002 * weight); });
      bias[index] -= rate * biasGradient[index];
    });
  }
  model.weights = weights;
  model.bias = bias;
  return model;
}
function evaluate(rows: Sample[], model: MLModel): MLModelMetrics {
  const matrix = Object.fromEntries(CLASSES.map((actual) => [actual, Object.fromEntries(CLASSES.map((predicted) => [predicted, 0]))])) as MLConfusion["actual"];
  const byClass = Object.fromEntries(CLASSES.map((label) => [label, { support: 0, correct: 0, precision: 0, recall: 0, f1: 0 }])) as Record<MLClass, MLClassMetrics>;
  const errors: MLClassificationError[] = [];
  let correct = 0;
  rows.forEach((row) => {
    const prediction = predictWithMLModel(row.features, model);
    matrix[row.label][prediction.label] += 1;
    byClass[row.label].support += 1;
    if (prediction.label === row.label) { correct += 1; byClass[row.label].correct += 1; }
    else errors.push({ sampleId: row.id, actual: row.label, predicted: prediction.label, confidence: prediction.confidence, features: row.features });
  });
  CLASSES.forEach((label) => {
    const tp = matrix[label][label];
    const predictedCount = CLASSES.reduce((sum, actual) => sum + matrix[actual][label], 0);
    const support = byClass[label].support;
    const precision = predictedCount ? tp / predictedCount : 0;
    const recall = support ? tp / support : 0;
    byClass[label] = { ...byClass[label], precision, recall, f1: precision + recall ? 2 * precision * recall / (precision + recall) : 0 };
  });
  return {
    accuracy: rows.length ? correct / rows.length : 0,
    correct, total: rows.length, confusion: { actual: matrix }, byClass,
    macroF1: CLASSES.reduce((sum, label) => sum + byClass[label].f1, 0) / CLASSES.length,
    errors,
  };
}

export function trainSyntheticMLModelOnRows(
  rows: MLSyntheticSample[], algorithm: MLModelAlgorithm, trainedAt: number,
): MLModel {
  if (!rows.length || rows.some((row) => !Number.isFinite(row.timestamp) || row.timestamp <= 0)) {
    throw new Error("Training rows must contain valid synthetic timestamps.");
  }
  if (CLASSES.some((label) => !rows.some((row) => row.label === label))) {
    throw new Error("Walk-forward training requires examples from all three classes.");
  }
  const scaler = fitScaler(rows);
  return trainModel(algorithm, rows, scaler, trainedAt);
}

export function evaluateSyntheticMLRows(rows: MLSyntheticSample[], model: MLModel): MLModelMetrics {
  if (model.source !== "SYNTHETIC" || model.simulationOnly !== true) {
    throw new Error("Evaluation accepts SYNTHETIC simulation-only models.");
  }
  if (rows.some((row) => !Number.isFinite(row.timestamp) || row.timestamp <= 0)) {
    throw new Error("Evaluation rows must contain valid synthetic timestamps.");
  }
  return evaluate(rows, model);
}

export function generateSyntheticMLSamples(now = 1_800_000_000_000, samplesPerClass = 100): MLSyntheticSample[] {
  if (!Number.isFinite(now) || now <= 0) throw new Error("Sample timestamp must be positive.");
  if (!Number.isInteger(samplesPerClass) || samplesPerClass < 30 || samplesPerClass > 1000) throw new Error("samplesPerClass must be between 30 and 1000.");
  return dataset(now, samplesPerClass);
}

export function runSyntheticMLBenchmark(now = 1_800_000_000_000, samplesPerClass = 100): MLTrainingComparison {
  if (!Number.isFinite(now) || now <= 0) throw new Error("Benchmark timestamp must be positive.");
  if (!Number.isInteger(samplesPerClass) || samplesPerClass < 30 || samplesPerClass > 1000) throw new Error("samplesPerClass must be between 30 and 1000.");
  const rows = dataset(now, samplesPerClass);
  const train = rows.filter((row) => row.split === "TRAIN");
  const validation = rows.filter((row) => row.split === "VALIDATION");
  const test = rows.filter((row) => row.split === "TEST");
  const scaler = fitScaler(train);
  const evaluations = (["SOFTMAX", "NEAREST_CENTROID"] as const).map((algorithm) => {
    const model = trainModel(algorithm, train, scaler, now);
    return { model, validation: evaluate(validation, model), test: evaluate(test, model) };
  });
  const selected = evaluations.slice().sort((a, b) => b.validation.macroF1 - a.validation.macroF1 || b.validation.accuracy - a.validation.accuracy)[0];
  return {
    source: "SYNTHETIC_ML_BENCHMARK", generatedAt: now, datasetSize: rows.length,
    splitCounts: { TRAIN: train.length, VALIDATION: validation.length, TEST: test.length },
    featureNames: ML_FEATURE_NAMES, evaluations, selectedModelId: selected.model.id,
    limitations: [
      "Synthetic generator labels are scenario labels, not observed future outcomes.",
      "Validation macro-F1 selects the candidate; the test partition is reserved for final reporting.",
      "Metrics characterize artificial fixtures only and are not evidence of real-market performance.",
      "All models are simulation-only and cannot submit or authorize orders.",
    ],
  };
}

export function classifySnapshotWithML(snapshot: MarketSnapshot, model: MLModel): MLPrediction {
  if (snapshot.source !== "SYNTHETIC") throw new Error("ML bridge accepts SYNTHETIC snapshots only.");
  return predictWithMLModel(extractMLFeatures(snapshot), model);
}
