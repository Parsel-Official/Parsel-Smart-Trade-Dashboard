import type { DecisionEvent } from "./types";
export type DecisionEventInput = Omit<DecisionEvent, "id"> & { id?: string };

/** Pure append-only helper: prior events are never mutated. */
export function appendDecisionEvent(events: readonly DecisionEvent[], input: DecisionEventInput): DecisionEvent[] {
  const id = input.id?.trim() || ("event-" + input.timestamp.toString(36) + "-" + (events.length + 1));
  if (events.some(event => event.id === id)) return [...events];
  const event: DecisionEvent = Object.freeze({
    ...input, id, metadata: input.metadata ? Object.freeze({ ...input.metadata }) : undefined,
  });
  return [...events, event];
}
export function getOrderEvents(events: readonly DecisionEvent[], orderId: string): DecisionEvent[] {
  return events.filter(event => event.metadata?.orderId === orderId);
}
