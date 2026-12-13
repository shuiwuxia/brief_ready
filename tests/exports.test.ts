import { test } from "node:test";
import assert from "node:assert/strict";
import { csvCell, fileNameFor } from "../lib/exports";

test("csvCell quotes, doubles quotes and defuses formulas", () => {
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell("a\nb"), '"a b"');
  assert.equal(csvCell("=HYPERLINK(1)"), `"'=HYPERLINK(1)"`);
  assert.equal(csvCell("+1 call"), `"'+1 call"`);
});
test("fileNameFor is safe", () => {
  assert.equal(fileNameFor('a/b:c*"d"', "csv"), "a b c d.csv");
  assert.equal(fileNameFor("///", "md"), "brief.md");
});
