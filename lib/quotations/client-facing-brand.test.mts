import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { reconfigureLocalRows } from "../../components/quotations/local-reconfigure";
import { oldWorkspace, userId } from "../local/quotation-publication-fixture.mjs";
import { preparePublication } from "../local/quotation-publication-payload";
import {
  clientFacingMarker,
  readClientFacing,
  resolveClientFacingBrandOrigin,
  withClientFacing,
  type ClientFacingValue,
} from "./client-facing-brand";
import { itemGroupLabel } from "./derived-document-data";
import { buildEffectiveDocumentGroups } from "./document-grouping";
import { formatBrandOriginSupplier } from "./format-quotation-row";

const original = { mode: "original" } as const;
const hidden = { mode: "hidden" } as const;
const custom = (value: string) => ({ mode: "custom", value }) as const;
const bothOriginal = { brand: original, origin: original };

const facing = { brand: custom("LAS Projects"), origin: custom("Italy") };
const real = { brandName: "Real Brand", origin: "China", supplier: "Real Supplier" };

test("anything that is not a valid override reads as original", () => {
  for (const source of [
    undefined, null, "text", 5, [], {},
    { client_facing: null },
    { client_facing: "LAS" },
    { client_facing: [] },
    { client_facing: { brand: "LAS", origin: [] } },
    { client_facing: { brand: { mode: "secret", value: "x" }, origin: { value: "x" } } },
    { client_facing: { brand: { mode: "custom", value: "" }, origin: { mode: "custom", value: "   " } } },
    { client_facing: { brand: { mode: "custom" }, origin: { mode: "custom", value: 5 } } },
  ]) {
    assert.deepEqual(readClientFacing(source), bothOriginal, JSON.stringify(source));
  }
});

test("valid custom and hidden states are read, trimmed, and extra keys ignored", () => {
  assert.deepEqual(
    readClientFacing({
      client_facing: {
        brand: { mode: "custom", value: "  LAS Projects  ", note: "x" },
        origin: { mode: "hidden", value: "ignored" },
        supplier: { mode: "hidden" },
      },
    }),
    { brand: custom("LAS Projects"), origin: hidden },
  );
});

test("writing keeps every other key and never mutates the input", () => {
  const source = { brand_name: "Real", nested: { a: 1 } };
  const before = structuredClone(source);

  const brandOnly = withClientFacing(source, { brand: custom(" LAS Projects ") });
  assert.deepEqual(brandOnly, { ...before, client_facing: { brand: custom("LAS Projects") } });

  const originOnly = withClientFacing(source, { origin: hidden });
  assert.deepEqual(originOnly, { ...before, client_facing: { origin: hidden } });

  const both = withClientFacing(brandOnly, { origin: hidden });
  assert.deepEqual(both, { ...before, client_facing: { brand: custom("LAS Projects"), origin: hidden } });

  assert.deepEqual(source, before);
  assert.deepEqual(brandOnly, { ...before, client_facing: { brand: custom("LAS Projects") } });
});

test("going back to original removes client_facing completely", () => {
  const set = { brand_name: "Real", client_facing: facing };

  assert.deepEqual(withClientFacing(set, { brand: original }), { brand_name: "Real", client_facing: { origin: custom("Italy") } });
  assert.deepEqual(withClientFacing(set, { brand: original, origin: original }), { brand_name: "Real" });
  assert.deepEqual(withClientFacing(set, { brand: custom("  "), origin: original }), { brand_name: "Real" });
  assert.deepEqual(withClientFacing(null, {}), {});
});

test("every combination resolves to what the client may see", () => {
  const states: ClientFacingValue[] = [original, custom("Shown"), hidden];
  const shown = (state: ClientFacingValue, realValue: string) =>
    state.mode === "original" ? realValue : state.mode === "custom" ? state.value : null;

  for (const brand of states) {
    for (const origin of states) {
      const input = { ...real, sourceComponentData: withClientFacing({}, { brand, origin }) };
      const before = structuredClone(input);

      assert.deepEqual(
        resolveClientFacingBrandOrigin(input),
        {
          brand: shown(brand, real.brandName),
          origin: shown(origin, real.origin),
          supplier: brand.mode === "original" ? real.supplier : null,
          overridden: brand.mode !== "original" || origin.mode !== "original",
        },
        `${brand.mode}/${origin.mode}`,
      );
      assert.deepEqual(input, before);
    }
  }
});

test("missing real values stay empty", () => {
  assert.deepEqual(resolveClientFacingBrandOrigin({ sourceComponentData: null }), {
    brand: null, origin: null, supplier: null, overridden: false,
  });
});

test("the internal marker says what the client is shown", () => {
  const marker = (patch: Parameters<typeof withClientFacing>[1]) =>
    clientFacingMarker({ ...real, sourceComponentData: withClientFacing({}, patch) });

  assert.equal(marker(facing), "Shown to client as: LAS Projects, Italy");
  assert.equal(marker({ brand: custom("LAS Projects"), origin: hidden }), "Shown to client as: LAS Projects, no country");
  assert.equal(marker({ brand: hidden, origin: custom("Italy") }), "Shown to client as: no brand, Italy");
  assert.equal(marker({ brand: hidden, origin: hidden }), "Shown to client as: no brand, no country");
  assert.equal(marker({ origin: hidden }), "Shown to client as: Real Brand, no country");
  assert.equal(marker({}), null);
});

function overriddenWorkspace() {
  const workspace = oldWorkspace();
  const items = workspace.items.map((item) => ({
    ...item,
    brand_name_snapshot: real.brandName,
    origin_snapshot: real.origin,
    supplier_name_snapshot: real.supplier,
    source_component_data: withClientFacing({ template_code: "T1" }, facing),
  }));
  return { ...workspace, items };
}

test("publishing sends client_facing and leaves the real values alone", () => {
  const [row] = preparePublication(overriddenWorkspace(), userId).items;

  assert.deepEqual(row.source_component_data, { template_code: "T1", client_facing: facing });
  assert.equal(row.brand_name_snapshot, real.brandName);
  assert.equal(row.origin_snapshot, real.origin);
  assert.equal(row.supplier_name_snapshot, real.supplier);
});

test("reconfiguring a row keeps client_facing", () => {
  const [item] = overriddenWorkspace().items;
  const draft = { ...item, source_component_data: { template_code: "T2", brand_name: "Another" }, updated_at: "later" };

  const [row] = reconfigureLocalRows([item], item, draft);

  assert.equal((row.source_component_data as Record<string, unknown>).template_code, "T2");
  assert.deepEqual(readClientFacing(row.source_component_data), facing);
});

test("procurement grouping and the shared formatter ignore client_facing", () => {
  const plain = { id: "1", brand_name_snapshot: real.brandName, supplier_name_snapshot: null, source_component_data: {} };
  const marked = { ...plain, source_component_data: withClientFacing({}, { brand: hidden, origin: hidden }) };
  const format = (item: typeof plain) =>
    formatBrandOriginSupplier({ brandName: item.brand_name_snapshot, origin: real.origin, supplier: item.supplier_name_snapshot });
  const groups = (item: typeof plain) =>
    buildEffectiveDocumentGroups([item]).map(({ dedupeKey, displayLabel, displayType }) => ({ dedupeKey, displayLabel, displayType }));

  assert.deepEqual(format(marked), format(plain));
  assert.deepEqual(itemGroupLabel(marked), itemGroupLabel(plain));
  assert.deepEqual(groups(marked), groups(plain));
  assert.equal(itemGroupLabel(marked).label, real.brandName);
});

// generate-po-action stores the list these pages give it, so what they load is what a PO can contain.
test("procurement pages and PO generation never read the JSON field that holds client_facing", () => {
  for (const path of [
    "app/procurement/orders/[orderNo]/page.tsx",
    "app/procurement/completed/[orderNo]/page.tsx",
    "lib/procurement/generate-po-action.ts",
  ]) {
    assert.doesNotMatch(readFileSync(path, "utf8"), /source_component_data|client_facing/, path);
  }
});
