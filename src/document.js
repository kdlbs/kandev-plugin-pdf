import { AnnotationMode, getDocument, PDFWorker } from "pdfjs-dist";
export { TextLayer } from "pdfjs-dist";

const MiB = 1024 ** 2;
const maxPixels = 4 * MiB;
const deadline = 10000;

function failure(error) {
  if (error.name === "AbortError") return error;
  if (error.name === "PasswordException") return Error("password");
  if (/Image exceeded maximum|^limit$/.test(error.message))
    return Error("limit");
  if (["timeout", "unavailable", "password"].includes(error.message))
    return error;
  return Error("damaged");
}

// The fixed allowance covers parser scratch (48 MiB), image work (32 MiB)
// and page geometry, text and match indexes (16 MiB).
function budget(bytes) {
  let used = bytes * 2 + 96 * MiB,
    peak = used;
  const canvases = new Map();
  function release(canvas) {
    const old = canvases.get(canvas);
    if (!old) return;
    used -= old;
    canvases.delete(canvas);
    canvas.width = canvas.height = 0;
  }
  return {
    get peak() {
      return peak;
    },
    reserve(canvas, viewport, dpr) {
      release(canvas);
      const { width, height } = viewport;
      if (
        ![width, height, dpr].every((v) => Number.isFinite(v) && v > 0) ||
        Math.max(width, height) > 16384
      )
        throw Error("limit");
      const density = Math.min(
        dpr,
        Math.sqrt(maxPixels / (width * height)),
        8192 / Math.max(width, height),
      );
      const w = Math.max(1, Math.floor(width * density)),
        h = Math.max(1, Math.floor(height * density));
      const cost = w * h * 8;
      if (used + cost > 256 * MiB) throw Error("limit");
      used += cost;
      peak = Math.max(peak, used);
      canvases.set(canvas, cost);
      canvas.width = w;
      canvas.height = h;
      return [w / width, 0, 0, h / height, 0, 0];
    },
    release,
    clear() {
      for (const canvas of canvases.keys()) release(canvas);
    },
  };
}

export async function openDocument(
  file,
  readBytes,
  signal,
  base = new URL("./", import.meta.url),
) {
  signal.throwIfAborted();
  if (file.sizeBytes > 64 * MiB) throw Error("limit");
  const source = await readBytes(signal);
  signal.throwIfAborted();
  if (!source.byteLength || source.byteLength !== file.sizeBytes)
    throw Error("damaged");
  const memory = budget(source.byteLength);
  const asset = (name) => new URL(name, base).href;
  let port, worker, task, render, stopped, renderError;
  const lifetime = new AbortController();
  function close(reason) {
    if (stopped) return;
    stopped = reason;
    signal.removeEventListener("abort", abort);
    lifetime.abort(reason);
    render?.cancel();
    memory.clear();
    // Terminate even if PDF.js is waiting for a worker response.
    void task?.destroy().catch(() => {});
    worker?.destroy();
    port?.terminate();
  }
  const abort = () => close(new DOMException("Closed", "AbortError"));
  signal.addEventListener("abort", abort, { once: true });
  async function run(start, cancelStream) {
    if (stopped) throw stopped;
    const { promise, reject } = Promise.withResolvers();
    const cancel = () => reject(stopped);
    lifetime.signal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(() => {
      if (!cancelStream) return close(Error("timeout"));
      reject(Error("timeout"));
      cancelStream();
    }, deadline);
    try {
      const result = await Promise.race([start(), promise]);
      if (stopped) throw stopped;
      return result;
    } catch (e) {
      throw stopped ?? failure(e);
    } finally {
      clearTimeout(timer);
      lifetime.signal.removeEventListener("abort", cancel);
    }
  }
  try {
    port = new Worker(asset("worker.js"), { type: "module" });
    // PDF.js can finish a partial canvas when an operator stream fails after startup.
    port.addEventListener("message", ({ data }) => {
      if (render && data?.stream && data.reason)
        renderError = failure(data.reason);
      if (
        render &&
        data?.action === "obj" &&
        data.data?.[2] === "Image" &&
        !data.data[3]
      )
        renderError = Error("damaged");
    });
    port.onerror = (event) => {
      event.preventDefault();
      close(Error("unavailable"));
    };
    worker = new PDFWorker({ port, verbosity: 0 });
  } catch {
    close(Error("unavailable"));
    throw stopped;
  }
  try {
    task = getDocument({
      data: new Uint8Array(source.slice(0)),
      worker,
      verbosity: 0,
      stopAtErrors: true,
      maxImageSize: maxPixels,
      canvasMaxAreaInBytes: maxPixels * 4,
      enableXfa: false,
      disableWorkerRendering: true,
      useWorkerFetch: true,
      cMapUrl: asset("cmaps/"),
      standardFontDataUrl: asset("standard_fonts/"),
      wasmUrl: asset("wasm/"),
      iccUrl: asset("iccs/"),
    });
    const pdf = await run(() => task.promise);
    if (pdf.numPages > 2000) throw Error("limit");
    return {
      count: pdf.numPages,
      get peak() {
        return memory.peak;
      },
      page: (n) => run(() => pdf.getPage(n)),
      async text(page) {
        const reader = page.streamTextContent().getReader();
        const cancel = () => {
          void reader.cancel().catch(() => {});
        };
        return run(async () => {
          const items = [],
            styles = Object.create(null);
          let chars = 0;
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) return { items, styles };
              for (const item of value.items) {
                chars += item.str?.length ?? 0;
                if (items.length >= 12000 || chars > 250000)
                  throw Error("limit");
                items.push(item);
              }
              Object.assign(styles, value.styles);
            }
          } finally {
            cancel();
          }
        }, cancel);
      },
      release: memory.release,
      async paint(page, canvas, viewport, dpr) {
        try {
          await run(() => {
            renderError = null;
            const transform = memory.reserve(canvas, viewport, dpr);
            render = page.render({
              canvas,
              viewport,
              transform,
              annotationMode: AnnotationMode.DISABLE,
            });
            return render.promise;
          });
          if (renderError) throw renderError;
        } catch (e) {
          memory.release(canvas);
          throw e;
        } finally {
          render = null;
        }
      },
    };
  } catch (e) {
    close(failure(e));
    throw stopped;
  }
}
