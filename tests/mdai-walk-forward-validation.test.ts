import assert from "node:assert/strict";
import { test } from "node:test";
import { runSyntheticWalkForwardValidation } from "../src/lib/mdai/walk-forward-validation";

const now = 1_800_000_000_000;

test("walk-forward folds train strictly on the past and test the next unseen time window", () => {
  const report = runSyntheticWalkForwardValidation(now, 120);
  assert.equal(report.source, "SYNTHETIC_WALK_FORWARD_ONLY");
  assert.equal(report.chronology, "TRAIN_ON_PAST_TEST_ON_NEXT_WINDOW");
  assert.equal(report.foldCount, 4);
  assert.equal(report.folds.length, 4);
  for (const fold of report.folds) {
    assert.ok(fold.trainSamples > fold.testSamples);
    assert.ok(fold.trainEnd < fold.testStart, "no timestamp overlap or future-to-past leakage");
    assert.equal(fold.evaluations.length, 2);
    for (const evaluation of fold.evaluations) {
      assert.equal(evaluation.metrics.total, fold.testSamples);
      assert.ok(evaluation.metrics.accuracy >= 0 && evaluation.metrics.accuracy <= 1);
      assert.ok(evaluation.metrics.macroF1 >= 0 && evaluation.metrics.macroF1 <= 1);
    }
  }
  for (let index = 1; index < report.folds.length; index += 1) {
    assert.ok(report.folds[index].trainSamples > report.folds[index - 1].trainSamples);
    assert.ok(report.folds[index].testStart > report.folds[index - 1].testStart);
  }
});

test("compares both classifiers on identical chronological windows deterministically", () => {
  const first = runSyntheticWalkForwardValidation(now, 120);
  const second = runSyntheticWalkForwardValidation(now, 120);
  assert.deepEqual(first.summary, second.summary);
  assert.deepEqual(first.folds.map((fold) => fold.evaluations), second.folds.map((fold) => fold.evaluations));
  assert.deepEqual(first.summary.map((item) => item.algorithm).sort(), ["NEAREST_CENTROID", "SOFTMAX"]);
  for (const item of first.summary) {
    assert.equal(item.totalSamples, first.folds.reduce((sum, fold) => sum + fold.testSamples, 0));
    assert.ok(item.foldStability >= 0);
  }
});

test("rejects invalid walk-forward configuration", () => {
  assert.throws(() => runSyntheticWalkForwardValidation(now, 99), /between 100 and 1000/i);
  assert.throws(() => runSyntheticWalkForwardValidation(0, 120), /timestamp/i);
});
