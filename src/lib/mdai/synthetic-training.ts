import { analyzeMarket } from "./market-analysis";
import type { Candle, MarketSnapshot, Timeframe, TrendState } from "./types";

export type SyntheticTrainingLabel = "BULLISH" | "BEARISH" | "NEUTRAL";
type FeatureVector = [number, number, number];
type Split = "TRAIN" | "VALIDATION" | "TEST";

export interface SyntheticTrainingSample {
  id: string;
  source: "SYNTHETIC";
  label: SyntheticTrainingLabel;
  split: Split;
  features: FeatureVector;
}

export interface SyntheticTrainingMetrics {
  accuracy: number;
  correct: number;
  total: number;
  byClass: Record<SyntheticTrainingLabel, { correct: number; total: number; accuracy: number }>;
  confusion: Record<SyntheticTrainingLabel, Record<SyntheticTrainingLabel, number>>;
}

export interface SyntheticMDAIModel {
  modelType: "SYNTHETIC_SOFTMAX_CLASSIFIER";
  version: "0.1.0";
  trainedAt: number;
  featureNames: ["trendSpreadPct", "momentumPct", "averageRangePct"];
  means: FeatureVector;
  scales: FeatureVector;
  classes: SyntheticTrainingLabel[];
  weights: number[][];
  bias: number[];
  epochs: number;
  learningRate: number;
  source: "SYNTHETIC";
  simulationOnly: true;
}

export interface SyntheticTrainingReport {
  source: "SYNTHETIC_TRAINING_PIPELINE";
  generatedAt: number;
  datasetSize: number;
  splitCounts: Record<Split, number>;
  metrics: { validation: SyntheticTrainingMetrics; test: SyntheticTrainingMetrics };
  model: SyntheticMDAIModel;
  limitations: string[];
}

const classes: SyntheticTrainingLabel[] = ["BEARISH", "NEUTRAL", "BULLISH"];
const timeframe: Timeframe = "1h";
const intervalMs = 60 * 60_000;

function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4_294_967_296;
  };
}

function makeSnapshot(label: SyntheticTrainingLabel, seed: number, now: number): MarketSnapshot {
  const rand = random(seed);
  const count = 80;
  const base = 90 + rand() * 30;
  const slope = label === "BULLISH" ? 0.18 + rand() * 0.16
    : label === "BEARISH" ? -0.18 - rand() * 0.16 : (rand() - 0.5) * 0.025;
  const noise = 0.015 + rand() * 0.09;
  const spread = 0.06 + rand() * 0.12;
  const candles: Candle[] = [];
  let previous = base;
  for (let index = 0; index < count; index += 1) {
    const close = Math.max(5, base + slope * index + (rand() - 0.5) * noise * 8);
    const open = previous + (rand() - 0.5) * noise * 2;
    candles.push({
      timestamp: now - (count - 1 - index) * intervalMs,
      open,
      high: Math.max(open, close) + spread,
      low: Math.min(open, close) - spread,
      close,
      volume: 500 + Math.round(rand() * 2_000),
    });
    previous = close;
  }
  return { symbol: "SYNTHETIC/DEMO", timeframe, source: "SYNTHETIC", generatedAt: now, candles };
}

function extractFeatures(snapshot: MarketSnapshot): FeatureVector {
  const market = analyzeMarket(snapshot);
  if (market.warnings.length || market.fastAverage === null || market.slowAverage === null
    || market.momentumPct === null || market.averageRangePct === null || market.slowAverage === 0) {
    throw new Error("Synthetic training sample failed market-data validation.");
  }
  return [
    ((market.fastAverage - market.slowAverage) / market.slowAverage) * 100,
    market.momentumPct,
    market.averageRangePct,
  ];
}

function buildDataset(now: number, samplesPerClass: number): SyntheticTrainingSample[] {
  const rows: SyntheticTrainingSample[] = [];
  classes.forEach((label, classIndex) => {
    for (let index = 0; index < samplesPerClass; index += 1) {
      const id = `${label.toLowerCase()}-${String(index).padStart(3, "0")}`;
      const snapshot = makeSnapshot(label, 71_003 + classIndex * 100_003 + index * 97, now - index * intervalMs);
      const split: Split = index % 5 === 0 ? "TEST" : index % 5 === 1 ? "VALIDATION" : "TRAIN";
      rows.push({ id, source: "SYNTHETIC", label, split, features: extractFeatures(snapshot) });
    }
  });
  return rows;
}

function softmax(logits: number[]): number[] {
  const max = Math.max(...logits);
  const exps = logits.map((value) => Math.exp(value - max));
  const total = exps.reduce((sum, value) => sum + value, 0);
  return exps.map((value) => value / total);
}

function normalize(rows: SyntheticTrainingSample[]) {
  const means: FeatureVector = [0, 0, 0];
  const scales: FeatureVector = [0, 0, 0];
  rows.forEach((row) => row.features.forEach((value, index) => { means[index] += value; }));
  means.forEach((_, index) => { means[index] /= rows.length; });
  rows.forEach((row) => row.features.forEach((value, index) => {
    scales[index] += (value - means[index]) ** 2;
  }));
  scales.forEach((_, index) => { scales[index] = Math.sqrt(scales[index] / rows.length) || 1; });
  return { means, scales };
}

function predict(features: FeatureVector, model: Pick<SyntheticMDAIModel, "means" | "scales" | "weights" | "bias" | "classes">): SyntheticTrainingLabel {
  const normalized = features.map((value, index) => (value - model.means[index]) / model.scales[index]);
  const probabilities = softmax(model.weights.map((weights, classIndex) =>
    weights.reduce((sum, weight, index) => sum + weight * normalized[index], model.bias[classIndex]),
  ));
  return model.classes[probabilities.indexOf(Math.max(...probabilities))];
}

function evaluate(rows: SyntheticTrainingSample[], model: SyntheticMDAIModel): SyntheticTrainingMetrics {
  const confusion = Object.fromEntries(classes.map((actual) => [
    actual, Object.fromEntries(classes.map((predicted) => [predicted, 0])),
  ])) as SyntheticTrainingMetrics["confusion"];
  const byClass = Object.fromEntries(classes.map((label) => [label, { correct: 0, total: 0, accuracy: 0 }])) as SyntheticTrainingMetrics["byClass"];
  let correct = 0;
  rows.forEach((row) => {
    const predicted = predict(row.features, model);
    confusion[row.label][predicted] += 1;
    byClass[row.label].total += 1;
    if (predicted === row.label) { correct += 1; byClass[row.label].correct += 1; }
  });
  classes.forEach((label) => {
    byClass[label].accuracy = byClass[label].total ? byClass[label].correct / byClass[label].total : 0;
  });
  return { accuracy: rows.length ? correct / rows.length : 0, correct, total: rows.length, byClass, confusion };
}

/** Trains and evaluates a small classifier using generated fixtures only. */
export function trainSyntheticMDAIModel(now = 1_800_000_000_000, samplesPerClass = 100): SyntheticTrainingReport {
  if (!Number.isFinite(now) || now <= 0) throw new Error("Training timestamp must be positive.");
  if (!Number.isInteger(samplesPerClass) || samplesPerClass < 20 || samplesPerClass > 1_000) {
    throw new Error("samplesPerClass must be an integer between 20 and 1000.");
  }

  const dataset = buildDataset(now, samplesPerClass);
  const training = dataset.filter((row) => row.split === "TRAIN");
  const validation = dataset.filter((row) => row.split === "VALIDATION");
  const test = dataset.filter((row) => row.split === "TEST");
  const { means, scales } = normalize(training);
  const weights = classes.map(() => [0, 0, 0]);
  const bias = classes.map(() => 0);
  const epochs = 160;
  const learningRate = 0.08;
  const regularization = 0.001;

  for (let epoch = 0; epoch < epochs; epoch += 1) {
    const gradients = classes.map(() => [0, 0, 0]);
    const biasGradients = classes.map(() => 0);
    training.forEach((row) => {
      const x = row.features.map((value, index) => (value - means[index]) / scales[index]);
      const probabilities = softmax(weights.map((classWeights, classIndex) =>
        classWeights.reduce((sum, weight, index) => sum + weight * x[index], bias[classIndex]),
      ));
      classes.forEach((label, classIndex) => {
        const error = probabilities[classIndex] - (row.label === label ? 1 : 0);
        x.forEach((value, featureIndex) => { gradients[classIndex][featureIndex] += error * value; });
        biasGradients[classIndex] += error;
      });
    });
    const rate = learningRate / training.length;
    classes.forEach((_, classIndex) => {
      weights[classIndex].forEach((weight, featureIndex) => {
        weights[classIndex][featureIndex] -= rate * (gradients[classIndex][featureIndex] + regularization * weight);
      });
      bias[classIndex] -= rate * biasGradients[classIndex];
    });
  }

  const model: SyntheticMDAIModel = {
    modelType: "SYNTHETIC_SOFTMAX_CLASSIFIER", version: "0.1.0", trainedAt: now,
    featureNames: ["trendSpreadPct", "momentumPct", "averageRangePct"],
    means, scales, classes: [...classes], weights, bias, epochs, learningRate,
    source: "SYNTHETIC", simulationOnly: true,
  };
  const splitCounts = {
    TRAIN: training.length, VALIDATION: validation.length, TEST: test.length,
  };
  return {
    source: "SYNTHETIC_TRAINING_PIPELINE", generatedAt: now, datasetSize: dataset.length,
    splitCounts, metrics: { validation: evaluate(validation, model), test: evaluate(test, model) },
    model,
    limitations: [
      "All samples are generated synthetic fixtures; no real or public market data is used.",
      "Labels describe the generator scenario, not future market outcomes.",
      "Metrics measure separation of artificial patterns only and do not establish real-market predictive ability.",
      "The model is isolated from Smart Trading and cannot create or execute orders.",
      "SIMULATION_ONLY; executionAllowed remains false.",
    ],
  };
}

export function classifySyntheticSnapshot(snapshot: MarketSnapshot, model: SyntheticMDAIModel): {
  label: TrendState;
  source: "SYNTHETIC";
  simulationOnly: true;
} {
  if (snapshot.source !== "SYNTHETIC") throw new Error("The synthetic model accepts SYNTHETIC snapshots only.");
  const prediction = predict(extractFeatures(snapshot), model);
  return { label: prediction, source: "SYNTHETIC", simulationOnly: true };
}
