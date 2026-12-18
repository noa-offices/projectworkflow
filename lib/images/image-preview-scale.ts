export function previewScale(
  frameWidth: number,
  frameHeight: number,
  maxWidth: number,
  maxHeight = Infinity,
) {
  return Math.max(1, Math.min(maxWidth / frameWidth, maxHeight / frameHeight));
}
