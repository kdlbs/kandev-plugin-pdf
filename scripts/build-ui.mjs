import { build } from "esbuild";
import { cp, mkdir, rm } from "node:fs/promises";
const renderer = process.argv.includes("--renderer");
const dir = renderer ? ".build/renderer" : ".build/ui";
await rm(dir, { recursive: true, force: true });
await mkdir(dir, { recursive: true });
const dist = "node_modules/pdfjs-dist";
for (const name of ["cmaps", "iccs", "standard_fonts", "wasm", "LICENSE"]) {
  await cp(dist + "/" + name, dir + "/" + name, {
    recursive: true,
    filter: (path) => !path.includes("quickjs"),
  });
}
await cp(dist + "/build/pdf.worker.min.mjs", dir + "/worker.js");
await build({
  entryPoints: [renderer ? "src/document.js" : "src/index.js"],
  outfile: dir + (renderer ? "/document.js" : "/bundle.js"),
  format: "esm",
  bundle: true,
  minify: true,
  keepNames: true,
  target: "es2023",
});
if (!renderer) await cp("ui/viewer.css", dir + "/viewer.css");
