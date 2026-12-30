import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { strict as assert } from "node:assert";

const UTILS_DIRECTORY = resolve(process.cwd(), "src/utils");
const EXPORT_PATTERN = /^export\s+(function|class|const|let|var)\s+([A-Za-z0-9_$]+)/gm;

function collectUtilityFiles() {
  return readdirSync(UTILS_DIRECTORY)
    .filter((entry) => entry.endsWith(".js"))
    .sort();
}

function collectExports(source) {
  const pattern = new RegExp(EXPORT_PATTERN.source, "gm");
  const found = [];
  let match = pattern.exec(source);

  while (match !== null) {
    found.push({
      kind: match[1],
      name: match[2],
      index: match.index,
    });

    match = pattern.exec(source);
  }

  return found;
}

function extractParameters(source, startIndex) {
  const open = source.indexOf("(", startIndex);

  if (open === -1) {
    return "";
  }

  let depth = 0;

  for (let index = open; index < source.length; index += 1) {
    const character = source[index];

    if (character === "(") {
      depth += 1;
      continue;
    }

    if (character === ")") {
      depth -= 1;

      if (depth === 0) {
        return source.slice(open + 1, index);
      }
    }
  }

  return "";
}

function extractDocBlock(source, index) {
  const before = source.slice(0, index).replace(/\s+$/, "");

  if (!before.endsWith("*/")) {
    return null;
  }

  const blockStart = before.lastIndexOf("/**");

  if (blockStart === -1) {
    return null;
  }

  return before.slice(blockStart);
}

function extractDescription(docBlock) {
  const body = docBlock.replace(/^\/\*\*/, "").replace(/\*\/$/, "");
  const description = body.split("@")[0];

  return description.replace(/^\s*\*/gm, "").trim();
}

test("utility modules document every exported helper", () => {
  const files = collectUtilityFiles();

  assert.ok(files.length > 0, "expected utility modules under src/utils");

  const undocumented = [];

  for (const file of files) {
    const source = readFileSync(join(UTILS_DIRECTORY, file), "utf8");

    for (const exported of collectExports(source)) {
      const docBlock = extractDocBlock(source, exported.index);
      const label = `${file} → ${exported.kind} ${exported.name}`;

      if (docBlock === null) {
        undocumented.push(`${label} is missing a JSDoc block`);

        continue;
      }

      if (extractDescription(docBlock).length === 0) {
        undocumented.push(`${label} is missing a JSDoc description`);
      }

      if (exported.kind === "function" || exported.kind === "class") {
        if (!docBlock.includes("@returns")) {
          undocumented.push(`${label} is missing an @returns tag`);
        }
      }

      const parameters = extractParameters(source, exported.index);

      if (exported.kind === "function" && parameters.trim().length > 0) {
        if (!docBlock.includes("@param")) {
          undocumented.push(`${label} is missing an @param tag`);
        }
      }
    }
  }

  assert.deepEqual(
    undocumented,
    [],
    `src/utils exports must follow the JSDoc conventions in docs/developer-guide.md`,
  );
});
