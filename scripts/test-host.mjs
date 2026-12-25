import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const host = process.env.KANDEV_HOST_SOURCE;
if (!host) throw Error("Set KANDEV_HOST_SOURCE to a compatible host checkout");
const archive = path.join(
  root,
  execFileSync("make", ["--no-print-directory", "-s", "package-file"], {
    cwd: root,
    encoding: "utf8",
  }).trim(),
);
fs.accessSync(archive);
const tests = path.join(host, "apps/web/e2e/tests");
const dir = fs.mkdtempSync(path.join(tests, "pdf-package-"));
try {
  for (const project of ["chromium", "mobile-chrome"]) {
    if (process.env.PDF_PROJECT && project !== process.env.PDF_PROJECT)
      continue;
    const mobile = project === "mobile-chrome";
    const file = path.join(dir, mobile ? "mobile-pdf.spec.ts" : "pdf.spec.ts");
    fs.writeFileSync(
      file,
      `import {test,resetSeedRepositoryCheckout} from "../../fixtures/test-base"
 import {expect} from "@playwright/test"
 import {switchMobileTaskView} from "../../helpers/mobile-task-views"
 import {GitHelper,makeGitEnv,createStandardProfile} from "../../helpers/git-helper"
 import {SessionPage} from "../../pages/session-page"
 import {run} from ${JSON.stringify(path.join(root, "e2e/pdf-viewer.mjs"))}
 test("read and recover with the installed PDF viewer",async({testPage,apiClient,seedData,backend})=>{
 test.setTimeout(150000)
 await run({page:testPage,api:apiClient,seed:seedData,backend,expect,resetSeedRepositoryCheckout,switchMobileTaskView,GitHelper,makeGitEnv,createStandardProfile,SessionPage,archive:${JSON.stringify(archive)},mobile:${mobile}})
 })`,
    );
    execFileSync(
      "scripts/run-quiet",
      [
        "e2e",
        "--summary",
        "--",
        "pnpm",
        "--dir",
        "apps/web",
        "e2e:run",
        "--host",
        process.env.PDF_PREBUILT_HOST === "1" ? "--no-build" : "--reuse-build",
        "--shards",
        "1",
        "--project",
        project,
        path.relative(path.dirname(tests), file),
        "--",
        "--retries=0",
        "--trace=on",
      ],
      { cwd: host, stdio: "inherit" },
    );
    const results = path.join(host, "apps/web/e2e/test-results");
    const trace = fs
      .readdirSync(results, { recursive: true })
      .find((f) => f.includes(path.basename(dir)) && f.endsWith("trace.zip"));
    if (trace && process.env.PDF_EVIDENCE)
      fs.copyFileSync(
        path.join(results, trace),
        path.join(process.env.PDF_EVIDENCE, project + "-trace.zip"),
      );
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
