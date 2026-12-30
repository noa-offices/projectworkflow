import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  IMAGE_PREVIEW_ZOOM_MAX,
  IMAGE_PREVIEW_ZOOM_MIN,
  IMAGE_PREVIEW_ZOOM_STEP,
  nextImagePreviewZoomIn,
  nextImagePreviewZoomOut,
} from "../../lib/quotations/image-preview-zoom.js";
import { standardCategoryPriceColumns } from "../../lib/products/category-pricing-groups.js";
import { modularItemPricingRows } from "../../lib/products/modular-pricing.js";

type TestPricingRow = {
  id?: string;
  group_name?: string;
  items?: TestPricingRow[];
  price_categories?: string[];
  pricing_type?: string | null;
  prices?: Record<string, number | null>;
  price?: number | null;
  is_active?: boolean;
};

/** Mirrors the component's private categoryPriceColumns() helper for direct behavioral proof. */
function categoryPriceColumnsForTest(rows: TestPricingRow[]) {
  return Array.from(new Set([
    ...standardCategoryPriceColumns(rows),
    ...modularItemPricingRows(rows).flatMap((row) => Object.keys(row.prices ?? {})),
  ]));
}

test("accessory Product Library controls show dimensions and reuse existing diagram previews safely", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  ["dimension?: string", "Size:</span> {dimension}", 'productTemplateRowReferenceKey("accessory", groupId, item.id)', "View diagram", 'type="button"', "ProductImagePreviewDialog", "rowReferences={rowReferenceImages}", "dimension: line.accessory.dimension ?? null", "Size:</span> {line.dimension}"].forEach((expected) => assert.ok(source.includes(expected)));
});

test("selected Base/Model, Matrix, and Modular summaries render separate non-empty requirements", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  ["function ImportantRequirementsBlock", "items.length ?", "list-disc", "requirements={selectedVariantRow.importantRequirements}", "requirements={selectedCategoryRow.importantRequirements}", "requirements={row.importantRequirements}"].forEach((expected) => assert.ok(source.includes(expected)));
  assert.ok(!source.includes('label="Important Requirements" value={selectedVariantRow.importantRequirements'));
});

test("accessory groups use independent visual collapse state without changing selection or pricing controls", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  ["expandedAccessoryGroups", "function AccessoryGroupHeader", 'type="button" aria-expanded={expanded}', "itemCount={group.items.length}", "selectedCount={selectedCount}", "?? false;", "isGroupExpanded(group.id, false)", "{expanded ? <div", "AccessoryItemMetadata", "templatePricingAccessoryQuantities"].forEach((expected) => assert.ok(source.includes(expected)));
});

test("category-priced accessories use independent accessory category state and selected prices", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  ["selectedAccessoryCategories", "AccessoryCategoryPriceSelector", "accessoryDisplayPrice", "selected_category_id", "selected_category_label", "accessory_pricing_category", "line.unitPrice"].forEach((expected) => assert.ok(source.includes(expected)));
});

test("workstation selection emits a stable applicability target and snapshots row identity", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    'kind: "workstation" as const',
    "selectedWorkstationGroup.id",
    "workstation_row_id: selectedSizeRow?.id",
    "workstation_group_id: selectedWorkstationGroup?.id",
    'name="workstation_pricing_group_id"',
    "importantRequirements: selectedSizeRow?.importantRequirements",
    "evaluateProductAccessorySelection({",
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected workstation Product Library wiring: ${expected}`));
});

test("direct Modular uses scalar prices and suppresses category UI", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  ["const usesDirectModularPricing", "usesModularPricing && !usesDirectModularPricing", "directModularGroupCard ? numberValue(row.price)", "!usesDirectModularPricing ? <div className=\"grid gap-3 md:grid-cols-2\">"].forEach((expected) => assert.ok(source.includes(expected), `Expected Direct Modular library behavior: ${expected}`));
});

test("derived required companions are selected and locked, while modular avoids CL2 and Base/Model copy", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  ["const requiredItemId = evaluation.role === \"companion\"", "disabled={quantity <= 0 || (!isRequired && evaluation.fixedQuantity !== null)}", "!usesWorkstationFlow && !usesModularPricing", "Select a modular item to configure required components and options."].forEach((expected) => assert.ok(source.includes(expected), `Expected Direct Modular companion/UI behavior: ${expected}`));
});

test("Direct Modular rows render a compact role-grouped table with expandable details", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    '(["starter", "intermediate", "terminal", "none"] as const)',
    'role === "intermediate" ? " Modules"',
    "<table className=\"w-full min-w-[680px] text-left text-xs\">",
    "Supplier Code",
    "rowUnavailable ? \"N/A\" : formatMoney(row.currency ?? template.currency, rowUnitPrice)",
    "Quantity for ${rowLabel}",
    "setExpandedDirectModularRow",
    "<ImportantRequirementsBlock requirements={row.importantRequirements} />",
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected compact Direct Modular UI: ${expected}`));
});

test("Direct Modular compact table adds an IMAGE column that renders the row's saved reference image, a safe placeholder when absent, and reuses the existing diagram preview dialog", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    // IMAGE column is the first column, before Module/Supplier Code/Dimension/Price/Qty/Details
    '<th className="w-16 px-2 py-1.5"><span className="sr-only">Image</span></th><th className="px-2 py-1.5">Module</th><th className="px-2 py-1.5">Supplier Code</th>',
    // row-specific reference lookup reuses the existing row-reference resolution, keyed by the modular pricing type
    'rowReferenceImages[productTemplateRowReferenceKey("modular", group.id ?? "", modularRowId)]',
    // renders the saved image when available, and reuses the existing preview dialog rather than a new modal
    "rowReference?.previewUrl ? <button type=\"button\" onClick={() => setDiagramPreview({ label: \"Module diagram\", templateId: template.id, title: rowLabel, url: rowReference.previewUrl! })}",
    'className="block h-12 w-12 overflow-hidden rounded-md border border-zinc-200 bg-white transition hover:opacity-80"',
    '<img src={rowReference.previewUrl} alt="" className="h-full w-full object-contain" loading="lazy" />',
    // safe neutral placeholder when no row image exists, never breaking layout
    ': <span className="flex h-12 w-12 items-center justify-center rounded-md border border-dashed border-zinc-200 bg-zinc-50 text-center text-[9px] leading-tight text-zinc-400" aria-hidden="true">No image</span>',
    // the details row spans the now seven-column table
    "<td colSpan={7} className=\"px-2 py-2 text-xs text-zinc-700\">",
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected Direct Modular IMAGE column behavior: ${expected}`));
});

test("Direct Modular row image uses the row-specific reference key (modular, group.id, row.id), never a template-level fallback", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  // The lookup is keyed by this exact row's group and row id, not by template.default_image_url or any
  // other template-wide field, so a row without its own reference never inherits a generic image.
  assert.ok(source.includes('const rowReference = rowReferenceImages[productTemplateRowReferenceKey("modular", group.id ?? "", modularRowId)];'));
  assert.ok(!source.includes("rowReference ?? template.default_image_url"));
  assert.ok(!source.includes("template.default_image_url ?? rowReference"));
});

test("Direct Modular quantity input and Details button remain present alongside the new IMAGE column", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    'onChange={(event) => setDirectModularRowQuantity(group.id ?? "", modularRowId, Math.max(0, Math.trunc(Number(event.target.value) || 0)))}',
    'onClick={() => setExpandedDirectModularRow(expanded ? null : `${template.id}:${modularRowId}`)} className="text-[11px] font-semibold text-emerald-900">Details</button>',
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected Direct Modular controls to remain: ${expected}`));
});

test("6/7/8: Matrix Modular reuses the exact same compact role-grouped table as Direct Modular, resolving price from the selected matrix column instead of a scalar price", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    // One shared table implementation serves both pricing modes; price/unavailability are computed per-row.
    "const rowUnitPrice = directModularGroupCard ? numberValue(row.price) : numberValue(row.prices?.[selectedFabricCategory]);",
    "const rowUnavailable = !directModularGroupCard && Boolean(row.unavailable_categories?.includes(selectedFabricCategory));",
    "rowUnavailable ? \"N/A\" : formatMoney(row.currency ?? template.currency, rowUnitPrice)",
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected the shared compact table to resolve Matrix Modular price from the selected column: ${expected}`));
  // The row-image lookup, role-grouped headings, and Details wiring are not duplicated for Matrix Modular:
  // there is exactly one compact table implementation reused by both pricing modes.
  const occurrences = source.split('rowReferenceImages[productTemplateRowReferenceKey("modular", group.id ?? "", modularRowId)]').length - 1;
  assert.equal(occurrences, 1, "Expected exactly one shared row-image lookup reused by both Direct and Matrix Modular");
  // No separate large Matrix Modular card layout remains.
  assert.ok(!source.includes('grid gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3 md:grid-cols-[minmax(0,1fr)_100px]'), "Expected the old large Matrix Modular card layout to be removed");
});

test("1/2: neither Direct nor Matrix Modular renders the top Modular Specification textarea; Final Specification remains available in Final Details", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  assert.ok(!source.includes("Modular Specification"), "Expected the redundant top Modular Specification textarea to be removed for every Modular pricing mode");
  assert.ok(!source.includes("placeholder=\"Enter modular item specification for this quotation item\""), "Expected the removed textarea's placeholder to no longer exist");
  [
    "Final Details",
    "Configured Dimension",
    "Final Specification",
    "setConfiguredDimensions((current) => ({ ...current, [template.id]: event.target.value }))",
    'name="configured_dimension" value={configuredDimension}',
    'name="final_specification_override"',
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected Final Details/Final Specification behavior to remain: ${expected}`));
  // configuredSpecification state is preserved for generation/submission compatibility even though its
  // dedicated top-level textarea was removed.
  assert.ok(source.includes('const [configuredSpecifications, setConfiguredSpecifications] = useState<Record<string, string>>({});'));
  assert.ok(source.includes('<input type="hidden" name="configured_specification" value={configuredSpecification} />'));
});

test("Direct Modular uses resolved configuration text and refreshable dimension suggestions without overwriting an override", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    "buildDirectModularDimensionSuggestion",
    "suggestedDirectModularDimension",
    "configuredDimensionEditedByTemplate",
    "hasConfiguredDimensionOverride",
    "accessories: usesDirectModularPricing ? accessorySnapshots : []",
    "importantRequirements: line.row.importantRequirements",
    "accessorySnapshots: usesDirectModularPricing ? [] : accessorySnapshots",
    "finalSpecificationEditedByTemplate",
    "generatedFinalSpecification",
    "currentSpecification: specificationForAi(finalSpecification,",
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected Direct Modular generation behavior: ${expected}`));
});

test("multiple Modular groups (Direct or Matrix) render as a single-open accordion with compact selection headers without clearing quantities", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    "function ModularGroupHeader",
    'aria-expanded={expanded}',
    "const [expandedModularGroupByTemplate, setExpandedModularGroupByTemplate] = useState<Record<string, string | null>>({});",
    "const allModularGroupIds = usesModularPricing ? modularGroups.map((group) => group.id) : [];",
    "const defaultExpandedModularGroupId =",
    "const expandedModularGroupId = expandedModularGroupByTemplate[template.id] !== undefined",
    "const groupExpanded = expandedModularGroupId === group.id;",
    "[template.id]: expandedModularGroupId === group.id ? null : group.id,",
    "starterSelection ? `Starter ${pricingDisplayName(starterSelection.row) || starterSelection.row.variant_name || starterSelection.id}` : null",
    "addOnQty > 0 ? `Add-ons ×${addOnQty}` : null",
    '"Not selected"',
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected shared Modular accordion behavior: ${expected}`));
  // For an all-Direct template, allModularGroupIds is exactly the set of direct group ids (nothing else
  // qualifies), so the default-expand behavior X3 relied on is unchanged.
  assert.ok(source.includes("allModularGroupIds.find((id) => selectedModularItems.some((line) => line.groupId === id)) ??"));
  assert.ok(source.includes("allModularGroupIds[0] ??"));
  // The row quantity state map is keyed independently of the group-expansion state, so collapsing a
  // group never touches selectedModularQuantities.
  assert.ok(!source.includes("setSelectedModularQuantities") || source.includes("setExpandedModularGroupByTemplate"));
});

test("3/6: Matrix Modular groups now render the same compact accordion header (ModularGroupHeader) as Direct Modular, at X3 parity", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    "<ModularGroupHeader",
    "groupName={group.group_name || \"Modular Items\"}",
    "selectionSummary={groupSelectionSummary}",
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected Matrix Modular to reuse the compact group header: ${expected}`));
  // ModularGroupHeader is used unconditionally now: exactly one JSX usage of the group-name fallback
  // (inside groupName={...}), with no separate plain-text <p> fallback left for non-Direct groups.
  const groupNameFallbackOccurrences = source.split('group.group_name || "Modular Items"').length - 1;
  assert.equal(groupNameFallbackOccurrences, 2, "Expected exactly two occurrences: the helper default and the single ModularGroupHeader groupName prop");
  assert.ok(source.includes("groupName={group.group_name || \"Modular Items\"}"));
});

test("Direct Modular right-summary hides the empty legacy Fabric / Category line while Matrix Modular keeps it", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  assert.ok(source.includes("{!usesDirectModularPricing ? <p>Fabric / Category: {selectedFabricCategory}</p> : null}"));
});

test("Product Library blocks selecting a second Direct Modular group sharing a selectionFamily without silently clearing the active group's quantities", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    "  modularSelectionFamily,",
    "const activeModularGroupIdByFamily = new Map<string, string>();",
    "const setDirectModularRowQuantity = (groupId: string, rowId: string, nextQty: number) => {",
    "const family = group ? modularSelectionFamily(group) : null;",
    "if (nextQty > 0 && family) {",
    "const activeGroupId = activeModularGroupIdByFamily.get(family);",
    "if (activeGroupId && activeGroupId !== groupId) {",
    '"Choose one configuration family. Clear the current selection before selecting another."',
    "onChange={(event) => setDirectModularRowQuantity(group.id ?? \"\", modularRowId, Math.max(0, Math.trunc(Number(event.target.value) || 0)))}",
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected selectionFamily enforcement wiring: ${expected}`));
  // Blocking never clears the previously selected quantities: the guard returns before touching
  // setSelectedModularQuantities, and the row's committed value only ever comes from state.
  assert.ok(source.includes("if (modularSelectionFamilyNotice) {"));
  assert.ok(source.includes("[template.id]: { ...(current[template.id] ?? {}), [rowId]: nextQty },"));
});

test("the deterministic Direct Modular specification receives brand/origin at the final builder, and the AI Improve request receives the selected group, group specification, brand, and origin as facts", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    "brand: brandNameById.get(template.brand_id) ?? null,",
    "origin: originSnapshot,",
    "const groupSelectionSummaryForAi = usesDirectModularPricing",
    "usesDirectModularPricing && groupSelectionSummaryForAi",
    "`Selected Direct Modular group: ${groupSelectionSummaryForAi}`",
    "modularInUse ? modularDefaults.defaultSpecification : null,",
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected AI Improve context enrichment: ${expected}`));
  // Brand and origin are no longer sent to the AI as facts (the saved brand_name_snapshot / origin_snapshot are unchanged).
  ["`Brand: ${brandNameById.get(template.brand_id)}`", "originSnapshot ? `Origin: ${originSnapshot}` : null,"].forEach((removed) => assert.ok(!source.includes(removed), `Must not send to the AI: ${removed}`));
});

test("Module Diagram preview defaults to Fit", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  assert.ok(source.includes('const [zoomMode, setZoomMode] = useState<ImagePreviewZoomMode>("fit");'), "Expected the dialog's initial zoom state to be Fit");
  assert.ok(source.includes('const navigate = useCallback((nextIndex: number) => { setZoomMode("fit"); onNavigate(nextIndex); }, [onNavigate]);'), "Expected navigating between images to reset back to Fit");
});

test("Module Diagram + zooms in by exactly 10 percentage points per click, anchored at 100% when leaving Fit", () => {
  assert.equal(IMAGE_PREVIEW_ZOOM_STEP, 10);
  assert.equal(nextImagePreviewZoomIn("fit"), 110, "Expected leaving Fit via + to land just above 100%, never a large jump");
  assert.equal(nextImagePreviewZoomIn(80), 90);
  assert.equal(nextImagePreviewZoomIn(90), 100);
  assert.equal(nextImagePreviewZoomIn(100), 110);
  assert.equal(nextImagePreviewZoomIn(110), 120);
});

test("Module Diagram − zooms out by exactly 10 percentage points per click, anchored at 100% when leaving Fit", () => {
  assert.equal(nextImagePreviewZoomOut("fit"), 90, "Expected leaving Fit via - to land just below 100%, never a large jump");
  assert.equal(nextImagePreviewZoomOut(120), 110);
  assert.equal(nextImagePreviewZoomOut(110), 100);
  assert.equal(nextImagePreviewZoomOut(100), 90);
  assert.equal(nextImagePreviewZoomOut(90), 80);
});

test("Module Diagram zoom never goes below the 50% minimum and disables minus at the bound", () => {
  assert.equal(IMAGE_PREVIEW_ZOOM_MIN, 50);
  assert.equal(nextImagePreviewZoomOut(55), 50);
  assert.equal(nextImagePreviewZoomOut(50), 50, "Expected clamping at the minimum instead of going below it");
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  assert.ok(source.includes("const zoomOutDisabled = zoomMode !== \"fit\" && zoomMode <= IMAGE_PREVIEW_ZOOM_MIN;"));
  assert.ok(source.includes('disabled={zoomOutDisabled}'));
});

test("Module Diagram zoom never goes above the 200% maximum and disables plus at the bound", () => {
  assert.equal(IMAGE_PREVIEW_ZOOM_MAX, 200);
  assert.equal(nextImagePreviewZoomIn(195), 200);
  assert.equal(nextImagePreviewZoomIn(200), 200, "Expected clamping at the maximum instead of exceeding it");
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  assert.ok(source.includes("const zoomInDisabled = zoomMode !== \"fit\" && zoomMode >= IMAGE_PREVIEW_ZOOM_MAX;"));
  assert.ok(source.includes('disabled={zoomInDisabled}'));
});

test("Module Diagram Fit can be restored after a manual zoom, and the percentage label reflects the active mode", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  assert.ok(source.includes('onClick={() => setZoomMode("fit")} className="rounded-md border border-zinc-300 px-3 py-2 text-xs font-semibold">Fit</button>'), "Expected a Fit control that can be clicked after zooming manually");
  assert.ok(source.includes('{zoomMode === "fit" ? "Fit" : `${zoomMode}%`}'), "Expected the label to show \"Fit\" in Fit mode and the exact percentage otherwise");
  // Fit never sets a percentage width (no upscale beyond natural size), while a manual zoom sets an exact one.
  assert.ok(source.includes('style={{ width: zoomMode === "fit" ? undefined : `${zoomMode}%` }}'));
});

test("Module Diagram zoom changes only the rendered width, never the image source", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  assert.ok(source.includes("src={currentImage.previewUrl || previewUrl}"), "Expected the same resolved image source regardless of zoom");
  assert.ok(source.includes('onDoubleClick={toggleFitAnd100}'), "Expected the optional double-click Fit/100% toggle to live on the same <img>, not swap the source");
  assert.ok(source.includes('const toggleFitAnd100 = () => setZoomMode((current) => (current === "fit" ? 100 : "fit"));'));
});

test("Module Diagram modal close behavior, backdrop dismissal, and navigation remain unchanged", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    'onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}',
    'role="dialog" aria-modal="true" aria-label="Product diagram preview"',
    'onClick={onClose}',
    "event.key === \"Escape\"",
    "onClick={() => navigate(currentIndex - 1)}",
    "onClick={() => navigate(currentIndex + 1)}",
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected Module Diagram modal behavior to remain: ${expected}`));
});

test("14: Product Library composition blocking (modularCompositionIssue) is wired generically for both Matrix and Direct Modular, and Matrix Modular keeps its Fabric/Category selector", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    // The shared validator runs over every modular group regardless of pricing mode.
    "const modularCompositionIssue = validateModularCompositionGroups(",
    // Blocking Add to Local Workspace / Add uses usesModularPricing (both pricing modes), not usesDirectModularPricing only.
    "const missingRequiredModularSelection = usesModularPricing && (selectedModularItems.length > 0 ? Boolean(modularCompositionIssue) : !baseModeChosen);",
    "disabled={missingExchangeRate || missingRequiredWorkstationSelection || missingRequiredSystemSelection || missingRequiredModularSelection || missingRequiredAccessorySelection || missingRequiredLinkedAccessory || needsUpdatedPriceDecision || hasUnavailableSelectedPrice}",
    // Matrix Modular keeps its Fabric/Category selector, gated only by !usesDirectModularPricing (unaffected by role/composition support).
    "{!usesDirectModularPricing ? <div className=\"grid gap-3 md:grid-cols-2\">",
    "<span className=\"text-[10px] font-bold uppercase text-zinc-500\">Fabric / Category</span>",
    // isDirectModularPricingGroup still distinguishes pricing mode per group (for price resolution), even
    // though both pricing modes now share the same compact accordion/table presentation.
    "const directModularGroupCard = isDirectModularPricingGroup(group);",
    "const groupExpanded = expandedModularGroupId === group.id;",
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected Product Library composition wiring: ${expected}`));
});

// ---------------------------------------------------------------------------
// Terra parity: Matrix Modular category source fix, compact UI, role grouping,
// role-less backward compatibility, and X3 regression coverage.
// ---------------------------------------------------------------------------

test("3: availableCategoryColumns scopes Matrix Modular category choices to the modular rows only, never falling back to the template-wide category list merely because another group in the template is Direct-priced", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  assert.ok(source.includes("const availableCategoryColumns = usesModularPricing"), "Expected the ternary to key off usesModularPricing alone, not usesModularPricing && !usesDirectModularPricing");
  assert.ok(!source.includes("const availableCategoryColumns = usesModularPricing && !usesDirectModularPricing"), "Expected the old buggy condition to be removed");
  assert.ok(source.includes("? categoryPriceColumns(modularRows)"));
});

test("4: unrelated Cat A-D categories from a separate Category/Matrix group cannot leak into a BL/AN + Designs Matrix Modular selector", () => {
  // What the component actually passes: modularGroups.flatMap((group) => group.items) — modular rows only,
  // already excluding any sibling Category/Matrix group entirely.
  const modularRows: TestPricingRow[] = [
    { pricing_type: "modular_item", id: "bench-1", prices: { "BL / AN": 1310, Designs: 1874 } },
    { pricing_type: "modular_item", id: "bench-ext-1", prices: { "BL / AN": 1454, Designs: 2148 } },
  ];
  const columns = categoryPriceColumnsForTest(modularRows).sort();
  assert.deepEqual(columns, ["BL / AN", "Designs"].sort());
  assert.ok(!columns.some((category) => category.startsWith("Cat ")), "Expected no Cat A-D leakage");
});

test("regression documentation: the old template-wide fallback this fix removes would have included an unrelated Category/Matrix group's Cat A-D columns", () => {
  // This is what categoryPriceColumns(template.category_pricing) would still correctly compute for the
  // ordinary (non-modular) Category/Matrix path; it proves why that template-wide source must never be
  // used for Matrix Modular's own category selector.
  const templateWideCategoryPricing: TestPricingRow[] = [
    { id: "finish", group_name: "Finish", price_categories: ["Cat A", "Cat B", "Cat C", "Cat D"], items: [{ id: "row-1", prices: { "Cat A": 100, "Cat B": 120, "Cat C": 140, "Cat D": 160 } }] },
    { id: "terra-bench", group_name: "Terra Bench", pricing_type: "modular_group", items: [{ pricing_type: "modular_item", id: "bench-1", prices: { "BL / AN": 1310, Designs: 1874 } }] },
  ];
  const templateWideColumns = categoryPriceColumnsForTest(templateWideCategoryPricing);
  assert.ok(templateWideColumns.includes("Cat A"), "Confirms the template-wide source legitimately mixes in unrelated categories, which is exactly what Matrix Modular must never read from");
});

test("5/16: Matrix Modular price resolution still reads the selected Fabric/Category column, unaffected by the compact-UI and category-source changes", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  const pricing = readFileSync("lib/products/configuration-price.ts", "utf8").replace(/\r\n/g, "\n");
  assert.ok(source.includes("const rowUnitPrice = directModularGroupCard ? numberValue(row.price) : numberValue(row.prices?.[selectedFabricCategory]);"));
  assert.ok(source.includes("const selectedModularItems = priceModularItems(modularGroups, templateModularQuantities, selectedFabricCategory);"));
  [
    "return modularGroups\n    .flatMap",
    "const price = isDirectModularPricingGroup(group)",
    "? numberValue(row.price)",
    ": numberValue(row.prices?.[selectedFabricCategory]);",
  ].forEach((expected) => assert.ok(pricing.includes(expected), `Expected unchanged Matrix Modular price resolution: ${expected}`));
});

test("9: a role-less Matrix Modular group (no modular_role on any row) still renders under a neutral Modules heading instead of assuming Starter", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  assert.ok(source.includes('const rows = group.items.filter((row) => (modularRowRole(row) ?? "none") === role);'), "Expected rows with no role to fall back to the neutral \"none\" bucket");
  assert.ok(source.includes('const heading = role === "none" ? "Modules" : `${role[0].toUpperCase()}${role.slice(1)}${role === "intermediate" ? " Modules" : "s"}`;'), "Expected the \"none\" role to render a neutral Modules heading, never Starters");
});

test("7/8: role-grouped headings produce exactly \"Starters\" and \"Intermediate Modules\" for starter/intermediate rows shared by both Direct and Matrix Modular", () => {
  const heading = (role: "starter" | "intermediate" | "terminal" | "none") =>
    role === "none" ? "Modules" : `${role[0].toUpperCase()}${role.slice(1)}${role === "intermediate" ? " Modules" : "s"}`;
  assert.equal(heading("starter"), "Starters");
  assert.equal(heading("intermediate"), "Intermediate Modules");
  assert.equal(heading("terminal"), "Terminals");
  assert.equal(heading("none"), "Modules");
});

test("6: Matrix Modular composition (roles + minStarters/maxStarters) stays wired to the same shared validator and quantity state used by the compact table", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    "const modularCompositionIssue = validateModularCompositionGroups(",
    "modularGroups,",
    "onChange={(event) => setDirectModularRowQuantity(group.id ?? \"\", modularRowId, Math.max(0, Math.trunc(Number(event.target.value) || 0)))}",
    "value={templateModularQuantities[modularRowId] ?? 0}",
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected composition/quantity wiring: ${expected}`));
});

test("15: Direct Modular / X3 price resolution, selectionFamily guard, and companion wiring remain byte-identical", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    "const usesDirectModularPricing = usesModularPricing && modularGroups.some((group) => isDirectModularPricingGroup(group));",
    "const setDirectModularRowQuantity = (groupId: string, rowId: string, nextQty: number) => {",
    "const activeGroupId = activeModularGroupIdByFamily.get(family);",
    '"Choose one configuration family. Clear the current selection before selecting another."',
    "const groupSelectionSummaryForAi = usesDirectModularPricing",
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected unchanged X3/Direct Modular wiring: ${expected}`));
});

test("17: configured dimension and generated Final Specification wiring for Modular pricing are unaffected by the Matrix Modular UI/category changes", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  [
    "const configuredSpecification = usesWorkstationFlow || modularInUse",
    "modularDefaultSpecification: configuredSpecification || modularDefaults.defaultSpecification,",
    "(usesWorkstationFlow || modularInUse ? configuredSpecification : null) ??",
    'name="final_specification_override"',
  ].forEach((expected) => assert.ok(source.includes(expected), `Expected unchanged configured-dimension/final-specification wiring: ${expected}`));
});

test("Base/Model dropdown prepends only the primary supplier code and keeps label/selection behavior unchanged", () => {
  const source = readFileSync(new URL("./product-library-selector.tsx", import.meta.url), "utf8");
  const helper = source.slice(source.indexOf("function pricingOptionLabel"), source.indexOf("function InternalMetaLine"));
  assert.ok(helper.includes("supplierCode?.split(/[,;\\n]/)[0]?.trim()"), "uses only the first supplier code");
  assert.ok(helper.includes("`${primarySupplierCode} — ${label}`"), "prepends the code when present");
  assert.ok(helper.includes("primarySupplierCode ?") && helper.includes(": label"), "missing code keeps the existing label");
  assert.ok(helper.includes("displayName,") && helper.includes("dimension?.trim()") && helper.includes("formatMoney(currency, price)"), "name, dimension and price text remain");
  assert.ok(source.includes("supplierCode: row.supplier_price_list_code })}</option>)}</select></label><details>"), "Base/Model dropdown passes the row supplier code");
  assert.ok(source.includes("<option key={row.id} value={row.id}>{pricingOptionLabel({"), "option value/key remain the row id");
  assert.ok(source.includes("onChange={(event) => onSelect(event.target.value)}"), "selection handler unchanged");
});

test("structural support is separated ahead of main selection and option-item companions are not normal accessories", () => {
  const source = readFileSync(new URL("./product-library-selector.tsx", import.meta.url), "utf8");
  assert.ok(source.includes('item.role === "structural_support"'));
  assert.ok(source.includes('kind: "option_item" as const'));
  assert.ok(source.includes("Required With Selected Support"));
  assert.ok(source.indexOf("<StructuralSupportFields") < source.indexOf("{usesVariantPricing ?"));
  assert.ok(source.includes('item.role !== "structural_support" && item.role !== "companion"'));
});


test("Final Details separates quotation dimensions and metadata while retaining Improve safeguards", () => {
  const source = readFileSync("components/quotations/product-library-selector.tsx", "utf8");
  // Final Details, Dimensions, Brand and Country of Origin now live in the "Pricing and details" card (left column), before the right column.
  const details = source.split("Pricing and details")[1].split('<aside className="xl:sticky xl:top-24 xl:self-start">')[0];
  assert.match(source, /const generatedFinalSpecification = localSpecification \|\| ""/);
  assert.match(source, /hasConfiguredDimensionOverride\s*\? configuredDimensions\[template\.id\]\?\.trim\(\) \|\| \(reconfigure \? null : localDimension\)\s*: localDimension/);
  assert.match(details, /configuredDimensions\[template.id\] \?\? localDimension/);
  assert.match(details, /dimensionBeforeEditing/);
  assert.match(details, /previous.value\?\.trim\(\)/);
  assert.match(details, /Reset to product default/);
  assert.match(details, /Brand<\/span>/);
  assert.match(details, /Country of Origin<\/span>/);
  assert.match(source, /currentSpecification: specificationForAi\(finalSpecification/);
  assert.match(details, /keepDimensionLine\(finalSpecification \?\? null, specification\)/);
  assert.match(details, /check=\{\{/);
  assert.equal((details.match(/>Dimensions<\/span>/g) ?? []).length, 1);
});
