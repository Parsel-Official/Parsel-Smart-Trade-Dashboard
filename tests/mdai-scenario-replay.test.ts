import assert from "node:assert/strict";
import { test } from "node:test";
import { runScenarioReplay } from "../src/lib/mdai/scenario-replay";

const fixedNow = 1_800_000_000_000;

test("runs all synthetic stress scenarios across five timeframes", () => {
  const report = runScenarioReplay("BTC/USD", fixedNow);
  assert.equal(report.source, "SYNTHETIC_SCENARIO_REPLAY");
  assert.equal(report.scenariosRun, 45);
  assert.equal(report.rows.length, 45);
  assert.deepEqual(report.dataQuality, { valid: 35, insufficient: 5, invalid: 5 });
  assert.equal(new Set(report.rows.map((row) => row.scenario)).size, 9);
  assert.equal(new Set(report.rows.map((row) => row.timeframe)).size, 5);
});

test("compares risk profiles on identical snapshots and rejects oversized proposals conservatively", () => {
  const report = runScenarioReplay("ETH/USD", fixedNow);
  assert.equal(report.conservative.riskApproved, report.conservative.eligible);
  assert.equal(report.balanced.riskApproved, report.balanced.eligible);
  assert.ok(report.conservative.riskRejected >= report.balanced.riskRejected);
  assert.ok(report.rows.every((row) =>
    row.conservative.executionAllowed === false &&
    row.balanced.executionAllowed === false &&
    row.conservative.mode === "SIMULATION_ONLY" &&
    row.balanced.mode === "SIMULATION_ONLY"));
});

test("detects incomplete and malformed candle sets without crashing", () => {
  const report = runScenarioReplay("BTC/USD", fixedNow);
  const incomplete = report.rows.filter((row) => row.scenario === "incomplete-data");
  const invalid = report.rows.filter((row) => row.scenario === "invalid-ohlc");
  assert.ok(incomplete.every((row) => row.dataQuality === "INSUFFICIENT"));
  assert.ok(incomplete.every((row) => row.balanced.direction === "WAIT"));
  assert.ok(invalid.every((row) => row.dataQuality === "INVALID"));
  assert.ok(invalid.every((row) => row.balanced.direction === "WAIT"));
});

test("stress fixtures exercise volatility, reversal, and prolonged sideways regimes", () => {
  const report = runScenarioReplay("BTC/USD", fixedNow);
  const rows = (scenario: string) => report.rows.filter((row) => row.scenario === scenario);
  assert.ok(rows("volatility-spike").every((row) => row.balanced.market.volatility === "HIGH"));
  assert.ok(rows("volatility-spike").every((row) => row.balanced.direction === "WAIT"));
  assert.ok(rows("trend-reversal").every((row) => row.balanced.market.trend === "BEARISH"));
  assert.ok(rows("trend-reversal").every((row) => row.balanced.direction === "SELL"));
  assert.ok(rows("extended-sideways").every((row) => row.balanced.market.regime === "RANGING"));
  assert.ok(rows("extended-sideways").every((row) => row.balanced.direction === "WAIT"));
  assert.ok(rows("extended-sideways").every((row) => row.sampleSize === 160));
});

test("stress fixtures are deterministic for the same symbol and timestamp", () => {
  const first = runScenarioReplay("SOL/USD", fixedNow);
  const second = runScenarioReplay("SOL/USD", fixedNow);
  assert.deepEqual(
    first.rows.map((row) => [row.scenario, row.timeframe, row.dataQuality, row.balanced.direction, row.balanced.status]),
    second.rows.map((row) => [row.scenario, row.timeframe, row.dataQuality, row.balanced.direction, row.balanced.status]),
  );
});

test("normalizes symbol and rejects invalid replay inputs", () => {
  const report = runScenarioReplay("eth/usd", fixedNow);
  assert.equal(report.symbol, "ETH/USD");
  assert.throws(() => runScenarioReplay(" ", fixedNow), /symbol is required/i);
  assert.throws(() => runScenarioReplay("BTC/USD", 0), /timestamp must be positive/i);
});
