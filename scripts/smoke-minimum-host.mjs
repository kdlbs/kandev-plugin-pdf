import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { request, eventually } from "./smoke-http.mjs";

const base = process.env.KANDEV_SMOKE_URL;
assert.ok(
  base && new URL(base).hostname === "127.0.0.1",
  "Use a disposable local host",
);
const minimum = (await readFile("manifest.yaml", "utf8")).match(
  /^min_kandev_version: "(.+)"$/m,
)[1];
const health = await (await request(base, "/health")).json();
assert.equal(health.version, "v" + minimum);
const plugin = "/api/plugins/kandev-plugin-pdf";
const form = new FormData();
form.set(
  "package",
  new Blob([await readFile(process.env.KANDEV_SMOKE_PACKAGE)]),
  "pdf.tar.gz",
);
const { plugin: installed, warning } = await (
  await request(base, "/api/plugins/install", { method: "POST", body: form })
).json();
assert.equal(warning, undefined);
assert.equal(installed.status, "active");
assert.equal(installed.api_version, 2);
assert.equal(installed.min_kandev_version, minimum);
for (const name of ["bundle.js", "worker.js", "viewer.css"]) {
  const url =
    name === "bundle.js" ? plugin + "/bundle" : plugin + "/ui/ui/" + name;
  assert.equal(
    await (await request(base, url)).text(),
    await readFile(".build/ui/" + name, "utf8"),
  );
}
for (const [action, status] of [
  ["disable", "disabled"],
  ["enable", "active"],
]) {
  await request(base, plugin + "/" + action, { method: "POST" });
  await eventually(
    async (signal) =>
      (await (await request(base, plugin, { signal })).json()).status ===
      status,
    action + " failed",
  );
}
console.log("PASS PDF package lifecycle", minimum);
