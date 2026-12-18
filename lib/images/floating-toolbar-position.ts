type ToolbarAnchor = { left: number; right: number; top: number; bottom: number };
type Size = { width: number; height: number };

const viewportMargin = 8;
const gap = 4;

export function floatingToolbarPosition(anchor: ToolbarAnchor, toolbar: Size, viewport: Size) {
  if (anchor.bottom <= 0 || anchor.top >= viewport.height || anchor.right <= 0 || anchor.left >= viewport.width) {
    return null;
  }

  const below = Math.max(0, viewport.height - viewportMargin - anchor.bottom - gap);
  const above = Math.max(0, anchor.top - gap - viewportMargin);
  const placeBelow = below >= toolbar.height || (above < toolbar.height && below >= above);
  const maxHeight = placeBelow ? below : above;
  if (maxHeight === 0) return null;

  const centeredLeft = (anchor.left + anchor.right - toolbar.width) / 2;
  const left = Math.max(viewportMargin, Math.min(centeredLeft, viewport.width - viewportMargin - toolbar.width));
  const top = placeBelow ? anchor.bottom + gap : anchor.top - gap - Math.min(toolbar.height, maxHeight);
  return { left, top, maxHeight };
}
