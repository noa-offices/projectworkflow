import { normalizedImageSigningKey, signImagePaths } from "../quotations/document-image-signing";

export function isDirectMaterialImageUrl(value: string) {
  return /^(https?:|blob:|data:|\/)/i.test(value);
}

function productImagePath(value: string) {
  const bucket = "product-images";
  const prefix = `${bucket}:`;
  return { bucket, path: value.startsWith(prefix) ? value.slice(prefix.length) : value };
}

export async function signMaterialImages<Material extends { image_url: string | null }>(
  storage: Parameters<typeof signImagePaths>[0],
  materials: readonly Material[],
) {
  const paths = materials.flatMap(({ image_url }) =>
    image_url && !isDirectMaterialImageUrl(image_url) ? [productImagePath(image_url)] : [],
  );
  const signed = await signImagePaths(storage, paths, "BRAND MATERIAL IMAGE SIGN ERROR");
  return materials.map((material) => {
    const value = material.image_url;
    const signedUrl = value && !isDirectMaterialImageUrl(value)
      ? signed.get(normalizedImageSigningKey(productImagePath(value))) ?? null
      : value || null;
    return { ...material, signed_image_url: signedUrl };
  });
}
