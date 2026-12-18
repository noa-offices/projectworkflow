"use client";

const maxOptimizedImageSizeBytes = 3 * 1024 * 1024;
const targetImageSizeBytes = 600 * 1024;
const maxLongEdgeCandidates = [1600, 1400, 1200];
const qualityCandidates = [0.82, 0.76, 0.70, 0.64];
const outputType = "image/webp";
const supportedInputTypes = new Set(["image/png", "image/jpeg", "image/webp"]);

export type CompressProductImageResult = {
  compressionApplied: boolean;
  compressedFile: File;
  compressedSizeBytes: number;
  originalSizeBytes: number;
};

function encodeWebP(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob?.type === outputType) {
        resolve(blob);
        return;
      }

      reject(new Error("Image could not be compressed in this browser."));
    }, outputType, quality);
  });
}

function loadImageFromFile(file: File) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Selected image could not be read."));
    };
    image.src = objectUrl;
  });
}

function resizedDimensions(width: number, height: number, maxLongEdge: number) {
  const longestEdge = Math.max(width, height);

  if (longestEdge <= maxLongEdge) {
    return { height, width };
  }

  const scale = maxLongEdge / longestEdge;
  return {
    height: Math.max(1, Math.round(height * scale)),
    width: Math.max(1, Math.round(width * scale)),
  };
}

type ProductImageCompressionStep =
  | { kind: "encode"; width: number; height: number; quality: number }
  | { kind: "compressed"; candidateIndex: number }
  | { kind: "original" };

export function getProductImageCompressionStep(
  width: number,
  height: number,
  originalSizeBytes: number,
  candidateSizes: readonly number[],
): ProductImageCompressionStep {
  let bestIndex = -1;
  let bestSize = Infinity;
  for (const [index, size] of candidateSizes.entries()) {
    if (size < bestSize) {
      bestIndex = index;
      bestSize = size;
    }
  }

  const longestEdge = Math.max(width, height);
  const edges = maxLongEdgeCandidates.filter(
    (edge, index) => index === 0 || edge < longestEdge,
  );
  const edge = edges[Math.floor(candidateSizes.length / qualityCandidates.length)];
  const qualityIndex = candidateSizes.length % qualityCandidates.length;

  if (
    edge !== undefined &&
    bestSize > targetImageSizeBytes &&
    (qualityIndex !== 0 || bestSize > maxOptimizedImageSizeBytes)
  ) {
    return { kind: "encode", ...resizedDimensions(width, height, edge), quality: qualityCandidates[qualityIndex] };
  }

  if (bestSize <= maxOptimizedImageSizeBytes && bestSize < originalSizeBytes) {
    return { kind: "compressed", candidateIndex: bestIndex };
  }
  if (originalSizeBytes <= maxOptimizedImageSizeBytes) {
    return { kind: "original" };
  }
  throw new Error("Image is still larger than 3 MB after compression. Please choose a smaller image.");
}

function drawImageToCanvas(image: CanvasImageSource, width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Image compression is not supported in this browser.");
  }

  context.drawImage(image, 0, 0, width, height);
  return canvas;
}

export async function compressProductImage(file: File): Promise<CompressProductImageResult> {
  if (!supportedInputTypes.has(file.type)) {
    throw new Error("Only PNG, JPG, JPEG, and WebP images can be uploaded.");
  }

  const sourceImage = await loadImageFromFile(file);
  const compressed = await compressToCandidate(sourceImage, file.size);
  const compressedFile = compressed
    ? new File([compressed], `${file.name.replace(/\.[^.]+$/, "") || "image"}.webp`, {
        lastModified: file.lastModified,
        type: outputType,
      })
    : file;

  return {
    compressedFile,
    compressedSizeBytes: compressedFile.size,
    compressionApplied: compressed !== null,
    originalSizeBytes: file.size,
  };
}

export async function compressProductImageCanvas(canvas: HTMLCanvasElement, name: string): Promise<File> {
  // An edited canvas has no original file to fall back to.
  const compressed = await compressToCandidate(canvas, Infinity);
  if (!compressed) throw new Error("Edited image could not be compressed.");
  return new File([compressed], name, { type: outputType });
}

async function compressToCandidate(
  sourceImage: HTMLImageElement | HTMLCanvasElement,
  originalSizeBytes: number,
): Promise<Blob | null> {
  const candidates: Blob[] = [];
  let canvas: HTMLCanvasElement | undefined;

  while (true) {
    const step = getProductImageCompressionStep(
      sourceImage.width,
      sourceImage.height,
      originalSizeBytes,
      candidates.map((candidate) => candidate.size),
    );
    if (step.kind === "encode") {
      if (!canvas || canvas.width !== step.width || canvas.height !== step.height) {
        canvas = drawImageToCanvas(sourceImage, step.width, step.height);
      }
      candidates.push(await encodeWebP(canvas, step.quality));
      continue;
    }

    return step.kind === "compressed" ? candidates[step.candidateIndex] : null;
  }
}

export { maxOptimizedImageSizeBytes };
