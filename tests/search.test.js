import test from "node:test";
import assert from "node:assert/strict";
import { matches, search } from "../src/search.js";
// @covers AC-PLUGINS-PDF-VIEWER-002.3 AC-PLUGINS-PDF-VIEWER-002.4
test("text ranges", async () => {
  const items = [{ str: "İL" }, { str: "oad.* Load" }];
  assert.deepEqual(matches(items, "LOAD"), [
    [1, 5],
    [8, 12],
  ]);
  assert.deepEqual(matches(items, ".*"), [[5, 7]]);
  const read = async (n) => (n === 2 ? [] : items);
  const hits = await search(3, "load", read, () => true);
  assert.deepEqual(
    hits.hits.map((h) => h.page),
    [1, 1, 3, 3],
  );
  assert.equal((await search(1, "z", read, () => true)).status, "empty");
  assert.equal(
    (
      await search(
        1,
        "x",
        async () => [],
        () => true,
      )
    ).status,
    "scan",
  );
  assert.equal(
    (
      await search(
        3,
        "x",
        async () => {
          throw Error();
        },
        () => true,
      )
    ).status,
    "partial",
  );
  assert.equal(await search(3, "x", read, () => false), null);
});
