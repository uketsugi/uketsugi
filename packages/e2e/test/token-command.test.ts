/**
 * The line that puts the token in the shell is made in one place (`tokenCommand`, in the contract)
 * and every refusal, page and command that shows it calls that: the text is what the experiments
 * measured, and a second copy would be a second thing to change.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { tokenCommand } from "@uketsugi/contracts";
import { OPEN_DASHBOARD_WORDS } from "@uketsugi/server";
import { describe, expect, test } from "vitest";

const PACKAGES = fileURLToPath(new URL("../..", import.meta.url));

describe("the line that puts the token in the shell", () => {
  test("reads as it always did, with and without a data folder", () => {
    expect(tokenCommand()).toBe('export UKT_TOKEN="$(ukt token)"');
    expect(tokenCommand(" --data-dir /srv/ukt")).toBe(
      'export UKT_TOKEN="$(ukt token --data-dir /srv/ukt)"',
    );
    expect(OPEN_DASHBOARD_WORDS).toMatchObject({ token_command: tokenCommand() });
  });

  test("is typed nowhere else in the code", () => {
    const found = execFileSync(
      "grep",
      [
        "-rlF",
        "$(ukt token",
        "--include=*.ts",
        "--include=*.tsx",
        "--exclude-dir=node_modules",
        "--exclude-dir=dist",
        "--exclude-dir=test",
        "--exclude=generated.ts",
        PACKAGES,
      ],
      { encoding: "utf8" },
    )
      .split("\n")
      .filter((path) => path !== "")
      .map((path) => path.slice(PACKAGES.length));
    expect(found).toEqual(["contracts/src/api.ts"]);
  });
});
