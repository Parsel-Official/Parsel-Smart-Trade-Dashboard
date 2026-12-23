import assert from "node:assert/strict";
import { test } from "node:test";
import { createSyntheticSnapshot } from "../src/lib/mdai/demo-fixtures";
import { classifySyntheticSnapshot, trainSyntheticMDAIModel } from "../src/lib/mdai/synthetic-training";

const fixedNow = 1_800_000_000_000;

test("trains a deterministic synthetic-only classifier with isolated splits", () => {
  const first = trainSyntheticMDAIModel(fixedNow, 60);
  const second = trainSyntheticMDAIModel(fixedNow, 60);
  assert.equal(first.source, "SYNTHETIC_TRAINING_PIPELINE");
  assert.equal(first.datasetSize, 180);
  assert.deepEqual(first.splitCounts, { TRAIN: 108, VALIDATION: 36, TEST: 36 });
  assert.deepEqual(first.metrics, second.metrics);
  assert.deepEqual(first.model.weights, second.model.weights);
  assert.equal(first.model.source, "SYNTHETIC");
  assert.equal(first.model.simulationOnly, true);
  assert.equal(first.metrics.test.total, 36);
  assert.ok(first.metrics.test.accuracy >= 0.8);
});

test("classifies synthetic fixtures and rejects non-synthetic snapshots", () => {
  const report = trainSyntheticMDAIModel(fixedNow, 80);
  const bull = createSyntheticSnapshot("DEMO", "1h", "bull", fixedNow);
  const bear = createSyntheticSnapshot("DEMO", "1h", "bear", fixedNow);
  assert.equal(classifySyntheticSnapshot(bull, report.model).label, "BULLISH");
  assert.equal(classifySyntheticSnapshot(bear, report.model).label, "BEARISH");
  assert.throws(() => classifySyntheticSnapshot({ ...bull, source: "HISTORICAL_FIXTURE" }, report.model), /SYNTHETIC snapshots only/i);
});

test("rejects invalid training configuration", () => {
  assert.throws(() => trainSyntheticMDAIModel(0), /timestamp must be positive/i);
  assert.throws(() => trainSyntheticMDAIModel(fixedNow, 10), /between 20 and 1000/i);
});
