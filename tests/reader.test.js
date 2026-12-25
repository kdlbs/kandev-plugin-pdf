import test from "node:test";
import assert from "node:assert/strict";
import { pageNumber, scaleFor } from "../src/reader.js";
import { translations } from "../src/translations.js";
// @covers AC-PLUGINS-PDF-VIEWER-002.1 AC-PLUGINS-PDF-VIEWER-002.2
test("page and zoom anchor", () => {
  for (const bad of ["", "0", "2.5", "3x", "5", "-1"])
    assert.equal(pageNumber(bad, 4), null);
  assert.equal(pageNumber("4", 4), 4);
  const size = { width: 400, height: 800 };
  assert.equal(scaleFor("width", size, 800, 400), 2);
  assert.equal(scaleFor("page", size, 800, 400), 0.5);
  assert.equal(scaleFor("page", { width: 800, height: 400 }, 800, 400), 1);
});
// @covers AC-PLUGINS-PDF-VIEWER-002.5
test("translated controls", () => {
  for (const locale of [
    "en",
    "pt-pt",
    "zh-cn",
    "zh-hk",
    "zh-tw",
    "ja",
    "ko",
    "fr",
  ]) {
    assert.deepEqual(
      Object.keys(translations[locale]),
      Object.keys(translations.en),
    );
    assert.ok(translations[locale].find);
  }
});
