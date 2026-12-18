export type RecolorOptions = {
  mode: "none" | "grayscale" | "tint";
  tint?: string;
  strength: number;
  brightness: number;
  contrast: number;
};

export function hasRecolorEffect({ mode, strength, brightness, contrast }: RecolorOptions) {
  return (mode !== "none" && strength > 0) || brightness !== 0 || contrast !== 0;
}

function clampChannel(value: number) {
  return Math.max(0, Math.min(255, value));
}

/** Returns a new RGBA buffer. Invalid or missing tint hex falls back to grayscale. */
export function applyRecolor(
  { data }: { data: Uint8ClampedArray },
  options: RecolorOptions,
) {
  const result = new Uint8ClampedArray(data);
  if (!hasRecolorEffect(options)) return result;

  const { mode, tint, strength, brightness, contrast } = options;
  const tintValue = mode === "tint" && tint && /^#[\da-f]{6}$/i.test(tint)
    ? Number.parseInt(tint.slice(1), 16)
    : null;
  const tintChannels = tintValue === null
    ? null
    : [(tintValue >> 16) & 255, (tintValue >> 8) & 255, tintValue & 255];
  const amount = mode === "none" ? 0 : strength / 100;
  const contrastFactor = (100 + contrast) / (100 - contrast);
  const brightnessOffset = (brightness / 100) * 255;

  for (let index = 0; index < data.length; index += 4) {
    const luma = 0.2126 * data[index] + 0.7152 * data[index + 1] + 0.0722 * data[index + 2];
    for (let channel = 0; channel < 3; channel++) {
      const original = data[index + channel];
      // Interpolate through the chosen tint at middle grey, from black to white.
      const toned = tintChannels
        ? luma <= 127.5
          ? tintChannels[channel] * (luma / 127.5)
          : tintChannels[channel] + (255 - tintChannels[channel]) * ((luma - 127.5) / 127.5)
        : luma;
      const blended = original + (toned - original) * amount;
      result[index + channel] = clampChannel((blended - 127.5) * contrastFactor + 127.5 + brightnessOffset);
    }
  }
  return result;
}
