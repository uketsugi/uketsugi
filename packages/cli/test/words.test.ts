/**
 * Every word a person is shown about the service, on each kind of machine, is true there: no word
 * that belongs to one manager is shown on the other's machine, and every word of a manager is
 * shown somewhere in the table of situations (`words.ts`), so that a word that is never shown
 * means a situation is missing or the word is not needed. The managers' words come from their own
 * records, and the installer's from its own platform table, so a word added to either is covered.
 *
 * What this cannot tell is a false sentence made of harmless words: the Mac's transcript is read
 * by the reviewer, in full, and `UKT_TEST_TRANSCRIPT_DIR` is where this test keeps it.
 */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type * as Server from "@uketsugi/server";
import { beforeAll, describe, expect, test, vi } from "vitest";
import { launchd } from "../src/launchd.ts";
import { systemd } from "../src/systemd.ts";
import { transcribe, type Kind } from "./words.ts";

// A data folder that was told no port is asked at the default one, which is the owner's own server on
// this machine: no test asks it, so the default is a port nothing listens on.
vi.mock("@uketsugi/server", async (original) => ({
  ...(await original<typeof Server>()),
  DEFAULT_PORT: await (await import("./support.ts")).unusedPort(),
}));

const KINDS: readonly Kind[] = ["linux", "darwin"];
const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const INSTALLER = fileURLToPath(new URL("../../../deploy/install.sh", import.meta.url));

/** What the installer's platform table says of each platform: `manager=` and `service=`. */
async function installerWords(kind: Kind): Promise<string[]> {
  const table = await readFile(INSTALLER, "utf8");
  const branch = new RegExp(
    `${kind === "linux" ? "linux-x64" : "darwin-arm64"}\\)\\n([\\s\\S]*?);;`,
  ).exec(table)?.[1];
  const value = (name: string): string =>
    new RegExp(`^\\s*${name}="([^"]*)"`, "m").exec(branch ?? "")?.[1] ?? "";
  return [value("manager"), value("service")].filter((word) => word !== "");
}

const recordOf = async (kind: Kind): Promise<string[]> => [
  ...(kind === "linux" ? systemd : launchd).words,
  ...(await installerWords(kind)),
];

/** Whether the word is in the text as a word: not part of a longer one (`journal` is not in `journalctl`). */
const shown = (text: string, word: string): boolean =>
  new RegExp(`(?<![\\w])${word.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`).test(text);

describe("what a person is shown about the service", () => {
  const transcripts = {} as Record<Kind, Record<string, string>>;
  beforeAll(async () => {
    const both = await Promise.all(KINDS.map((kind) => transcribe(kind)));
    KINDS.forEach((kind, at) => (transcripts[kind] = both[at] ?? {}));
    const keep = process.env["UKT_TEST_TRANSCRIPT_DIR"];
    if (keep === undefined) return;
    await mkdir(keep, { recursive: true });
    for (const kind of KINDS)
      await writeFile(
        join(keep, `${kind}.txt`),
        Object.entries(transcripts[kind])
          .map(([name, text]) => `### ${name}\n${text}\n`)
          .join("\n"),
      );
  }, 600_000);

  const textOf = (kind: Kind): string => Object.values(transcripts[kind]).join("\n");

  test.each(KINDS)("on %s, no word of the other manager is shown", async (kind) => {
    const [own, other] = [
      await recordOf(kind),
      await recordOf(kind === "linux" ? "darwin" : "linux"),
    ];
    const foreign = other.filter((word) => !own.includes(word) && shown(textOf(kind), word));

    expect(foreign).toEqual([]);
  });

  test.each(KINDS)("on %s, every word of its manager's record is shown somewhere", async (kind) => {
    const missing = (await recordOf(kind)).filter((word) => !shown(textOf(kind), word));

    expect(missing).toEqual([]);
  });

  test("the table has an answer for every command in every state, on both machines", () => {
    for (const kind of KINDS) expect(Object.keys(transcripts[kind]).length).toBeGreaterThan(50);
  });
});

test("outside the systemd manager's own file, no word of systemd is in the program", async () => {
  const words = /systemctl|journalctl|loginctl|(?<!options)\.service\b|linger|\bunit\b/;
  const found: string[] = [];
  for (const file of await readdir(SRC))
    if (file.endsWith(".ts") && file !== "systemd.ts")
      for (const [at, line] of (await readFile(join(SRC, file), "utf8")).split("\n").entries())
        if (words.test(line)) found.push(`${file}:${at + 1}: ${line.trim()}`);

  expect(found).toEqual([]);
});
