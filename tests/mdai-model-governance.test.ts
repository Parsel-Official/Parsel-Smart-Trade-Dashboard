import assert from "node:assert/strict";
import { test } from "node:test";
import { runSyntheticMLBenchmark } from "../src/lib/mdai/ml-benchmark";
import { runSyntheticModelValidation } from "../src/lib/mdai/ml-validation";
import { runSyntheticWalkForwardValidation } from "../src/lib/mdai/walk-forward-validation";
import {
  MODEL_GOVERNANCE_KEY,
  MODEL_GOVERNANCE_LIMIT,
  appendModelGovernanceEvent,
  createBenchmarkGovernanceEvent,
  createValidationGovernanceEvent,
  createWalkForwardGovernanceEvent,
  readModelGovernance,
  summarizeModelGovernance,
} from "../src/lib/mdai/model-governance";

class MemoryStorage {
  values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
}
const now = 1_800_000_000_000;

test("persists benchmark, validation and walk-forward governance events", () => {
  const storage = new MemoryStorage();
  const benchmark = runSyntheticMLBenchmark(now, 60);
  const validation = runSyntheticModelValidation(benchmark.evaluations[0].model, now + 1, 60);
  const walkForward = runSyntheticWalkForwardValidation(now + 2, 120);
  let record = appendModelGovernanceEvent(storage, createBenchmarkGovernanceEvent(benchmark));
  record = appendModelGovernanceEvent(storage, createValidationGovernanceEvent(validation));
  record = appendModelGovernanceEvent(storage, createWalkForwardGovernanceEvent(walkForward));
  assert.equal(record.events.length, 3);
  assert.deepEqual(record.events.map((event) => event.type), ["BENCHMARK", "VALIDATION", "WALK_FORWARD"]);
  assert.equal(readModelGovernance(storage).events.length, 3);
  assert.deepEqual(summarizeModelGovernance(record), {
    totalEvents: 3, benchmarks: 1, validations: 1, walkForwardRuns: 1,
    latestAt: now + 2, uniqueModels: 3,
  });
});

test("rejects non-synthetic, malformed and non-finite governance events without writing", () => {
  const storage = new MemoryStorage();
  const event = createBenchmarkGovernanceEvent(runSyntheticMLBenchmark(now, 60));
  const valid = appendModelGovernanceEvent(storage, event);
  assert.throws(() => appendModelGovernanceEvent(storage, { ...event, source: "LIVE" } as never), /synthetic provenance/i);
  assert.throws(() => appendModelGovernanceEvent(storage, { ...event, summary: { accuracy: Number.NaN } }), /synthetic provenance/i);
  assert.throws(() => createBenchmarkGovernanceEvent({ ...runSyntheticMLBenchmark(now, 60), source: "LIVE" } as never), /synthetic benchmark/i);
  assert.equal(readModelGovernance(storage).events.length, valid.events.length);
});

test("deduplicates event ids, sorts by time and enforces bounded history", () => {
  const storage = new MemoryStorage();
  const base = createBenchmarkGovernanceEvent(runSyntheticMLBenchmark(now, 60));
  appendModelGovernanceEvent(storage, { ...base, createdAt: now + 10 });
  appendModelGovernanceEvent(storage, { ...base, createdAt: now + 20, summary: { ...base.summary, datasetSize: 999 } });
  assert.equal(readModelGovernance(storage).events.length, 1);
  assert.equal(readModelGovernance(storage).events[0].summary.datasetSize, 999);
  for (let index = 0; index < MODEL_GOVERNANCE_LIMIT + 5; index += 1) {
    appendModelGovernanceEvent(storage, { ...base, id: "event-" + index, createdAt: now + 100 + index });
  }
  const record = readModelGovernance(storage);
  assert.equal(record.events.length, MODEL_GOVERNANCE_LIMIT);
  assert.ok(record.events[0].createdAt < record.events.at(-1)!.createdAt);
});

test("recovers from corrupt storage and filters malformed nested events", () => {
  const storage = new MemoryStorage();
  storage.setItem(MODEL_GOVERNANCE_KEY, "{broken");
  assert.equal(readModelGovernance(storage).events.length, 0);
  storage.setItem(MODEL_GOVERNANCE_KEY, JSON.stringify({
    schemaVersion: 1, updatedAt: now,
    events: [{ id: "valid-event", type: "BENCHMARK", createdAt: now, source: "SYNTHETIC_ONLY",
      modelIds: ["model-a"], summary: { accuracy: 0.5 }, notes: ["synthetic"] },
    { id: "bad-event", type: "BENCHMARK", createdAt: now, source: "LIVE",
      modelIds: ["model-b"], summary: { accuracy: 0.5 }, notes: [] }],
  }));
  const recovered = readModelGovernance(storage);
  assert.equal(recovered.events.length, 1);
  assert.equal(recovered.events[0].id, "valid-event");
});

test("rejects incomplete benchmark selections and out-of-range evaluation metrics", () => {
  const report = runSyntheticMLBenchmark(now, 60);
  assert.throws(() => createBenchmarkGovernanceEvent({ ...report, selectedModelId: "missing-model" }), /incomplete|out-of-range/i);
  const evaluations = report.evaluations.map((item, index) => index === 0
    ? { ...item, test: { ...item.test, accuracy: 1.5 } } : item);
  assert.throws(() => createBenchmarkGovernanceEvent({ ...report, evaluations }), /incomplete|out-of-range/i);
});

test("rejects malformed calibration and walk-forward governance reports", () => {
  const benchmark = runSyntheticMLBenchmark(now, 60);
  const validation = runSyntheticModelValidation(benchmark.evaluations[0].model, now + 1, 60);
  assert.throws(() => createValidationGovernanceEvent({ ...validation, temperature: Number.NaN }), /complete synthetic validation/i);
  assert.throws(() => createValidationGovernanceEvent({ ...validation, testAfter: { ...validation.testAfter, accuracy: 2 } }), /complete synthetic validation/i);
  const walkForward = runSyntheticWalkForwardValidation(now + 2, 120);
  assert.throws(() => createWalkForwardGovernanceEvent({ ...walkForward, foldCount: 0 }), /complete synthetic walk-forward/i);
  assert.throws(() => createWalkForwardGovernanceEvent({ ...walkForward, summary: [{ ...walkForward.summary[0], averageMacroF1: -0.1 }] }), /complete synthetic walk-forward/i);
});
