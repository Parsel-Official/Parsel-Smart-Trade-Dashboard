import type { MLModel } from "./ml-benchmark";

export interface ModelRegistryRecord {
  schemaVersion: 1;
  updatedAt: number;
  activeModelId: string | null;
  models: MLModel[];
}
export interface RegistryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
export const MODEL_REGISTRY_KEY = "avenor:mdai-model-registry:v1";
const EMPTY: ModelRegistryRecord = { schemaVersion: 1, updatedAt: 0, activeModelId: null, models: [] };

function isModel(value: unknown): value is MLModel {
  if (!value || typeof value !== "object") return false;
  const model = value as Partial<MLModel>;
  return model.source === "SYNTHETIC" && model.simulationOnly === true
    && typeof model.id === "string" && typeof model.algorithm === "string"
    && Array.isArray(model.featureNames) && Array.isArray(model.means)
    && Array.isArray(model.scales) && Array.isArray(model.classes);
}
export function readModelRegistry(storage: RegistryStorage): ModelRegistryRecord {
  try {
    const raw = storage.getItem(MODEL_REGISTRY_KEY);
    if (!raw) return { ...EMPTY, models: [] };
    const parsed = JSON.parse(raw) as Partial<ModelRegistryRecord>;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.models)) return { ...EMPTY, models: [] };
    const models = parsed.models.filter(isModel).slice(-12);
    const activeModelId = models.some((model) => model.id === parsed.activeModelId) ? parsed.activeModelId! : null;
    return { schemaVersion: 1, updatedAt: Number(parsed.updatedAt) || 0, activeModelId, models };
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
  if (!isModel(model)) throw new Error("Only validated SYNTHETIC simulation models can be registered.");
  const current = readModelRegistry(storage);
  const models = [...current.models.filter((item) => item.id !== model.id), model].slice(-12);
  return write(storage, { ...current, models, activeModelId: current.activeModelId ?? model.id });
}
export function activateSyntheticModel(storage: RegistryStorage, modelId: string): ModelRegistryRecord {
  const current = readModelRegistry(storage);
  if (!current.models.some((model) => model.id === modelId)) throw new Error("Model is not registered.");
  return write(storage, { ...current, activeModelId: modelId });
}
export function getActiveSyntheticModel(storage: RegistryStorage): MLModel | null {
  const current = readModelRegistry(storage);
  return current.models.find((model) => model.id === current.activeModelId) ?? null;
}
