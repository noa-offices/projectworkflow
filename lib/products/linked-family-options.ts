type LinkedFamilyTemplate = {
  id: string;
  brand_id: string;
  template_name: string;
  template_code: string | null;
  sub_category_id: string | null;
};

type LinkedFamilyOption = { id: string; label: string };

export type LinkedFamilyPickerOptions = {
  mainBrandName: string;
  mainOptions: LinkedFamilyOption[];
  otherBrands: { brandId: string; brandName: string; options: LinkedFamilyOption[] }[];
};

export function buildLinkedFamilyOptions(
  parent: Pick<LinkedFamilyTemplate, "id" | "brand_id">,
  templates: readonly LinkedFamilyTemplate[],
  brandNames: ReadonlyMap<string, string>,
  categoryNames: ReadonlyMap<string, string>,
): LinkedFamilyPickerOptions {
  const candidates = templates
    .filter((template) => template.id !== parent.id)
    .sort((left, right) => left.template_name.localeCompare(right.template_name))
    .map((template) => {
      const category = categoryNames.get(template.sub_category_id ?? "")?.trim();
      const code = template.template_code?.trim();
      const name = template.template_name;
      const label = category ? `${name} (${category})` : name;
      return {
        id: template.id,
        brandId: template.brand_id,
        label: !category && code ? `${label} - ${code}` : label,
        duplicateCode: category ? code : undefined,
      };
    });

  const labelCounts = new Map<string, number>();
  for (const { label } of candidates) {
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }

  const optionsByBrand = new Map<string, LinkedFamilyOption[]>();
  for (const { id, brandId, label, duplicateCode } of candidates) {
    const options = optionsByBrand.get(brandId) ?? [];
    const needsCode = (labelCounts.get(label) ?? 0) > 1 && duplicateCode;
    options.push({ id, label: needsCode ? `${label} - ${duplicateCode}` : label });
    optionsByBrand.set(brandId, options);
  }

  const mainOptions = optionsByBrand.get(parent.brand_id) ?? [];
  optionsByBrand.delete(parent.brand_id);
  const otherBrands = Array.from(optionsByBrand, ([brandId, options]) => ({
    brandId,
    brandName: brandNames.get(brandId) ?? "Unknown brand",
    options,
  })).sort((left, right) => left.brandName.localeCompare(right.brandName));

  return {
    mainBrandName: brandNames.get(parent.brand_id) ?? "Unknown brand",
    mainOptions,
    otherBrands,
  };
}
