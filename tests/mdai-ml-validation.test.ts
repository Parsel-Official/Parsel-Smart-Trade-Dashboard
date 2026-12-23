import assert from "node:assert/strict";
import { test } from "node:test";
import { runSyntheticMLBenchmark } from "../src/lib/mdai/ml-benchmark";
import { runSyntheticModelValidation } from "../src/lib/mdai/ml-validation";

const now = 1_800_000_000_000;

test("calibrates synthetic confidence using validation and reports independent test reliability", () => {
  const benchmark = runSyntheticMLBenchmark(now, 60);
  const model = benchmark.evaluations.find((item) => item.model.id === benchmark.selectedModelId)!.model;
  const report = runSyntheticModelValidation(model, now, 60);
  assert.equal(report.source, "SYNTHETIC_VALIDATION_ONLY");
  assert.equal(report.modelId, model.id);
  assert.ok(Number.isFinite(report.temperature) && report.temperature > 0);
  assert.equal(report.validationBefore.sampleCount, 36);
  assert.equal(report.validationAfter.sampleCount, 36);
  assert.equal(report.testBefore.sampleCount, 36);
  assert.equal(report.testAfter.sampleCount, 36);
  assert.equal(report.testAfter.reliability.reduce((sum, bin) => sum + bin.count, 0), 36);
  for (const metric of [report.testBefore, report.testAfter]) {
    assert.ok(metric.brierScore >= 0 && metric.brierScore <= 2);
    assert.ok(metric.expectedCalibrationError >= 0 && metric.expectedCalibrationError <= 1);
    assert.ok(metric.accuracy >= 0 && metric.accuracy <= 1);
  }
});

test("runs deterministic feature-drift stress cases with PSI and quality metrics", () => {
  const benchmark = runSyntheticMLBenchmark(now, 60);
  const model = benchmark.evaluations.find((item) => item.model.id === benchmark.selectedModelId)!.model;
  const first = runSyntheticModelValidation(model, now, 60);
  const second = runSyntheticModelValidation(model, now, 60);
  assert.deepEqual(first.driftScenarios, second.driftScenarios);
  assert.deepEqual(first.driftScenarios.map((item) => item.scenario), [
    "VOLATILITY_SHIFT", "MOMENTUM_SHIFT", "VOLUME_SHIFT", "COMBINED_SHIFT",
  ]);
  for (const scenario of first.driftScenarios) {
    assert.equal(scenario.featureDrift.length, 8);
    assert.ok(scenario.meanFeaturePsi >= 0);
    assert.ok(scenario.driftedFeatures >= 0 && scenario.driftedFeatures <= 8);
    assert.ok(scenario.accuracy >= 0 && scenario.accuracy <= 1);
    assert.ok(scenario.macroF1 >= 0 && scenario.macroF1 <= 1);
  }
  assert.ok(first.driftScenarios.find((item) => item.scenario === "COMBINED_SHIFT")!.meanFeaturePsi > 0);
});

test("rejects models that are not explicitly simulation-only", () => {
  const benchmark = runSyntheticMLBenchmark(now, 60);
  const model = benchmark.evaluations[0].model;
  assert.throws(() => runSyntheticModelValidation({ ...model, source: "LIVE" } as never, now, 60), /SYNTHETIC simulation-only/i);
});
