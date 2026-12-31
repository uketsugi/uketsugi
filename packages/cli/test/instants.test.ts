import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { expect, test } from "vitest";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

test("no line `ukt` prints writes an instant as it is stored: every one goes through `minute` or `ago`", async () => {
  const bare: string[] = [];
  for (const name of (await readdir(SRC)).filter((file) => file.endsWith(".ts"))) {
    const text = await readFile(join(SRC, name), "utf8");
    for (const [, expression] of text.matchAll(/\$\{([^{}]*)\}/g)) {
      if (/(\.at|_at|\.mtime|toISOString\(\))$/.test((expression ?? "").trim()))
        bare.push(`${name}: \${${expression}}`);
    }
  }
  expect(bare).toEqual([]);
});
