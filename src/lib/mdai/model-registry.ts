import type { MLModel } from "./ml-benchmark";
import { ML_FEATURE_NAMES } from "./ml-benchmark";

export interface ModelRegistryRecord {
  schemaVersion: 1;
  updatedAt: number;
  activeModelId: string | null;
  models: MLModel[];
}
export interface RegistryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}
export interface ModelRegistryExport {
  format: "AVENOR_MDAI_MODEL_REGISTRY";
  schemaVersion: 1;
  exportedAt: number;
  activeModelId: string | null;
  models: MLModel[];
}
export interface ModelIntegrityResult {
  valid: boolean;
  errors: string[];
}
export const MODEL_REGISTRY_KEY = "avenor:mdai-model-registry:v1";
const EMPTY: ModelRegistryRecord = { schemaVersion: 1, updatedAt: 0, activeModelId: null, models: [] };
const CLASSES = ["BEARISH", "NEUTRAL", "BULLISH"] as const;
const FEATURE_COUNT = ML_FEATURE_NAMES.length;
const MODEL_LIMIT = 12;
const finiteVector = (value: unknown, length: number) =>
  Array.isArray(value) && value.length === length && value.every((item) => typeof item === "number" && Number.isFinite(item));
const finiteMatrix = (value: unknown, rows: number, columns: number) =>
  Array.isArray(value) && value.length === rows && value.every((row) => finiteVector(row, columns));

export function inspectSyntheticModel(value: unknown): ModelIntegrityResult {
  const errors: string[] = [];
  if (!value || typeof value !== "object") return { valid: false, errors: ["Model must be an object."] };
  const model = value as Partial<MLModel>;
  if (model.source !== "SYNTHETIC" || model.simulationOnly !== true) errors.push("Only SYNTHETIC simulation-only models are accepted.");
  if (typeof model.id !== "string" || !/^[a-z0-9][a-z0-9._-]{2,95}$/i.test(model.id)) errors.push("Model id is missing or invalid.");
  if (model.algorithm !== "SOFTMAX" && model.algorithm !== "NEAREST_CENTROID") errors.push("Unsupported model algorithm.");
  if (typeof model.version !== "string" || !/^\d+\.\d+\.\d+$/.test(model.version)) errors.push("Model version must use semantic version format.");
  if (typeof model.trainedAt !== "number" || !Number.isFinite(model.trainedAt) || model.trainedAt <= 0) errors.push("Training timestamp must be a positive finite number.");
  if (!Array.isArray(model.featureNames) || model.featureNames.length !== FEATURE_COUNT || model.featureNames.some((name, index) => name !== ML_FEATURE_NAMES[index])) errors.push("Feature schema does not match the current MDAI feature set.");
  if (!finiteVector(model.means, FEATURE_COUNT)) errors.push("Feature means must contain eight finite values.");
  if (!finiteVector(model.scales, FEATURE_COUNT) || (Array.isArray(model.scales) && model.scales.some((scale) => typeof scale !== "number" || !Number.isFinite(scale) || scale <= 0))) errors.push("Feature scales must contain eight positive finite values.");
  if (!Array.isArray(model.classes) || model.classes.length !== 3 || new Set(model.classes).size !== 3 || CLASSES.some((label) => !model.classes!.includes(label))) errors.push("Model classes must contain each supported class exactly once.");
  if (model.algorithm === "SOFTMAX") {
    if (!finiteMatrix(model.weights, 3, FEATURE_COUNT) || !finiteVector(model.bias, 3)) errors.push("Softmax parameters must be a finite 3×8 weight matrix and 3-value bias.");
  }
  if (model.algorithm === "NEAREST_CENTROID" && !finiteMatrix(model.centroids, 3, FEATURE_COUNT)) errors.push("Nearest-centroid parameters must be a finite 3×8 centroid matrix.");
  return { valid: errors.length === 0, errors };
}
function isModel(value: unknown): value is MLModel {
  return inspectSyntheticModel(value).valid;
}
export function readModelRegistry(storage: RegistryStorage): ModelRegistryRecord {
  try {
    const raw = storage.getItem(MODEL_REGISTRY_KEY);
    if (!raw) return { ...EMPTY, models: [] };
    const parsed = JSON.parse(raw) as Partial<ModelRegistryRecord>;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.models)) return { ...EMPTY, models: [] };
    const unique = new Map<string, MLModel>();
    parsed.models.filter(isModel).forEach((model) => unique.set(model.id, model));
    const models = [...unique.values()].slice(-MODEL_LIMIT);
    const activeModelId = models.some((model) => model.id === parsed.activeModelId) ? parsed.activeModelId! : null;
    return { schemaVersion: 1, updatedAt: Number.isFinite(parsed.updatedAt) ? Number(parsed.updatedAt) : 0, activeModelId, models };
  } catch {
    return { ...EMPTY, models: [] };
  }
}
function write(storage: RegistryStorage, record: ModelRegistryRecord): ModelRegistryRecord {
  const next = { ...record, updatedAt: Date.now() };
  storage.setItem(MODEL_REGISTRY_KEY, JSON.stringify(next));
  return next;
}
export function registerSyntheticModel(storage: RegistryStorage, model: MLModel): ModelRegistryRecord {
  const integrity = inspectSyntheticModel(model);
  if (!integrity.valid) throw new Error("Only validated SYNTHETIC models can be registered: " + integrity.errors.join(" "));
  const current = readModelRegistry(storage);
  const models = [...current.models.filter((item) => item.id !== model.id), model].slice(-MODEL_LIMIT);
  return write(storage, { ...current, models, activeModelId: current.activeModelId ?? model.id });
}
export function registerSyntheticModels(storage: RegistryStorage, modelsToRegister: MLModel[], preferredActiveModelId?: string): ModelRegistryRecord {
  if (!Array.isArray(modelsToRegister) || modelsToRegister.length === 0 || modelsToRegister.length > MODEL_LIMIT) throw new Error("A batch must contain between 1 and 12 models.");
  const invalid = modelsToRegister.map(inspectSyntheticModel).find((result) => !result.valid);
  if (invalid) throw new Error("Model batch rejected before writing: " + invalid.errors.join(" "));
  const current = readModelRegistry(storage);
  const merged = new Map(current.models.map((model) => [model.id, model]));
  modelsToRegister.forEach((model) => merged.set(model.id, model));
  const models = [...merged.values()].slice(-MODEL_LIMIT);
  const activeModelId = preferredActiveModelId && models.some((model) => model.id === preferredActiveModelId)
    ? preferredActiveModelId
    : current.activeModelId && models.some((model) => model.id === current.activeModelId) ? current.activeModelId : (models.at(-1)?.id ?? null);
  return write(storage, { schemaVersion: 1, updatedAt: 0, activeModelId, models });
}
export function activateSyntheticModel(storage: RegistryStorage, modelId: string): ModelRegistryRecord {
  const current = readModelRegistry(storage);
  if (!current.models.some((model) => model.id === modelId)) throw new Error("Model is not registered or failed integrity validation.");
  return write(storage, { ...current, activeModelId: modelId });
}
export function removeSyntheticModel(storage: RegistryStorage, modelId: string): ModelRegistryRecord {
  const current = readModelRegistry(storage);
  if (!current.models.some((model) => model.id === modelId)) throw new Error("Model is not registered.");
  const models = current.models.filter((model) => model.id !== modelId);
  const activeModelId = current.activeModelId === modelId ? (models.at(-1)?.id ?? null) : current.activeModelId;
  return write(storage, { ...current, models, activeModelId });
}
export function exportModelRegistry(storage: RegistryStorage, exportedAt = Date.now()): string {
  if (!Number.isFinite(exportedAt) || exportedAt <= 0) throw new Error("Export timestamp must be positive and finite.");
  const current = readModelRegistry(storage);
  const bundle: ModelRegistryExport = {
    format: "AVENOR_MDAI_MODEL_REGISTRY",
    schemaVersion: 1,
    exportedAt,
    activeModelId: current.activeModelId,
    models: current.models,
  };
  return JSON.stringify(bundle, null, 2);
}
export function importModelRegistry(storage: RegistryStorage, serialized: string, mode: "merge" | "replace" = "merge"): ModelRegistryRecord {
  if (typeof serialized !== "string" || serialized.length > 2_000_000) throw new Error("Registry import is empty or exceeds the 2 MB safety limit.");
  let parsed: Partial<ModelRegistryExport>;
  try { parsed = JSON.parse(serialized) as Partial<ModelRegistryExport>; }
  catch { throw new Error("Registry import is not valid JSON."); }
  if (parsed.format !== "AVENOR_MDAI_MODEL_REGISTRY" || parsed.schemaVersion !== 1 || !Array.isArray(parsed.models) || parsed.models.length > MODEL_LIMIT) {
    throw new Error("Unsupported registry export format or model count.");
  }
  if (!parsed.models.every(isModel)) throw new Error("Import rejected: one or more models failed integrity validation.");
  const current = mode === "replace" ? { ...EMPTY, models: [] as MLModel[] } : readModelRegistry(storage);
  const merged = new Map(current.models.map((model) => [model.id, model]));
  parsed.models.forEach((model) => merged.set(model.id, model));
  const models = [...merged.values()].slice(-MODEL_LIMIT);
  const requestedActive = parsed.activeModelId;
  const activeModelId = typeof requestedActive === "string" && models.some((model) => model.id === requestedActive)
    ? requestedActive
    : current.activeModelId && models.some((model) => model.id === current.activeModelId) ? current.activeModelId : (models.at(-1)?.id ?? null);
  return write(storage, { schemaVersion: 1, updatedAt: 0, activeModelId, models });
}
export function getActiveSyntheticModel(storage: RegistryStorage): MLModel | null {
  const current = readModelRegistry(storage);
  return current.models.find((model) => model.id === current.activeModelId) ?? null;
}
