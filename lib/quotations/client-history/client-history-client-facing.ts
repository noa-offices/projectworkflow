/**
 * The client-facing brand/country that history remembers from the last quotation line, re-applied when the item is added again
 * for the same client. Only source_component_data.client_facing is written; the real brand snapshots are never touched.
 */

import { withClientFacing, type ClientFacing } from "../client-facing-brand";

/** The stored override as a clean patch, or null when there is none or it cannot be read. */
export function readHistoryClientFacing(stored: unknown): Partial<ClientFacing> | null {
  const patch = stored && typeof stored === "object" ? withClientFacing({}, stored as Partial<ClientFacing>).client_facing : undefined;
  return (patch as Partial<ClientFacing> | undefined) ?? null;
}

/** The new row with the override applied; without one, the very same row. */
export function withHistoryClientFacing<Row extends { source_component_data?: unknown }>(row: Row, patch: Partial<ClientFacing> | null | undefined): Row {
  return patch ? { ...row, source_component_data: withClientFacing(row.source_component_data, patch) } : row;
}
