import fs from "node:fs";
import path from "node:path";
import { translations } from "../src/translations.js";
import { report } from "../tests/fixtures.mjs";
export async function run({
  page,
  api,
  seed,
  backend,
  expect,
  resetSeedRepositoryCheckout,
  switchMobileTaskView,
  GitHelper,
  makeGitEnv,
  createStandardProfile,
  SessionPage,
  archive,
  mobile,
}) {
  const repo = path.join(backend.tmpDir, "repos", "e2e-repo");
  const external = path.join(backend.tmpDir, "outside.pdf");
  const id = "kandev-plugin-pdf";
  try {
    await page.goto("/settings/plugins");
    await page.getByTestId("install-plugin-trigger").click();
    await page.getByTestId("install-plugin-tab-upload").click();
    await page.getByTestId("install-plugin-file-input").setInputFiles(archive);
    await page.getByTestId("install-plugin-upload-submit").click();
    await expect(page.getByTestId("install-plugin-dialog")).toBeHidden({
      timeout: 30000,
    });
    await expect(page.getByTestId("plugin-row-" + id)).toBeVisible();
    resetSeedRepositoryCheckout(seed, backend.tmpDir);
    const bytes = report({ pages: 8 });
    fs.writeFileSync(external, report({ label: "Outside" }));
    fs.symlinkSync(external, path.join(repo, "external.pdf"));
    for (const [name, data] of Object.entries({
      report: bytes,
      scan: report({ scan: true }),
      password: report({ locked: true }),
      damaged: Buffer.from("broken"),
      limit: report({ image: 5000 }),
      other: report({ label: "Fresh" }),
      partial: report({ pages: 600, label: "a".repeat(40) }),
    }))
      fs.writeFileSync(path.join(repo, name + ".pdf"), data);
    const git = new GitHelper(repo, makeGitEnv(backend.tmpDir));
    git.stageAll();
    git.commit("Seed PDF previews");
    const profile = await createStandardProfile(api, "PDF reader");
    const cardData = {
      version: 2,
      catalog_version: 1,
      title: "Report",
      spec: {
        root: "pdf",
        elements: {
          pdf: {
            type: "FilePreview",
            props: { path: "report.pdf" },
            children: [],
          },
        },
      },
    };
    const task = await api.createTaskWithAgent(
      seed.workspaceId,
      "Read PDF",
      profile.id,
      {
        description:
          "e2e:mcp:kandev-rich-output:show_rich_output_kandev(" +
          JSON.stringify(cardData) +
          ")",
        workflow_id: seed.workflowId,
        workflow_step_id: seed.startStepId,
        repository_ids: [seed.repositoryId],
      },
    );
    await page.goto("/t/" + task.id);
    const session = new SessionPage(page);
    await session.waitForLoad();
    await session.waitForChatIdle();
    const card = page.getByTestId("rich-output-file");
    await expect(card).toBeVisible();
    await expect(card.locator(".pdf-reader canvas").first()).toBeVisible();
    await exercise({
      page,
      api,
      seed,
      expect,
      mobile,
      card,
      session,
      switchMobileTaskView,
      repo,
      bytes,
    });
  } finally {
    await api.rawRequest("DELETE", "/api/plugins/" + id);
    resetSeedRepositoryCheckout(seed, backend.tmpDir);
    fs.rmSync(external, { force: true });
  }
}
async function exercise({
  page,
  api,
  seed,
  expect,
  mobile,
  card,
  session,
  switchMobileTaskView,
  repo,
  bytes,
}) {
  page.setDefaultTimeout(12000);
  const screen = mobile ? "phone" : "desktop";
  const root = page.locator(".pdf-reader:visible");
  const view = root.locator(".pdf-view");
  const field = root.getByRole("textbox", { name: "Page", exact: true });
  const button = (name) => root.getByRole("button", { name, exact: true });
  const press = async (target) => (mobile ? target.tap() : target.click());
  const snap = async (name, target = root) => {
    const file = name.includes("/") ? name : screen + "/" + name;
    const capture = path.join(
      process.env.PDF_EVIDENCE ?? ".build/pdf",
      file + ".png",
    );
    await target.screenshot({
      path: capture,
      animations: "disabled",
      scale: "css",
      timeout: 5000,
    });
  };
  const open = async (name) => {
    if (mobile && (await root.count()))
      await page.getByRole("button", { name: "Close", exact: true }).click();
    await press(await session.fileTree.waitForFileTreeNode(name + ".pdf"));
  };
  const waitReport = async (text = "Load report 1") =>
    expect(root.getByText(text, { exact: true })).toBeVisible();
  const input = root.getByRole("textbox", { name: "Find", exact: true });
  // @covers AC-PLUGINS-PDF-VIEWER-001.1 AC-PLUGINS-PDF-VIEWER-001.2
  await waitReport();
  await snap("chat", card);
  const original = page.viewportSize();
  for (const size of mobile
    ? [
        [320, 700],
        [360, 720],
        [390, 780],
        [768, 980],
      ]
    : [
        [767, 900],
        [768, 900],
      ]) {
    await page.setViewportSize({ width: size[0], height: size[1] });
    await card.scrollIntoViewIfNeeded();
    await waitReport();
    await measure(mobile || size[0] < 768);
    if (size[0] === 767) await snap("phone/fine-pointer");
    if (mobile && size[0] === 768) await snap("tablet/coarse");
  }
  await page.setViewportSize(original);
  await waitReport();
  if (!mobile) {
    await card.evaluate((el) => (el.style.maxWidth = "360px"));
    await expect(button("Zoom")).toBeVisible();
    await view.evaluate((el) => el.scrollTo(0, 0));
    await waitReport();
    await snap("narrow-card");
    await card.evaluate((el) => el.style.removeProperty("max-width"));
  }
  const toggle = card.getByTestId("rich-output-file-preview-toggle");
  await press(toggle);
  await expect(root).toHaveCount(0);
  await press(toggle);
  await waitReport();
  await press(toggle);
  if (mobile) await switchMobileTaskView(page, "Files");
  await open("report");
  await waitReport();
  await snap("file");
  const dark = await page.evaluate(() =>
    document.documentElement.classList.toggle("dark"),
  );
  await snap(dark ? "dark" : "light");
  await page.evaluate(() => document.documentElement.classList.toggle("dark"));
  if (mobile) {
    await page.setViewportSize({ width: 568, height: 320 });
    await waitReport();
    await measure(true);
    await expect(field).toBeInViewport({ ratio: 1 });
    await snap("landscape");
    await page.setViewportSize(original);
    await waitReport();
  }
  await expect(button("Previous page")).toBeDisabled();
  await expect(root.locator("a,form")).toHaveCount(0);
  expect(
    await root
      .locator("canvas")
      .first()
      .evaluate(
        (c) => c.getContext("2d").getImageData(10, c.height - 10, 1, 1).data[2],
      ),
  ).toBe(255);
  // @covers AC-PLUGINS-PDF-VIEWER-002.1 AC-PLUGINS-PDF-VIEWER-002.2
  await press(button("Next page"));
  await expect(field).toHaveValue("2");
  await press(field);
  await field.fill("999");
  await field.press("Enter");
  await expect(root.getByRole("alert")).toBeVisible();
  await expect(field).toHaveValue("2");
  await snap("invalid-page");
  await field.fill("8");
  await field.press("Enter");
  await expect(button("Next page")).toBeDisabled();
  await view.evaluate((node) => node.scrollTo(0, 0));
  await expect(field).toHaveValue("1");
  const compact = await button("Zoom").isVisible();
  if (compact) await press(button("Zoom"));
  await press(button("Fit page"));
  await press(button("Fit width"));
  await press(button("Zoom in"));
  await snap("zoom");
  if (compact) await press(button("Close controls"));
  await waitReport();
  const text = root.getByText("Load report 1", { exact: true });
  await text.evaluate((el) => window.getSelection().selectAllChildren(el));
  await page.keyboard.press("Control+c");
  expect(await page.evaluate(() => window.getSelection().toString())).toContain(
    "Load report 1",
  );
  await snap("selection");
  // @covers AC-PLUGINS-PDF-VIEWER-002.3 AC-PLUGINS-PDF-VIEWER-002.4
  await press(button("Find"));
  await expect(input).toBeFocused();
  await input.press("Control+v");
  await expect(input).toHaveValue("Load report 1");
  await input.fill("Maximum");
  await expect(root.getByRole("status")).toHaveText("Searching…");
  await snap("searching");
  await input.fill("mAximum");
  await expect(root.getByRole("status")).toHaveText("1 of 8");
  await press(button("Previous match"));
  await expect(root.getByRole("status")).toHaveText("8 of 8");
  await expect(
    root.locator('.pdf-sheet[data-page="8"] .pdf-hit').first(),
  ).toBeInViewport();
  await snap("match");
  await press(button("Next match"));
  await expect(root.getByRole("status")).toHaveText("1 of 8");
  await input.fill("absent");
  await expect(root.getByRole("status")).toHaveText("No matches");
  await expect(root.locator(".pdf-hit")).toHaveCount(0);
  await snap("no-matches");
  // Exercise translated status wrapping independently of the host locale.
  const statusLine = root.getByRole("status");
  const longest = Object.values(translations)
    .map((t) => t.scan)
    .sort((a, b) => b.length - a.length)[0];
  await statusLine.evaluate((el, label) => (el.textContent = label), longest);
  await measure(mobile);
  await snap("long-label");
  await statusLine.evaluate((el) => (el.textContent = "No matches"));
  await press(button("Close controls"));
  await expect(button("Find")).toBeFocused();
  expect(fs.readFileSync(path.join(repo, "report.pdf"))).toEqual(bytes);
  // @covers AC-PLUGINS-PDF-VIEWER-002.5
  async function measure(touch) {
    const rects = await root.locator("button,input").evaluateAll((nodes) =>
      nodes.map((el) => {
        const { width, height, left, right, top, bottom } =
          el.getBoundingClientRect();
        const bar = el.parentElement.getBoundingClientRect();
        return {
          width,
          height,
          inside:
            left >= bar.left - 0.1 &&
            right <= bar.right + 0.1 &&
            top >= bar.top - 0.1 &&
            bottom <= bar.bottom + 0.1,
        };
      }),
    );
    for (const r of rects) {
      expect(r.inside).toBe(true);
      if (touch) {
        expect(r.height).toBeGreaterThanOrEqual(44);
        expect(r.width).toBeGreaterThanOrEqual(44);
      } else expect(r.height).toBeCloseTo(28, 0);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await measure(mobile);
  if (mobile) {
    const box = await view.boundingBox();
    const before = await view
      .locator(".pdf-sheet")
      .first()
      .evaluate((el) => el.offsetWidth);
    const cdp = await page.context().newCDPSession(page);
    const pinch = (type, delta) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: delta
          ? [-delta, delta].map((x, id) => ({
              x: box.x + box.width / 2 + x,
              y: box.y + box.height / 2,
              id,
            }))
          : [],
      });
    await pinch("touchStart", 50);
    await pinch("touchMove", 70);
    await pinch("touchMove", 90);
    await pinch("touchEnd", 0);
    await expect
      .poll(() =>
        view
          .locator(".pdf-sheet")
          .first()
          .evaluate((el) => el.offsetWidth),
      )
      .toBeGreaterThan(before);
    await waitReport();
    await snap("pinch");
    await view.evaluate((el) => (el.scrollLeft = 40));
    expect(await view.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  }
  await button("Find").press("Enter");
  await expect(input).toBeFocused();
  await measure(mobile);
  if (mobile) {
    await page.setViewportSize({ width: original.width, height: 450 });
    await expect(input).toBeFocused();
    await expect(input).toBeInViewport({ ratio: 1 });
  }
  await snap("keyboard");
  if (mobile) await page.setViewportSize(original);
  await input.press("Escape");
  await expect(button("Find")).toBeFocused();
  for (const [file, status] of [
    ["scan", "No searchable text"],
    ["partial", "Search incomplete"],
  ]) {
    await open(file);
    await press(button("Find"));
    await input.fill(file === "partial" ? "a" : "load");
    await expect(root.getByRole("status")).toHaveText(status, {
      timeout: 20000,
    });
    await snap(file === "scan" ? "no-text" : "incomplete");
    await press(button("Close controls"));
    await expect(field).toBeVisible();
  }
  // @covers AC-PLUGINS-PDF-VIEWER-001.3 AC-PLUGINS-PDF-VIEWER-001.4
  for (const [name, message] of [
    ["damaged", "damaged"],
    ["password", "password"],
    ["limit", "limit"],
  ]) {
    await open(name);
    await expect(root.getByRole("alert")).toContainText(message);
    await snap(name);
  }
  const workers = "**/kandev-plugin-pdf/ui/ui/worker.js";
  for (const mode of ["worker-error", "timeout"]) {
    await page.route(workers, (route) =>
      mode === "timeout"
        ? route.fulfill({
            contentType: "text/javascript",
            body: "self.onmessage=()=>{}",
          })
        : route.abort(),
    );
    await open(mode === "timeout" ? "report" : "other");
    await expect(root.getByRole("alert")).toContainText(
      mode === "timeout" ? "too long" : "unavailable",
      { timeout: 16000 },
    );
    await snap(mode);
    await page.unroute(workers);
  }
  const hold = Promise.withResolvers(),
    started = Promise.withResolvers();
  await page.route(
    workers,
    async (route) => {
      started.resolve();
      await hold.promise;
      await route.continue();
    },
    { times: 1 },
  );
  await open("other");
  await started.promise;
  await expect(root.getByText("Opening PDF…")).toBeVisible();
  await snap("loading");
  await open("report");
  await waitReport();
  hold.resolve();
  await expect
    .poll(
      () =>
        page.workers().filter((w) => w.url().endsWith("/ui/ui/worker.js"))
          .length,
    )
    .toBe(1);
  await expect(root.locator(".pdf-hit")).toHaveCount(0);
  await expect(root.getByText("Fresh report 1")).toHaveCount(0);
  await snap("reopened");
  const plugin = "/api/plugins/kandev-plugin-pdf";
  let reads = 0;
  page.on("request", (r) => {
    if (/file-previews\/[^/]+\/read/.test(r.url())) reads++;
  });
  await open("external");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await snap("approval", dialog);
  await press(dialog.getByRole("button", { name: "Cancel", exact: true }));
  const endpoint =
    plugin + "/file-preview-policy?workspace_id=" + seed.workspaceId;
  async function policy(mode) {
    const p = await (await api.rawRequest("GET", endpoint)).json();
    expect(
      (
        await api.rawRequest("PUT", endpoint, {
          mode,
          expected_revision: p.revision,
        })
      ).ok,
    ).toBe(true);
  }
  const retry = page.getByRole("button", {
    name: "Retry preview",
    exact: true,
  });
  await policy("deny");
  await press(retry);
  await expect(page.getByText(/Preview access was denied/)).toBeVisible();
  await snap(
    "denied",
    page.getByTestId("plugin-file-preview").filter({ visible: true }),
  );
  expect(reads).toBe(0);
  await policy("ask");
  await press(retry);
  await press(
    dialog.getByRole("button", { name: "Preview once", exact: true }),
  );
  await waitReport("Outside report 1");
  expect(reads).toBe(1);
  console.log(
    "External preview reads after cancel and denial 0, after approval",
    reads,
  );
  const url = page.url();
  const navigate = (target) =>
    page.evaluate((to) => {
      history.pushState({}, "", to);
      dispatchEvent(new PopStateEvent("popstate"));
    }, target);
  await policy("deny");
  await expect(root).toHaveCount(0, { timeout: 10000 });
  for (let i = 0; i < 2; i++) {
    await navigate("/settings/plugins");
    const row = page.getByTestId("plugin-row-kandev-plugin-pdf");
    await press(row.getByRole("button", { name: "Disable", exact: true }));
    await expect(row.getByText("Disabled", { exact: true })).toBeVisible();
    await expect
      .poll(
        () =>
          page.workers().filter((w) => w.url().endsWith("/ui/ui/worker.js"))
            .length,
      )
      .toBe(0);
    await press(row.getByRole("button", { name: "Enable", exact: true }));
    await expect(row.getByText("Active", { exact: true })).toBeVisible();
    await navigate(url);
    if (mobile) await session.waitForLoad();

    if (mobile) await switchMobileTaskView(page, "Files");
    const close = page.getByRole("button", { name: "Close", exact: true });
    if (mobile && (await close.isVisible())) await close.click();
    await open(i ? "report" : "other");
    await waitReport(i ? "Load report 1" : "Fresh report 1");
    await expect(root).toHaveCount(1);
  }
}
