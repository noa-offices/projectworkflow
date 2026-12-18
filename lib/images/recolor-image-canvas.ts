import { applyRecolor, type RecolorOptions } from "./image-recolor";

export async function loadRecolorSource(url: string, signal: AbortSignal) {
  let response: Response;
  try {
    response = await fetch(url, { signal });
  } catch {
    throw new Error("The source image could not be fetched for colour editing.");
  }
  if (!response.ok) throw new Error("The source image could not be fetched for colour editing.");
  return createImageBitmap(await response.blob());
}

export function drawRecoloredImage(source: ImageBitmap, options: RecolorOptions, maxLongEdge: number) {
  const scale = Math.min(1, maxLongEdge / Math.max(source.width, source.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Colour editing is unavailable in this browser.");

  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  pixels.data.set(applyRecolor(pixels, options));
  context.putImageData(pixels, 0, 0);
  return canvas;
}
