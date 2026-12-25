import { TextLayer } from "./document.js";
import { scaleFor } from "./reader.js";
import { highlight, search } from "./search.js";

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
function element(name, cls) {
  const node = document.createElement(name);
  node.className = cls;
  return node;
}

// The scroller owns its page nodes. React owns the controls and surrounding frame.
export async function mountPages(doc, view, signal, notify, fail) {
  const first = (await doc.page(1)).getViewport({ scale: 1 });
  signal.throwIfAborted();
  const slots = Array.from({ length: doc.count }, (_, i) => {
    const node = element("div", "pdf-sheet");
    node.dataset.page = String(i + 1);
    view.append(node);
    return { node, size: first, number: i + 1 };
  });
  let mode = "width",
    current = slots[0],
    frame,
    version = 0,
    query = 0,
    hit,
    queued = false,
    busy = false;
  let pendingReveal = false,
    focusPage;
  const mounted = new Set();
  const scale = (slot) =>
    scaleFor(
      mode,
      slot.size,
      Math.max(1, view.clientWidth - 24),
      Math.max(1, view.clientHeight - 24),
    );
  function resize(slot) {
    const { width, height } = slot.size,
      s = scale(slot);
    slot.node.style.width = width * s + "px";
    slot.node.style.height = height * s + "px";
  }
  function empty(slot) {
    if (slot.canvas) doc.release(slot.canvas);
    slot.layer?.cancel();
    slot.node.replaceChildren();
    slot.canvas = slot.layer = null;
    mounted.delete(slot);
  }
  function anchor(slot, x, y) {
    const node = slot.node;
    const fractionX =
      (view.scrollLeft + x - node.offsetLeft) / node.offsetWidth;
    const fractionY = (view.scrollTop + y - node.offsetTop) / node.offsetHeight;
    return () => {
      view.scrollLeft = node.offsetLeft + fractionX * node.offsetWidth - x;
      view.scrollTop = node.offsetTop + fractionY * node.offsetHeight - y;
    };
  }
  function layout(
    next = mode,
    x = view.clientWidth / 2,
    y = view.clientHeight / 2,
  ) {
    const restore = anchor(current, x, y);
    version++;
    mode = next;
    for (const slot of mounted) empty(slot);
    for (const slot of slots) resize(slot);
    restore();
    schedule();
  }
  function jump(n) {
    current = slots[n - 1];
    focusPage = current;
    view.scrollTop = current.node.offsetTop - 12;
    view.scrollLeft = 0;
    schedule();
  }
  function zoom(action, x, y) {
    if (action === "width" || action === "page") {
      layout(action);
      jump(current.number);
    } else layout(clamp(scale(current) * action, 0.05, 8), x, y);
  }
  function visible() {
    const top = view.scrollTop,
      bottom = top + view.clientHeight;
    let lo = 0,
      hi = slots.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1,
        node = slots[mid].node;
      if (node.offsetTop + node.offsetHeight < top) lo = mid + 1;
      else hi = mid;
    }
    let area = -1,
      last = lo;
    for (let i = lo; i < slots.length; i++) {
      const slot = slots[i],
        node = slot.node,
        start = node.offsetTop;
      if (start > bottom) break;
      const height =
        Math.min(bottom, start + node.offsetHeight) - Math.max(top, start);
      if (height > area) {
        area = height;
        current = slot;
      }
      last = i;
    }
    if (focusPage && focusPage.number >= lo + 1 && focusPage.number <= last + 1)
      current = focusPage;
    focusPage = null;
    notify({
      page: current.number,
      percent: Math.round(scale(current) * 100),
      mode,
    });
    const window = slots.slice(lo, last + 1);
    if (lo) window.push(slots[lo - 1]);
    if (last + 1 < slots.length) window.push(slots[last + 1]);
    for (const slot of mounted) if (!window.includes(slot)) empty(slot);
    return window;
  }
  function mark(slot) {
    const layer = slot.node.querySelector(".pdf-text");
    if (!layer) return;
    highlight(layer, hit?.page === slot.number ? hit : null);
    const marker = layer.querySelector(".pdf-hit");
    if (!pendingReveal || !marker) return;
    pendingReveal = false;
    const box = marker.getBoundingClientRect(),
      outer = view.getBoundingClientRect();
    view.scrollTop += box.top - outer.top - view.clientHeight / 2;
    view.scrollLeft += box.left - outer.left - view.clientWidth / 2;
  }
  async function paint(slot, stamp) {
    const page = await doc.page(slot.number);
    if (signal.aborted || stamp !== version) return;
    const size = page.getViewport({ scale: 1 });
    if (size.width !== slot.size.width || size.height !== slot.size.height) {
      const restore = anchor(current, 0, 0);
      slot.size = size;
      resize(slot);
      restore();
    }
    const viewport = page.getViewport({ scale: scale(slot) });
    const canvas = element("canvas", "pdf-canvas");
    const layer = element("div", "pdf-text");
    layer.style.setProperty(
      "--total-scale-factor",
      viewport.scale * viewport.userUnit,
    );
    await doc.paint(page, canvas, viewport, devicePixelRatio);
    if (signal.aborted || stamp !== version) {
      doc.release(canvas);
      page.cleanup();
      return;
    }
    slot.canvas = canvas;
    mounted.add(slot);
    slot.node.replaceChildren(canvas, layer);
    try {
      const text = await doc.text(page);
      if (signal.aborted || stamp !== version) return;
      slot.layer = new TextLayer({
        textContentSource: text,
        container: layer,
        viewport,
      });
      await slot.layer.render();
      if (signal.aborted || stamp !== version) return;
      mark(slot);
    } catch (e) {
      if (!signal.aborted && stamp === version) {
        if (e.message === "unavailable") throw e;
        layer.replaceChildren();
      }
    } finally {
      page.cleanup();
    }
  }
  let needsPaint = false;
  function schedule() {
    if (queued || signal.aborted) return;
    queued = true;
    frame = requestAnimationFrame(() => {
      queued = false;
      const targets = visible();
      if (busy) {
        needsPaint = true;
        return;
      }
      needsPaint = false;
      const next = targets.find((s) => !s.canvas);
      if (!next) return;
      busy = true;
      paint(next, version)
        .catch(fail)
        .finally(() => {
          busy = false;
          schedule();
        });
    });
  }
  async function read(n, revision) {
    while (!signal.aborted && (busy || queued) && query === revision)
      await new Promise((r) => requestAnimationFrame(r));
    signal.throwIfAborted();
    if (revision !== query) return [];
    busy = true;
    try {
      const page = await doc.page(n);
      try {
        return (await doc.text(page)).items;
      } finally {
        page.cleanup();
      }
    } finally {
      busy = false;
      if (needsPaint) schedule();
    }
  }
  async function find(value) {
    const revision = ++query;
    hit = null;
    pendingReveal = false;
    for (const slot of mounted) mark(slot);
    if (!value) return;
    const result = await search(
      doc.count,
      value,
      (n) => read(n, revision),
      () => !signal.aborted && query === revision,
    );
    if (result && query === revision && !signal.aborted) notify({ result });
  }
  function reveal(match) {
    hit = match;
    pendingReveal = true;
    jump(hit.page);
    for (const slot of mounted) mark(slot);
  }
  let pinch;
  const distance = ([a, b]) =>
    Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  view.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length === 2) pinch = distance(e.touches);
    },
    { signal },
  );
  view.addEventListener(
    "touchmove",
    (e) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const [a, b] = e.touches,
        box = view.getBoundingClientRect();
      const next = distance(e.touches);
      zoom(
        next / pinch,
        (a.clientX + b.clientX) / 2 - box.left,
        (a.clientY + b.clientY) / 2 - box.top,
      );
      pinch = next;
    },
    { passive: false, signal },
  );
  view.addEventListener(
    "touchend",
    () => {
      pinch = null;
    },
    { signal },
  );
  view.addEventListener("scroll", schedule, { signal });
  for (const slot of slots) resize(slot);
  const observer = new ResizeObserver(() => layout());
  observer.observe(view);
  signal.addEventListener(
    "abort",
    () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      for (const slot of mounted) empty(slot);
      view.replaceChildren();
      TextLayer.cleanup();
    },
    { once: true },
  );
  schedule();
  return { jump, zoom, find, reveal };
}
