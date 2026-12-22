type ImagePath = { bucket: string; path: string };
type ImageEntry = readonly [id: string, value: string | null];
type SigningStorage = {
  from(bucket: string): {
    createSignedUrl(path: string, expiresIn: number): Promise<{
      data: { signedUrl: string } | null;
      error: { message: string } | null;
    }>;
  };
};

const signingConcurrency = 8;
const expirySeconds = 60 * 60;

function normalizePath({ bucket, path }: ImagePath): ImagePath {
  path = path.replace(/^\/+/, "");
  const url = /^https?:\/\/[^/]+\/storage\/v1\/object\/(?:sign|public|authenticated)\/([^/]+)\/([^?#]+)/i.exec(path);
  if (url?.[1] === bucket) {
    try {
      path = decodeURIComponent(url[2]);
    } catch {
      // Leave malformed references for Storage's normal error handling.
    }
  }
  return { bucket, path: path.replace(/^\/+/, "") };
}

function pathKey({ bucket, path }: ImagePath) {
  return `${bucket}/${path}`;
}

export function normalizedImageSigningKey(path: ImagePath) {
  return pathKey(normalizePath(path));
}

export async function signImagePaths(storage: SigningStorage, paths: ImagePath[], errorLabel: string) {
  const unique = new Map<string, ImagePath>();
  for (const path of paths) {
    const normalized = normalizePath(path);
    unique.set(pathKey(normalized), normalized);
  }

  const urls = new Map<string, string | null>();
  const entries = [...unique];
  for (let index = 0; index < entries.length; index += signingConcurrency) {
    await Promise.all(entries.slice(index, index + signingConcurrency).map(async ([key, { bucket, path }]) => {
      const { data, error } = await storage.from(bucket).createSignedUrl(path, expirySeconds);
      if (error) console.error(errorLabel, error.message);
      urls.set(key, error ? null : data?.signedUrl ?? null);
    }));
  }
  return urls;
}

export async function signDocumentImages(storage: SigningStorage, entries: readonly ImageEntry[], errorLabel: string) {
  const targets = new Map<string, ImagePath>();
  for (const [, value] of entries) {
    // Document pages already use these URLs as supplied.
    if (!value || /^(https?:|data:|\/)/i.test(value) || targets.has(value)) continue;
    const bucket = value.startsWith("product-images:") ? "product-images" : "quote-images";
    const prefix = `${bucket}:`;
    targets.set(value, normalizePath({ bucket, path: value.startsWith(prefix) ? value.slice(prefix.length) : value }));
  }

  const urls = await signImagePaths(storage, [...targets.values()], errorLabel);
  return (group: readonly ImageEntry[]) => group.map(([id, value]) => {
    const target = value ? targets.get(value) : undefined;
    return [id, target ? urls.get(pathKey(target)) ?? null : value || null] as const;
  });
}
