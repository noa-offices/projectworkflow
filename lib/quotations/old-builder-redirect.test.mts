import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import nextConfig from "../../next.config";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

test("the old builder route redirects temporarily to the local builder", async () => {
  // Depending on how the config is loaded here, the object sits one "default" deeper.
  const config = (nextConfig as typeof nextConfig & { default?: typeof nextConfig }).default ?? nextConfig;
  assert.deepEqual(await config.redirects?.(), [
    { source: "/quotations/:id/builder", destination: "/quotations/:id/local-builder", permanent: false },
  ]);
});

test("no user link leads to the old builder any more", () => {
  for (const path of ["components/quotations/local-quotation-builder.tsx", "app/clients/projects/[id]/page.tsx"]) {
    const source = read(path);
    assert.doesNotMatch(source, /Open Legacy Builder|Fallback only/, path);
    assert.doesNotMatch(source, /\/builder[`"'?#]/, path);
  }
  const project = read("app/clients/projects/[id]/page.tsx");
  assert.match(project, /href=\{`\/quotations\/\$\{quotation\.id\}\/local-builder`\}/);
  assert.match(project, /Open Summary/);
  const builder = read("components/quotations/local-quotation-builder.tsx");
  assert.match(builder, /href=\{`\/quotations\/\$\{workspace\.server_quotation_id\}`\}[^>]*>Summary<\/Link>/);
  assert.match(builder, /Import Backup JSON/);
});
