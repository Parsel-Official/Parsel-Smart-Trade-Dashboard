import assert from "node:assert/strict";
import { test } from "node:test";
import { runScenarioReplay } from "../src/lib/mdai/scenario-replay";

test("runs the complete deterministic scenario and timeframe matrix", () => {
  const report = runScenarioReplay("BTC/USD", 1_800_000_000_000);
  assert.equal(report.source, "SYNTHETIC_SCENARIO_REPLAY");
  assert.equal(report.scenariosRun, 15);
  assert.equal(report.rows.length, 15);
  assert.equal(report.conservative.wait, 15);
  assert.equal(report.balanced.wait, 5);
  assert.equal(report.conservative.buy, 0);
  assert.equal(report.balanced.buy, 5);
  assert.equal(report.conservative.sell, 0);
  assert.equal(report.balanced.sell, 5);
});

test("compares the configured risk gates using identical synthetic proposals", () => {
  const report = runScenarioReplay("ETH/USD", 1_800_000_000_000);
  assert.equal(report.conservative.riskRejected, 10);
  assert.equal(report.conservative.riskApproved, 0);
  assert.equal(report.balanced.riskRejected, 0);
  assert.equal(report.balanced.riskApproved, 10);
});

test("uses the requested symbol and keeps every result simulation-only", () => {
  const report = runScenarioReplay("eth/usd", 1_800_000_000_000);
  assert.equal(report.symbol, "ETH/USD");
  assert.ok(report.rows.every((row) =>
    row.conservative.executionAllowed === false &&
    row.balanced.executionAllowed === false &&
    row.conservative.mode === "SIMULATION_ONLY" &&
    row.balanced.mode === "SIMULATION_ONLY"));
});

test("rejects invalid replay inputs", () => {
  assert.throws(() => runScenarioReplay(" ", 1_800_000_000_000), /symbol is required/i);
  assert.throws(() => runScenarioReplay("BTC/USD", 0), /timestamp must be positive/i);
});
