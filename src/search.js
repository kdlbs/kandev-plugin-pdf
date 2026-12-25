// Fold each character separately to retain UTF-16 offsets when casing changes length.
function fold(text, offsets) {
  let value = "",
    index = 0;
  for (const char of text) {
    const lower = char.toLowerCase();
    if (offsets) for (let i = 0; i < lower.length; i++) offsets.push(index);
    index += char.length;
    value += lower;
  }
  offsets?.push(index);
  return value;
}
export function matches(items, query) {
  if (!query) return [];
  const offsets = [],
    text = fold(items.map((i) => i.str).join(""), offsets),
    needle = fold(query);
  const found = [];
  for (
    let i = text.indexOf(needle);
    i >= 0;
    i = text.indexOf(needle, i + needle.length)
  ) {
    if (found.length >= 10000) throw Error("limit");
    found.push([offsets[i], offsets[i + needle.length]]);
  }
  return found;
}
export async function search(count, query, read, current) {
  const hits = [];
  let hasText = false;
  try {
    for (let page = 1; page <= count; page++) {
      if (!current()) return null;
      const items = await read(page);
      if (!current()) return null;
      if (items.some((item) => item.str.trim())) hasText = true;
      for (const [start, end] of matches(items, query)) {
        if (hits.length >= 10000) throw Error("limit");
        hits.push({ page, start, end });
      }
    }
  } catch {
    return current() ? { hits: [], status: "partial" } : null;
  }
  return { hits, status: hits.length ? "match" : hasText ? "empty" : "scan" };
}

export function highlight(layer, hit) {
  layer.querySelectorAll(".pdf-hit").forEach((el) => el.remove());
  if (!hit) return;
  let offset = 0;
  const area = layer.getBoundingClientRect();
  for (const span of layer.querySelectorAll("span")) {
    const node = span.firstChild;
    if (!node) continue;
    const next = offset + node.length;
    if (offset < hit.end && next > hit.start) {
      const range = new Range();
      range.setStart(node, Math.max(0, hit.start - offset));
      range.setEnd(node, Math.min(node.length, hit.end - offset));
      for (const rect of range.getClientRects()) {
        const marker = document.createElement("i");
        marker.className = "pdf-hit";
        Object.assign(marker.style, {
          left: rect.left - area.left + "px",
          top: rect.top - area.top + "px",
          width: rect.width + "px",
          height: rect.height + "px",
        });
        layer.append(marker);
      }
    }
    offset = next;
  }
}
