// Rectangle geometry for crop windows inside one source image.
// Pixel counts are exact: a window covers w*h unit pixels, and two windows
// share overlapW*overlapH pixels (touching edges share nothing).

export function validateRect(rect, field = "rect") {
  if (rect == null || typeof rect !== "object") {
    throw new RangeError(`${field} must be an object with x, y, w, h`);
  }
  for (const key of ["x", "y", "w", "h"]) {
    if (!Number.isInteger(rect[key])) {
      throw new RangeError(`${field}.${key} must be a whole number`);
    }
  }
  if (rect.x < 0 || rect.y < 0) throw new RangeError(`${field}.x and ${field}.y must be >= 0`);
  if (rect.w <= 0 || rect.h <= 0) throw new RangeError(`${field}.w and ${field}.h must be > 0`);
  return Object.freeze({ x: rect.x, y: rect.y, w: rect.w, h: rect.h });
}

/** Intersection rectangle of a and b, or null when they share no pixel. */
export function intersectionRect(a, b) {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  if (right <= x || bottom <= y) return null;
  return Object.freeze({ x, y, w: right - x, h: bottom - y });
}

/** Number of pixels shared by two windows of the same source image. */
export function intersectionPixels(a, b) {
  const hit = intersectionRect(a, b);
  return hit ? hit.w * hit.h : 0;
}
