import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { getProductPhotos, isMcpContentResult, productPhotoPath, templatePhotoList } from "./product-photos";

test("only the app's own product bucket paths are read, never outside addresses", () => {
  assert.equal(productPhotoPath("product-images:product-templates/a/b.jpg"), "product-templates/a/b.jpg");
  assert.equal(productPhotoPath("product-templates/a/b.webp"), "product-templates/a/b.webp");
  assert.equal(productPhotoPath("brand-materials/x/y.png"), "brand-materials/x/y.png");
  assert.equal(productPhotoPath("https://evil.example/a.jpg"), null);
  assert.equal(productPhotoPath("quote-images:quotation-items/a.jpg"), null);
  assert.equal(productPhotoPath("product-templates/../secret"), null);
  assert.equal(productPhotoPath(null), null);
});

test("photos come main first, then 1-20, without repeats", () => {
  const list = templatePhotoList({ default_image_url: "product-templates/t/main.jpg", proposed_image_url_1: "product-templates/t/main.jpg", proposed_image_url_2: "product-templates/t/2.jpg", proposed_image_url_5: "https://x.test/5.jpg", proposed_image_url_7: "product-templates/t/7.jpg" });
  assert.deepEqual(list.map((item) => item.image), ["default", 2, 7]);
});

async function fakeClient(photoCount: number) {
  const jpeg = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#996633" } }).jpeg().toBuffer();
  const row: Record<string, unknown> = { id: "t1", template_name: "Curve Sofa", is_active: true, default_image_url: "product-templates/t1/0.jpg" };
  for (let index = 1; index < photoCount; index += 1) row[`proposed_image_url_${index}`] = `product-templates/t1/${index}.jpg`;
  const downloads: string[] = [];
  const client = {
    from: () => ({ select: () => ({ in: async () => ({ data: [row], error: null }) }) }),
    storage: { from: (bucket: string) => ({ download: async (path: string) => { downloads.push(`${bucket}:${path}`); return { data: new Blob([new Uint8Array(jpeg)]), error: null }; } }) },
  };
  return { client: client as never, downloads };
}

test("shows up to 3 small photos per call and pages on with skip", async () => {
  const { client, downloads } = await fakeClient(8);
  const first = await getProductPhotos(client, { template_ids: ["t1", "missing"] });
  assert.ok(isMcpContentResult(first));
  const head = JSON.parse((first.mcpContent[0] as { text: string }).text);
  assert.deepEqual(head.products[0], { template_id: "t1", product: "Curve Sofa", total_photos: 8, shown: "1-3", next_skip: 3 });
  assert.equal(head.products[1].total_photos, 0);
  const images = first.mcpContent.filter((block) => block.type === "image") as Array<{ data: string }>;
  assert.equal(images.length, 3);
  const meta = await sharp(Buffer.from(images[0].data, "base64")).metadata();
  assert.ok((meta.width ?? 0) <= 512 && meta.format === "jpeg");
  assert.ok(downloads.every((item) => item.startsWith("product-images:")));

  const last = await getProductPhotos(client, { template_ids: ["t1"], skip: 6 });
  const lastHead = JSON.parse((last.mcpContent[0] as { text: string }).text);
  assert.deepEqual(lastHead.products[0], { template_id: "t1", product: "Curve Sofa", total_photos: 8, shown: "7-8" });
});
