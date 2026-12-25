export function pageNumber(value, count) {
  const n = Number(value);
  return /^\d+$/.test(value) && n >= 1 && n <= count ? n : null;
}

export function scaleFor(mode, size, width, height) {
  if (typeof mode === "number") return mode;
  const fit = width / size.width;
  return mode === "page" ? Math.min(fit, height / size.height) : fit;
}
