/* eslint-disable @typescript-eslint/no-explicit-any -- in-memory fake client */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { readHistoryClientFacing, withHistoryClientFacing } from "./client-history-client-facing";
import { getClientHistoryItemForAdd } from "./client-history-service";

const CLIENT = "11111111-1111-4111-8111-111111111111";
const HISTORY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const TEMPLATE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
const ROOT = new URL("../../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8").replaceAll("\r", "");

const PATCH = { brand: { mode: "custom", value: "Client Brand" }, origin: { mode: "hidden" } } as const;

/** A fake user-session client. `missingColumn`: the SQL is not applied yet, so any select naming client_facing fails. */
function fakeClient(row: Record<string, unknown>, missingColumn = false) {
  const selects: string[] = [];
  const client = {
    from(table: string) {
      let columns = "";
      const query = {
        select(value: string) { columns = value; if (table === "client_quote_history") selects.push(value); return query; },
        eq() { return query; },
        async maybeSingle() {
          if (table === "product_templates") return { data: { id: TEMPLATE, is_active: true, lifecycle_status: "active" }, error: null };
          if (missingColumn && columns.includes("client_facing")) return { data: null, error: { code: "42703", message: "column client_quote_history.client_facing does not exist" } };
          const data = columns.includes("client_facing") ? row : Object.fromEntries(Object.entries(row).filter(([key]) => key !== "client_facing"));
          return { data, error: null };
        },
      };
      return query;
    },
  };
  return { client: client as any, selects };
}

const historyRow = (extra: Record<string, unknown> = {}) => ({
  id: HISTORY, client_id: CLIENT, kind: "custom", template_id: null, item_name: "Meeting table", brand: "Acme", item_code: "MT-1",
  spec_short: "Solid oak top", unit_label: "Pc", qty: 2, currency: "AED", last_unit_price: 1200, list_unit_price: null, discount_type: null,
  discount_value: null, line_recipe: null, picture_ref: null, client_facing: null, ...extra,
});

async function loadItem(row: Record<string, unknown>, missingColumn = false): Promise<any> {
  const fake = fakeClient(row, missingColumn);
  const result = await getClientHistoryItemForAdd(fake.client, { id: HISTORY, clientId: CLIENT });
  assert.ok(result.ok, JSON.stringify(result));
  return result.item;
}

test("the item for use carries the stored override, for custom, library and configured-without-recipe items", async () => {
  for (const extra of [{}, { kind: "library", template_id: TEMPLATE }, { kind: "configured", template_id: TEMPLATE }]) {
    const item = await loadItem(historyRow({ ...extra, client_facing: PATCH }));
    assert.deepEqual(item.clientFacing, PATCH);
  }
});

test("override present: the new row gets exactly the stored patch and nothing else changes", () => {
  const row = {
    brand_name_snapshot: "Acme", origin_snapshot: "Italy", supplier_name_snapshot: "Acme Trading",
    source_component_data: { configuration_recipe: { recipe_version: 1 }, brand: "Acme", origin: "Italy", supplier: "Acme Trading" },
  };
  const next = withHistoryClientFacing(row, PATCH);
  assert.deepEqual(next.source_component_data, { ...row.source_component_data, client_facing: PATCH });
  assert.deepEqual([next.brand_name_snapshot, next.origin_snapshot, next.supplier_name_snapshot], ["Acme", "Italy", "Acme Trading"]);
});

test("no override: the row is the very same object as today, and the item has no clientFacing key", async () => {
  const row = { source_component_data: { configuration_recipe: {} } };
  assert.equal(withHistoryClientFacing(row, undefined), row);
  assert.equal(withHistoryClientFacing(row, null), row);
  assert.equal("clientFacing" in (await loadItem(historyRow())), false);
});

test("a garbage stored value is treated as no override", async () => {
  for (const value of [undefined, "x", 5, [], {}, { brand: "Acme" }, { brand: { mode: "custom", value: "  " } }, { origin: { mode: "original" } }, { supplier: { mode: "hidden" } }]) {
    assert.equal(readHistoryClientFacing(value), null, JSON.stringify(value));
    assert.equal("clientFacing" in (await loadItem(historyRow({ client_facing: value }))), false, JSON.stringify(value));
  }
  assert.deepEqual(readHistoryClientFacing({ brand: { mode: "custom", value: " B ", extra: 1 }, other: true }), { brand: { mode: "custom", value: "B" } });
});

test("before the SQL is applied: the item still loads, without an override", async () => {
  const item = await loadItem(historyRow({ client_facing: PATCH }), true);
  assert.equal(item.itemName, "Meeting table");
  assert.equal("clientFacing" in item, false);
});

test("the history LIST never selects client_facing", () => {
  const service = read("lib/quotations/client-history/client-history-service.ts");
  const listColumns = service.slice(service.indexOf("const LIST_COLUMNS"), service.indexOf("type HistoryRow"));
  assert.ok(listColumns.includes("item_name"), "the slice really holds the list columns");
  assert.doesNotMatch(listColumns, /client_facing/);
});

test("both local-builder add paths re-apply the override", () => {
  const builder = read("components/quotations/local-quotation-builder.tsx");
  const body = builder.slice(builder.indexOf("function addHistoryCustomRow"), builder.indexOf("function addProductItem"));
  assert.match(body, /withHistoryClientFacing\(\{ \.\.\.createEmptyItem\(current, "custom", sectionId\)[\s\S]*?data\.clientFacing\)/);
  const selector = read("components/quotations/product-library-selector.tsx");
  assert.match(selector, /withHistoryClientFacing\(localProductItem, historyClientFacing\.patch\)/);
  assert.match(selector, /onClientFacing=\{\(templateId, patch\) => setHistoryClientFacing\(patch \? \{ templateId, patch \} : null\)\}/);
  const button = read("components/quotations/add-from-client-history-button.tsx");
  assert.equal((button.match(/onClientFacing\?\.\([a-zA-Z.]+, data\.clientFacing \?\? null\)/g) ?? []).length, 2);
});

test("SQL: additive column, sanitizing helper, unchanged security of the record function", () => {
  const path = "supabase/migrations/20261224140000_client_history_client_facing.sql";
  assert.ok(existsSync(new URL(path, ROOT)));
  const sql = read(path);
  const code = sql.split("\n").filter((line) => !line.trim().startsWith("--")).join("\n");
  assert.match(code, /alter table public\.client_quote_history add column if not exists client_facing jsonb;/);
  assert.match(code, /drop constraint if exists client_quote_history_client_facing_check;/);
  assert.match(code, /octet_length\(client_facing::text\) <= 2000/);
  const helper = code.slice(code.indexOf("function public.client_quote_history_client_facing"), code.indexOf("function public.client_quote_history_record"));
  assert.match(helper, /language sql immutable set search_path = ''/);
  assert.doesNotMatch(helper, /security definer/);
  assert.match(code, /function public\.client_quote_history_record\(p_quotation_id uuid\)\s+returns integer language plpgsql security definer set search_path = ''/);
  assert.doesNotMatch(code, /drop table|create policy|alter policy|drop policy|row level security|\bgrant\b|delete from|truncate/i);
  assert.deepEqual([...code.matchAll(/alter table (\S+)/g)].map((match) => match[1]), ["public.client_quote_history", "public.client_quote_history", "public.client_quote_history"]);
});

test("SQL: the record function differs from its previous definition only by the three additions", () => {
  const body = (sql: string) => {
    const start = sql.indexOf("create or replace function public.client_quote_history_record");
    return sql.slice(start, sql.indexOf("end $$;", start));
  };
  const before = body(read("supabase/migrations/20261119150000_client_history_list_price_discount.sql"));
  const after = body(read("supabase/migrations/20261224140000_client_history_client_facing.sql"));
  const undone = after
    .replace(",\n             public.client_quote_history_client_facing(i.source_component_data->'client_facing') as client_facing", "")
    .replace(",\n        client_facing = r.client_facing", "")
    .replace(", client_facing)\n        values", ")\n        values")
    .replace(", q.id, q.quotation_no, r.client_facing)", ", q.id, q.quotation_no)");
  assert.equal(undone, before);
});

test("procurement, RFQ, PO and vendor code never reads the history or the override", () => {
  const scoped = /procurement|rfq|purchase|(^|[\/-])po([\/.-]|$)|vendor|generate-po/i;
  const offenders: string[] = [];
  let checked = 0;
  for (const root of ["app", "components", "lib"]) {
    for (const entry of readdirSync(new URL(`${root}/`, ROOT), { recursive: true }) as string[]) {
      const path = `${root}/${entry.replaceAll("\\", "/")}`;
      if (!/\.(ts|tsx)$/.test(path) || !scoped.test(path)) continue;
      checked += 1;
      if (/client_quote_history|client_facing|client-history-client-facing/.test(read(path))) offenders.push(path);
    }
  }
  assert.ok(checked > 0);
  assert.deepEqual(offenders, []);
});
