import { evaluateDecision } from "./decision-engine";
import { classifySnapshotWithML, type MLModel, type MLPrediction } from "./ml-benchmark";
import type { AnalysisResult, DecisionRequest } from "./types";

export interface MLDecisionGateResult {
  decision: AnalysisResult;
  modelPrediction: MLPrediction;
  gate: "AGREEMENT" | "DISAGREEMENT_WAIT" | "LOW_CONFIDENCE_WAIT" | "BASE_ENGINE_WAIT";
  threshold: number;
  simulationOnly: true;
}

/**
 * Advisory-only simulation gate. The existing rules engine remains authoritative:
 * ML may keep a matching decision or veto it to WAIT, but may never create a direction.
 */
export function evaluateDecisionWithMLGate(
  request: DecisionRequest,
  model: MLModel,
  confidenceThreshold = 0.55,
): MLDecisionGateResult {
  if (request.snapshot.source !== "SYNTHETIC") throw new Error("ML decision gate accepts SYNTHETIC snapshots only.");
  if (model.source !== "SYNTHETIC" || model.simulationOnly !== true) throw new Error("Only simulation-only models are permitted.");
  if (!Number.isFinite(confidenceThreshold) || confidenceThreshold < 0.5 || confidenceThreshold > 0.95) {
    throw new Error("Confidence threshold must be between 0.50 and 0.95.");
  }
  const base = evaluateDecision(request);
  const modelPrediction = classifySnapshotWithML(request.snapshot, model);
  if (base.direction === "WAIT" || base.status !== "ELIGIBLE") {
    return { decision: base, modelPrediction, gate: "BASE_ENGINE_WAIT", threshold: confidenceThreshold, simulationOnly: true };
  }
  const agrees = (base.direction === "BUY" && modelPrediction.label === "BULLISH")
    || (base.direction === "SELL" && modelPrediction.label === "BEARISH");
  const gate = modelPrediction.confidence < confidenceThreshold
    ? "LOW_CONFIDENCE_WAIT" : !agrees ? "DISAGREEMENT_WAIT" : "AGREEMENT";
  if (gate === "AGREEMENT") {
    return { decision: base, modelPrediction, gate, threshold: confidenceThreshold, simulationOnly: true };
  }
  const decision: AnalysisResult = {
    ...base, direction: "WAIT", status: "WAIT",
    confidence: Math.min(base.confidence, Math.round(modelPrediction.confidence * 100)),
    reasons: [...base.reasons, {
      code: "ML_SIMULATION_GATE",
      message: gate === "LOW_CONFIDENCE_WAIT"
        ? "Synthetic ML confidence was below the configured simulation threshold; the advisory gate returned WAIT."
        : "Synthetic ML classification disagreed with the rules engine; the advisory gate returned WAIT.",
      severity: "WARNING",
    }],
    executionAllowed: false,
  };
  return { decision, modelPrediction, gate, threshold: confidenceThreshold, simulationOnly: true };
}
