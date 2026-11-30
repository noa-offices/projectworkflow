const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readUuid(value: FormDataEntryValue | null) {
  return typeof value === "string" && value.length === 36 && uuid.test(value) ? value : null;
}

export function brandCategoryRedirect(formData: FormData, message: string, archive = false) {
  const brandId = readUuid(formData.get("brand_id"));
  const mainId = readUuid(formData.get("redirect_category_id"));
  const path = "/products/brands";

  if (!archive && !brandId && !mainId) return `${path}?message=${encodeURIComponent(message)}`;

  const query = new URLSearchParams();
  if (archive) query.set("status", "archive");
  if (brandId) query.set("brand", brandId);
  if (mainId) query.set("category", mainId);
  query.set("message", message);
  return `${path}?${query.toString()}`;
}
