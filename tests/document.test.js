import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { report } from "./fixtures.mjs";
let server, browser, page, origin;
const requests = [],
  errors = [];
before(async () => {
  server = createServer(async (req, res) => {
    if (req.url === "/") return res.end("<!doctype html><title>PDF</title>");
    try {
      if (!/^\/[\w./-]+$/.test(req.url) || req.url.includes(".."))
        throw Error();
      const bytes = await readFile(".build/renderer" + req.url);
      res.setHeader(
        "Content-Type",
        req.url.endsWith(".js")
          ? "text/javascript"
          : "application/octet-stream",
      );
      res.end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = "http://127.0.0.1:" + server.address().port;
  browser = await chromium.launch({
    executablePath: process.env.PDF_TEST_CHROMIUM,
  });
  page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.text().includes("outside.invalid")) errors.push(m.text());
  });
  page.on("request", (r) => requests.push(r.url()));
  await page.goto(origin);
  await page.evaluate(async () => {
    window.api = await import("/document.js");
  });
});
after(async () => {
  await browser?.close();
  server?.close();
});
async function run(bytes = report()) {
  return page.evaluate(
    async (data) => {
      const original = new Uint8Array(data),
        ctrl = new AbortController();
      const canvas = document.createElement("canvas");
      try {
        const doc = await api.openDocument(
          { sizeBytes: data.length },
          async () => original.buffer,
          ctrl.signal,
        );
        const page = await doc.page(1);
        await doc.paint(page, canvas, page.getViewport({ scale: 1 }), 1);
        canvas.click();
        const sample = [
          ...canvas.getContext("2d").getImageData(20, 540, 1, 1).data,
        ];
        return {
          image: canvas.getContext("2d").getImageData(50, 375, 1, 1).data[0],
          count: doc.count,
          sample,
          intact:
            original.length === data.length &&
            original.every((v, i) => v === data[i]),
          peak: doc.peak,
          storage: localStorage.length + sessionStorage.length,
        };
      } catch (e) {
        return e.message;
      } finally {
        ctrl.abort();
      }
    },
    [...bytes],
  );
}
// @covers AC-PLUGINS-PDF-VIEWER-001.1 AC-PLUGINS-PDF-VIEWER-001.2
test("local document", async () => {
  const result = await run();
  console.log({ result, requests });
  assert.equal(result.count, 3);
  assert.deepEqual(result.sample, [0, 0, 255, 255]);
  assert.equal(result.intact, true);
  assert.equal(result.storage, 0);
  assert.ok(result.peak > 0 && result.peak <= 256 * 1024 ** 2);
  assert.ok(requests.some((url) => url.endsWith("/worker.js")));
  assert.ok(requests.every((url) => url.startsWith(origin + "/")));
  assert.deepEqual(errors, []);
});
// @covers AC-PLUGINS-PDF-VIEWER-001.3
test("bounded failures", async () => {
  const large = await run(report({ image: 2048 }));
  console.log("Image at pixel limit", large);
  assert.equal(large.image, 80);
  const bounds = await page.evaluate(
    async (data) => {
      const ctrl = new AbortController(),
        bytes = new Uint8Array(data).buffer;
      try {
        const doc = await api.openDocument(
          { sizeBytes: bytes.byteLength },
          async () => bytes,
          ctrl.signal,
        );
        const p = await doc.page(1),
          v = p.getViewport({ scale: 1 });
        const jobs = [];
        try {
          for (let i = 0; i < 6; i++) {
            const c = document.createElement("canvas");
            await doc.paint(p, c, v, 5);
            jobs.push(c);
          }
        } catch (e) {
          return [e.message, jobs.length, doc.peak];
        }
      } finally {
        ctrl.abort();
      }
    },
    [...report()],
  );
  console.log("Canvas refusal", bounds);
  assert.equal(bounds[0], "limit");
  assert.ok(bounds[1] >= 4 && bounds[1] <= 5);
  assert.ok(bounds[2] <= 256 * 1024 ** 2);
  for (const [fixture, code] of [
    [Buffer.from("broken"), "damaged"],
    [report({ locked: true }), "password"],
    [report({ image: 5000 }), "limit"],
    [report({ width: 200000 }), "limit"],
    [report({ pages: 2001 }), "limit"],
  ]) {
    assert.equal(await run(fixture), code);
    assert.equal((await run()).count, 3);
  }
  await page.route("**/worker.js", (route) => route.abort());
  assert.equal(await run(), "unavailable");
  await page.unroute("**/worker.js");
  await page.route("**/worker.js", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: "self.onmessage=()=>{}",
    }),
  );
  const start = Date.now();
  assert.equal(await run(), "timeout");
  console.log("Timeout (ms)", Date.now() - start);
  assert.ok(Date.now() - start >= 9900);
  await page.unroute("**/worker.js");
  assert.equal((await run()).count, 3);
});
// @covers AC-PLUGINS-PDF-VIEWER-001.4
test("dispose during rendering", async () => {
  const result = await page.evaluate(
    async (data) => {
      const bytes = new Uint8Array(data).buffer;
      const results = [];
      for (const phase of ["read", "startup", "paint"]) {
        const ctrl = new AbortController();
        const { promise, resolve } = Promise.withResolvers();
        const pending = api.openDocument(
          { sizeBytes: bytes.byteLength },
          async () => (phase === "read" ? promise : bytes),
          ctrl.signal,
        );
        let job = pending;
        if (phase === "paint") {
          const doc = await pending,
            p = await doc.page(1);
          job = doc.paint(
            p,
            document.createElement("canvas"),
            p.getViewport({ scale: 1 }),
            1,
          );
        } else await Promise.resolve();
        ctrl.abort();
        ctrl.abort();
        resolve(bytes);
        try {
          await job;
          results.push("late");
        } catch (e) {
          results.push(e.name);
        }
      }
      return results;
    },
    [...report()],
  );
  console.log(result);
  assert.deepEqual(result, ["AbortError", "AbortError", "AbortError"]);
  assert.equal((await run()).count, 3);
});

// @covers AC-PLUGINS-PDF-VIEWER-001.3 AC-PLUGINS-PDF-VIEWER-002.4
test("failed extraction leaves the document usable", async () => {
  const result = await page.evaluate(
    async (data) => {
      const ctrl = new AbortController(),
        bytes = new Uint8Array(data).buffer;
      try {
        const doc = await api.openDocument(
          { sizeBytes: bytes.byteLength },
          async () => bytes,
          ctrl.signal,
        );
        const p = await doc.page(1);
        let cancelled = false;
        p.streamTextContent = () =>
          new ReadableStream({
            cancel() {
              cancelled = true;
            },
          });
        let status;
        try {
          await doc.text(p);
        } catch (e) {
          status = e.message;
        }
        return [status, cancelled, (await doc.page(2)).pageNumber];
      } finally {
        ctrl.abort();
      }
    },
    [...report()],
  );
  assert.deepEqual(result, ["timeout", true, 2]);
});
