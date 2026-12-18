import { fullRect, rectToPixels, type CropRect } from "./image-crop-rect";
import { applyRecolor, hasRecolorEffect, type RecolorOptions } from "./image-recolor";

export async function loadRecolorSource(url: string, signal: AbortSignal) {
  let response: Response;
  try {
    response = await fetch(url, { signal });
  } catch {
    throw new Error("The source image could not be fetched for editing.");
  }
  if (!response.ok) throw new Error("The source image could not be fetched for editing.");
  return createImageBitmap(await response.blob());
}

export function drawCroppedRecoloredImage(source: ImageBitmap, cropRect: CropRect | null, options: RecolorOptions, maxLongEdge: number) {
  const crop = rectToPixels(cropRect ?? fullRect, source.width, source.height);
  const scale = Math.min(1, maxLongEdge / Math.max(crop.w, crop.h));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(crop.w * scale));
  canvas.height = Math.max(1, Math.round(crop.h * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image editing is unavailable in this browser.");

  context.drawImage(source, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height);
  if (hasRecolorEffect(options)) {
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    pixels.data.set(applyRecolor(pixels, options));
    context.putImageData(pixels, 0, 0);
  }
  return canvas;
}
