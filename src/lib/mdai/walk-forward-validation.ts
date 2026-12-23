import {
  evaluateSyntheticMLRows,
  generateSyntheticMLSamples,
  trainSyntheticMLModelOnRows,
  type MLModelAlgorithm,
  type MLModelMetrics,
} from "./ml-benchmark";

const ALGORITHMS: MLModelAlgorithm[] = ["SOFTMAX", "NEAREST_CENTROID"];
const FOLD_COUNT = 4;
const TRAIN_START_FRACTION = 0.4;
const TEST_BLOCK_FRACTION = 0.12;

export interface WalkForwardFoldResult {
  fold: number;
  trainSamples: number;
  testSamples: number;
  trainStart: number;
  trainEnd: number;
  testStart: number;
  testEnd: number;
  evaluations: Array<{ algorithm: MLModelAlgorithm; metrics: MLModelMetrics }>;
}
export interface WalkForwardAlgorithmSummary {
  algorithm: MLModelAlgorithm;
  averageAccuracy: number;
  averageMacroF1: number;
  totalCorrect: number;
  totalSamples: number;
  foldStability: number;
}
export interface SyntheticWalkForwardReport {
  source: "SYNTHETIC_WALK_FORWARD_ONLY";
  generatedAt: number;
  samplesPerClass: number;
  foldCount: number;
  chronology: "TRAIN_ON_PAST_TEST_ON_NEXT_WINDOW";
  folds: WalkForwardFoldResult[];
  summary: WalkForwardAlgorithmSummary[];
  selectedAlgorithm: MLModelAlgorithm;
  limitations: string[];
}
const average = (values: number[]) => values.length
  ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
const standardDeviation = (values: number[]) => {
  const center = average(values);
  return Math.sqrt(average(values.map((value) => (value - center) ** 2)));
};

export function runSyntheticWalkForwardValidation(
  now = 1_800_000_000_000,
  samplesPerClass = 150,
): SyntheticWalkForwardReport {
  if (!Number.isFinite(now) || now <= 0) throw new Error("Walk-forward timestamp must be positive.");
  if (!Number.isInteger(samplesPerClass) || samplesPerClass < 100 || samplesPerClass > 1000) {
    throw new Error("Walk-forward samplesPerClass must be between 100 and 1000.");
  }
  const rows = generateSyntheticMLSamples(now, samplesPerClass);
  const timestamps = [...new Set(rows.map((row) => row.timestamp))].sort((a, b) => a - b);
  const folds: WalkForwardFoldResult[] = [];

  for (let foldIndex = 0; foldIndex < FOLD_COUNT; foldIndex += 1) {
    const trainEndIndex = Math.floor(timestamps.length * (TRAIN_START_FRACTION + foldIndex * TEST_BLOCK_FRACTION));
    const testEndIndex = Math.floor(timestamps.length * (TRAIN_START_FRACTION + (foldIndex + 1) * TEST_BLOCK_FRACTION));
    const trainTimes = new Set(timestamps.slice(0, trainEndIndex));
    const testTimes = new Set(timestamps.slice(trainEndIndex, testEndIndex));
    const trainRows = rows.filter((row) => trainTimes.has(row.timestamp));
    const testRows = rows.filter((row) => testTimes.has(row.timestamp));
    if (!trainRows.length || !testRows.length) throw new Error("Walk-forward fold produced an empty partition.");

    const evaluations = ALGORITHMS.map((algorithm) => {
      const model = trainSyntheticMLModelOnRows(trainRows, algorithm, trainRows[trainRows.length - 1].timestamp);
      return { algorithm, metrics: evaluateSyntheticMLRows(testRows, model) };
    });
    folds.push({
      fold: foldIndex + 1, trainSamples: trainRows.length, testSamples: testRows.length,
      trainStart: Math.min(...trainRows.map((row) => row.timestamp)),
      trainEnd: Math.max(...trainRows.map((row) => row.timestamp)),
      testStart: Math.min(...testRows.map((row) => row.timestamp)),
      testEnd: Math.max(...testRows.map((row) => row.timestamp)),
      evaluations,
    });
  }

  const summary = ALGORITHMS.map((algorithm) => {
    const metrics = folds.map((fold) => fold.evaluations.find((item) => item.algorithm === algorithm)!.metrics);
    const accuracies = metrics.map((item) => item.accuracy);
    const f1s = metrics.map((item) => item.macroF1);
    return {
      algorithm, averageAccuracy: average(accuracies), averageMacroF1: average(f1s),
      totalCorrect: metrics.reduce((sum, item) => sum + item.correct, 0),
      totalSamples: metrics.reduce((sum, item) => sum + item.total, 0),
      foldStability: standardDeviation(f1s),
    };
  }).sort((a, b) => b.averageMacroF1 - a.averageMacroF1 || b.averageAccuracy - a.averageAccuracy);

  return {
    source: "SYNTHETIC_WALK_FORWARD_ONLY", generatedAt: now, samplesPerClass,
    foldCount: FOLD_COUNT, chronology: "TRAIN_ON_PAST_TEST_ON_NEXT_WINDOW",
    folds, summary, selectedAlgorithm: summary[0].algorithm,
    limitations: [
      "Each fold trains only on earlier timestamps and tests on the immediately following unseen time window.",
      "Feature scaling is fitted independently on each fold's training partition; no future samples enter training.",
      "All samples and class labels are synthetic generator outputs, not historical market observations.",
      "Fold stability is the standard deviation of Macro-F1 across four windows; it is descriptive, not a confidence interval.",
      "No real-market predictive validity, investment signal, or live execution permission is established.",
    ],
  };
}
