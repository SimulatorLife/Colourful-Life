import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Resolve the manifest relative to this file so the assertion holds no matter
// which directory the test runner was launched from.
const packageJsonPath = fileURLToPath(new URL("../package.json", import.meta.url));

const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"));

test("package scripts expose dev as the canonical Parcel development command", () => {
  assert.equal(packageJson.scripts.dev, "parcel ./index.html");
  assert.equal(packageJson.scripts.start, undefined);
});
