import { McpServer } from "@modelcontextprotocol/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { canManageProductLibrary, canUseQuotations, canViewClientPayments } from "../auth";
import type { AppRole } from "../supabase/types";
import { getProductTemplate, listBrands, listProductCategories, searchProductTemplates, setupGuide, EXTRACTION_FOCUSES, PLANNING_FOCUSES } from "./products";
import { checkProductJson } from "./product-json";
import { getProjectPaymentStatus, getQuotationSummary, searchQuotations } from "./quotations";

export type McpUser = { id: string; name: string; role: AppRole | null };

type Tool = {
  name: string;
  description: string;
  input: z.ZodObject;
  allowed: (role: AppRole | null) => boolean;
  run: (client: SupabaseClient, args: never, user: McpUser) => Promise<unknown> | unknown;
};

const everyone = () => true;
const id = z.uuid();
const offset = z.number().int().min(0).optional().describe("Skip this many results to read the next page.");

const TOOLS: Tool[] = [
  {
    name: "whoami",
    description: "Use first. Returns the signed-in staff member's name, role and the tools that role may use.",
    input: z.object({}),
    allowed: everyone,
    run: (_client, _args, user) => ({ name: user.name, role: user.role, tools: toolsForRole(user.role).map((tool) => tool.name), access: "read-only" }),
  },
  {
    name: "list_brands",
    description: `Use to find a brand id before searching products or checking product JSON. Returns brand ids and names, 25 at a time.`,
    input: z.object({ search: z.string().optional(), offset }),
    allowed: canManageProductLibrary,
    run: listBrands,
  },
  {
    name: "list_product_categories",
    description: "Use to find main and sub category ids, optionally for one brand. A row with parent_id is a sub category. 25 at a time.",
    input: z.object({ brand_id: id.optional(), search: z.string().optional(), offset }),
    allowed: canManageProductLibrary,
    run: listProductCategories,
  },
  {
    name: "search_product_templates",
    description: "Use to find products in the Product Library by name or code, optionally within a brand or category. Returns id, name, brand, category, lifecycle and the last price check date. 25 at a time.",
    input: z.object({ text: z.string().optional(), brand_id: id.optional(), category_id: id.optional(), offset }),
    allowed: canManageProductLibrary,
    run: searchProductTemplates,
  },
  {
    name: "get_product_template",
    description: "Use to see how one product is set up: which pricing sections it has, matrix column labels, row names, option and material groups and specification text. Price amounts are included only for roles that can see prices in the app. Long lists show 25 entries; pass row_offset for the next ones.",
    input: z.object({ template_id: id, row_offset: z.number().int().min(0).optional() }),
    allowed: canManageProductLibrary,
    run: (client, args, user) => getProductTemplate(client, args, canManageProductLibrary(user.role)),
  },
  {
    name: "get_product_setup_guide",
    description: "Use before writing product JSON. Returns ProjectWorkflow's own Smart Setup instructions for one furniture focus, which define the exact JSON the app imports. Give either focus or planning_focus. The text comes in numbered parts: read every part before writing JSON.",
    input: z.object({ focus: z.enum(EXTRACTION_FOCUSES).optional(), planning_focus: z.enum(PLANNING_FOCUSES).optional(), part: z.number().int().min(1).optional() }),
    allowed: canManageProductLibrary,
    run: (_client, args) => setupGuide(args),
  },
  {
    name: "check_product_json",
    description: "Use to test a product JSON draft before a person imports it. Runs the app's own import checks and a duplicate-name check. Returns ok or blocked, the problems, warnings and row counts. Saves nothing.",
    input: z.object({ json: z.string(), brand_id: id.optional(), category_id: id.optional() }),
    allowed: canManageProductLibrary,
    run: checkProductJson,
  },
  {
    name: "search_quotations",
    description: "Use to find quotations by quotation number, title or client name. Returns number, client, status, total, date and owner. 25 at a time.",
    input: z.object({ text: z.string().optional(), offset }),
    allowed: canUseQuotations,
    run: searchQuotations,
  },
  {
    name: "get_quotation_summary",
    description: "Use for one quotation: sections with item counts and values, totals including VAT, status, project variations and other quotations of the same project.",
    input: z.object({ quotation_id: id.optional(), quotation_no: z.string().optional() }),
    allowed: canUseQuotations,
    run: getQuotationSummary,
  },
  {
    name: "get_project_payment_status",
    description: "Use for money received on a confirmed project: payment stages, receipts totals, outstanding amount and tax invoices. Give the order number or the quotation number.",
    input: z.object({ order_no: z.string().optional(), quotation_no: z.string().optional() }),
    allowed: canViewClientPayments,
    run: getProjectPaymentStatus,
  },
];

/** Warehouse staff, viewers and unknown roles only ever get whoami. */
export function toolsForRole(role: AppRole | null): Tool[] {
  const staff = canUseQuotations(role) || canManageProductLibrary(role) || canViewClientPayments(role);
  return TOOLS.filter((tool) => tool.name === "whoami" || (staff && tool.allowed(role)));
}

export function buildMcpServer(client: SupabaseClient, user: McpUser): McpServer {
  const server = new McpServer({ name: "projectworkflow", version: "1.0.0" });
  for (const tool of toolsForRole(user.role)) {
    server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: tool.input, annotations: { readOnlyHint: true } },
      async (args: unknown) => {
        let ok = false;
        try {
          const value = await tool.run(client, args as never, user);
          ok = true;
          return { content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value, null, 1) }] };
        } catch (error) {
          return { content: [{ type: "text" as const, text: error instanceof Error ? error.message : "The tool failed." }], isError: true };
        } finally {
          console.info("[mcp] tool", { userId: user.id, tool: tool.name, ok });
        }
      },
    );
  }
  return server;
}
