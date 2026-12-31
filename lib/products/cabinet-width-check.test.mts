/* eslint-disable @typescript-eslint/no-explicit-any -- loose reads of simulation results in tests */
import assert from "node:assert/strict";
import test from "node:test";
import { evaluateWidthChecks, formatCm, readWidthCheck, widthCheckProblems } from "./cabinet-width-check";
import { simulateConfiguration } from "./configuration-simulation";
import { eliteTemplate, ELITE_WIDTH_CHECK } from "./testing/elite-cabinets-fixture";

type Ticks = Array<{ item_id: string; quantity?: number }>;
const run = (main: string, ticks: Ticks, widthCheck = true): any =>
  simulateConfiguration({ template: eliteTemplate({ widthCheck }) as never, selection: { variant_row_id: main }, ticks });
const topCheck = (result: any) => result.width_check?.find((check: any) => check.group_id === "topsides");

// Junais's test cases (31 Dec 2026): Elite, low cabinet, main W90 (r056) unless stated.
// Tops: s599 W93.9, s600 W138.8, s603 W273.8. Additional: x044 W45, x056 W90.
const CASES: Array<{ name: string; main: string; ticks: Ticks; counter: string; warning: string | null }> = [
  { name: "Top W93.9, no additional", main: "r056", ticks: [{ item_id: "s599" }], counter: "Cabinets 90 / 90 cm", warning: null },
  { name: "Top W273.8, no additional", main: "r056", ticks: [{ item_id: "s603" }], counter: "Cabinets 90 / 270 cm", warning: "This top needs 180 cm more cabinets." },
  { name: "Top W273.8, 1 x W45", main: "r056", ticks: [{ item_id: "x044" }, { item_id: "s603" }], counter: "Cabinets 135 / 270 cm", warning: "This top needs 135 cm more cabinets." },
  { name: "Top W273.8, 2 x W90", main: "r056", ticks: [{ item_id: "x056", quantity: 2 }, { item_id: "s603" }], counter: "Cabinets 270 / 270 cm", warning: null },
  { name: "Top W273.8, 4 x W45", main: "r056", ticks: [{ item_id: "x044", quantity: 4 }, { item_id: "s603" }], counter: "Cabinets 270 / 270 cm", warning: null },
  { name: "Top W138.8, 1 x W90", main: "r056", ticks: [{ item_id: "x056" }, { item_id: "s600" }], counter: "Cabinets 180 / 135 cm", warning: "Cabinets are 45 cm wider than this top." },
  { name: "Main W45, top W93.9, 1 x W45", main: "r044", ticks: [{ item_id: "x045" }, { item_id: "s599" }], counter: "Cabinets 90 / 90 cm", warning: null },
];

for (const item of CASES) {
  test(`Elite width check: ${item.name} -> ${item.warning ?? "no warning"}; the product can still be added`, () => {
    const result = run(item.main, item.ticks);
    const check = topCheck(result);
    assert.ok(check, "the top group has a width check");
    assert.equal(check.counter, item.counter);
    assert.equal(check.warning ?? null, item.warning);
    assert.equal(check.status, item.warning ? (item.warning.startsWith("This top needs") ? "short" : "over") : "ok");
    if (item.warning) assert.deepEqual(result.warnings, [`Top and Final Side Panels: ${item.counter}. ${item.warning}`]);
    else assert.equal(result.warnings, undefined);
    // Warn only: Add to Local Workspace stays enabled and the warning is never a blocking message.
    assert.deepEqual(result.add_to_local_workspace, { enabled: true });
    assert.ok(!result.messages.some((message: string) => /cabinets|top needs/i.test(message)));
  });
}

test("Elite without width_check behaves exactly as before (no width check, same groups, lines and messages)", () => {
  for (const item of CASES) {
    const before = run(item.main, item.ticks, false);
    const after = run(item.main, item.ticks, true);
    assert.equal(before.width_check, undefined);
    assert.equal(before.warnings, undefined);
    const { width_check: _check, warnings: _warnings, ...rest } = after;
    void _check; void _warnings;
    assert.deepEqual(rest, before);
  }
});

test("the counter recalculates when the main product, a quantity or the top changes", () => {
  assert.equal(topCheck(run("r056", [{ item_id: "s603" }])).counter, "Cabinets 90 / 270 cm");
  assert.equal(topCheck(run("r044", [{ item_id: "s603" }])).counter, "Cabinets 45 / 270 cm");
  assert.equal(topCheck(run("r056", [{ item_id: "x056", quantity: 3 }, { item_id: "s603" }])).counter, "Cabinets 360 / 270 cm");
  assert.equal(topCheck(run("r056", [{ item_id: "s603" }, { item_id: "s601" }])).counter, "Cabinets 90 / 180 cm");
  // Before a top is chosen the counter shows the cabinets only, with no warning.
  const noTop = topCheck(run("r056", [{ item_id: "x044" }]));
  assert.deepEqual([noTop.counter, noTop.status, noTop.warning], ["Cabinets 135 cm", "no_top", undefined]);
});

test("a chosen cabinet without a width set says the check is not possible instead of guessing", () => {
  const template = eliteTemplate({ widthCheck: true });
  const top = template.accessory_pricing.find((group) => group.id === "topsides") as any;
  delete top.width_check.span_mm.x053;
  const result: any = simulateConfiguration({ template: template as never, selection: { variant_row_id: "r056" }, ticks: [{ item_id: "x053" }, { item_id: "s603" }] });
  assert.equal(topCheck(result).status, "missing_width");
  assert.match(topCheck(result).warning, /no width is set for Low Cabinet W45 4 Drawers/);
  assert.deepEqual(result.add_to_local_workspace, { enabled: true });
});

test("readWidthCheck keeps explicit values only; widthCheckProblems names wrong ids and widths", () => {
  assert.equal(readWidthCheck(undefined), null);
  assert.equal(readWidthCheck({}), null);
  assert.deepEqual(readWidthCheck({ sum_group_ids: [" lowcab ", "lowcab", 3], span_mm: { r056: "900", r044: 0, x: true }, required_span_mm: { s599: 900 } }), { sum_group_ids: ["lowcab"], span_mm: { r056: 900 }, required_span_mm: { s599: 900 } });
  const rows = new Map<string, Set<string>>([["lowcab", new Set(["r044", "r056"])], ["addlow", new Set(["x044"])], ["topsides", new Set(["s599"])]]);
  assert.deepEqual(widthCheckProblems({ sum_group_ids: ["lowcab", "addlow"], span_mm: { r044: 450, x044: 450 }, required_span_mm: { s599: 900 } }, rows, "topsides", new Set(["s599"])), []);
  const problems = widthCheckProblems({ sum_group_ids: ["lowcab", "nope", "topsides"], span_mm: { x044: 450, r056: -1 }, required_span_mm: { s600: 900 } }, rows, "topsides", new Set(["s599"]));
  assert.ok(problems.some((line) => line.includes('no group "nope"')));
  assert.ok(problems.some((line) => line.includes("top group itself")));
  assert.ok(problems.some((line) => line.startsWith("span_mm.x044 is not")));
  assert.ok(problems.some((line) => line.startsWith("span_mm.r056 must be a width")));
  assert.ok(problems.some((line) => line.startsWith("required_span_mm.s600 is not")));
  assert.deepEqual(widthCheckProblems(undefined, rows, "topsides", new Set()), []);
});

test("evaluateWidthChecks: modular quantities multiply the main row width; formatCm keeps one decimal", () => {
  const [result] = evaluateWidthChecks({
    groups: [{ id: "tops", group_name: "Tops", width_check: { sum_group_ids: ["mods"], span_mm: { m1: 450 }, required_span_mm: { t: 1350 } }, items: [{ id: "t" }] }],
    targets: [{ kind: "modular", group_id: "mods", row_id: "m1" }],
    targetQuantities: { "modular\u0000mods\u0000m1": 3 },
    activeQuantities: { t: 1 },
  });
  assert.equal(result.status, "ok");
  assert.equal(formatCm(1838), "183.8");
  assert.equal(formatCm(900), "90");
  assert.equal(ELITE_WIDTH_CHECK.required_span_mm.s603, 2700);
});

test("the quotation price check reports the width check as a warning, not an error, and still prices the line", async () => {
  const { priceRecipe } = await import("./gallery/gallery-price");
  const recipe = (main: string, quantities: Record<string, number>) => ({
    recipe_version: 1, template_id: "f31a9e20-9cfe-43b3-918c-c0890d8b43eb",
    selections: { variant_row_id: main, modular_quantities: {}, pricing_accessory_quantities: quantities, component_accessory_quantities: {}, skipped_accessory_group_ids: [], required_overrides: {}, component_option_selections: {}, accessory_category_choices: {} },
    finishes: [], selected_image: null, linked: { instances: {}, selections: {} },
  });
  const short: any = priceRecipe(eliteTemplate({ widthCheck: true }) as never, recipe("r056", { s603: 1 }));
  assert.equal(short.status, "priced");
  assert.deepEqual(short.warnings, ["Top and Final Side Panels: Cabinets 90 / 270 cm. This top needs 180 cm more cabinets."]);
  const fine: any = priceRecipe(eliteTemplate({ widthCheck: true }) as never, recipe("r056", { x056: 2, s603: 1 }));
  assert.equal(fine.status, "priced");
  assert.equal(fine.warnings, undefined);
  const plain: any = priceRecipe(eliteTemplate() as never, recipe("r056", { s603: 1 }));
  assert.deepEqual(plain, { status: "priced", sourceTotals: short.sourceTotals });
});
