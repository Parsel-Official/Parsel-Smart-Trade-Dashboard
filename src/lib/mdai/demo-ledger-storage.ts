import type { DemoLedgerState } from "./demo-execution";
import { emptyDemoLedger } from "./demo-execution";
const STORAGE_KEY = "avenor:demo-ledger:v2";

/** Browser persistence adapter; the execution engine itself remains storage-agnostic. */
export function loadDemoLedger(storage: Pick<Storage, "getItem"> = window.localStorage): DemoLedgerState {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return emptyDemoLedger();
    const parsed = JSON.parse(raw) as Partial<DemoLedgerState>;
    if (!Array.isArray(parsed.orders) || !Array.isArray(parsed.events)) return emptyDemoLedger();
    return { orders: parsed.orders as DemoLedgerState["orders"], events: parsed.events as DemoLedgerState["events"] };
  } catch { return emptyDemoLedger(); }
}
export function saveDemoLedger(state: DemoLedgerState, storage: Pick<Storage, "setItem"> = window.localStorage): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}
