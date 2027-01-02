/** Files and repositories for the tests of a fact's check, and the check run by the shells an agent runs it in. */
import { execFileSync, spawnSync } from "node:child_process";
import { lstatSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { afterAll } from "vitest";
import type { Fact } from "../src/domain.ts";
import { ToolFailure } from "../src/failure.ts";
import { checkOf, restsOnOf } from "../src/facts/rests-on.ts";
import { parseProject } from "../src/project.ts";

export const WHO = "author";
export const NOW = new Date("2027-01-01T10:30:00Z");
/** What a claim of files alone cites. */
export const FILE: Fact["citations"] = [
  { citation: { kind: "file", repo: "", path: "a.md" }, class: "checkable" },
];
export const REPOSITORY = "example.test/choir/notes";
const made: string[] = [];
afterAll(() => {
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});

export function folder(): string {
  const at = realpathSync(mkdtempSync(join(tmpdir(), "rests-on-")));
  made.push(at);
  return at;
}

export function project(named: string) {
  const ref = parseProject(named);
  if (ref === null) throw new Error(`${named} names no project`);
  return ref;
}

export const LOGS = ["log-01.txt", "log-02.txt", "log-03.txt"];
export const OLD = new Date("2020-01-01T00:00:00Z");

export function logs(at: string): void {
  for (const name of LOGS) writeFileSync(join(at, name), `Cost of ${name}: 58 euros\n`);
}

export function git(at: string, ...args: string[]): string {
  const as = ["-c", "user.name=t", "-c", "user.email=t@example.test"];
  return execFileSync("git", [...as, ...args], { cwd: at, encoding: "utf8" }).trim();
}

export function repository(at: string): string {
  git(at, "init", "-q");
  git(at, "add", "-A");
  git(at, "commit", "-q", "-m", "one");
  return git(at, "rev-parse", "HEAD");
}

/** The shells here that agents run lines in: what macOS and Linux call `sh`, bash, and zsh. */
export const SHELLS = ["sh", "bash", "zsh"].filter(
  (shell) => spawnSync(shell, ["-c", "true"]).status === 0,
);

export interface Given {
  files: string[];
  count?: number;
  commit?: string;
}

/** The moment after which a change counts, a little after the files were written. */
export async function began(at: string): Promise<Date> {
  const last = Math.max(
    ...readdirSync(at, { recursive: true, encoding: "utf8" }).map(
      (name) => lstatSync(join(at, name)).ctimeMs,
    ),
  );
  const second = Math.floor(last / 1000) * 1000 + 1000;
  await setTimeout(Math.max(0, second + 20 - Date.now()));
  // The margin for clocks that differ is taken off again: these tests have one clock.
  return new Date(second + 5 * 60_000);
}

/** By what a check says, what the same check says to Grok, whose line must come to the same. */
const inGrok = new Map<string, string>();

export function checkFor(given: Given, named: string, session: Date, here = named): string {
  const ref = project(named);
  const restsOn = restsOnOf(given, ref, session);
  const fact = { project: ref.key, restsOn, author: WHO, citations: FILE };
  const [check, listed] = [false, true].map((only) =>
    checkOf(fact, WHO, project(here).key, NOW, only),
  );
  if (check == null || listed == null) throw new Error("no check");
  inGrok.set(check.says, listed.says);
  return check.says;
}

/** What Grok is told of the same check. */
export const grokFor = (...given: Parameters<typeof checkFor>): string =>
  inGrok.get(checkFor(...given)) ?? "";

/** What a check's line comes to, which Grok's line must come to as well, where it has one. */
export function run(check: string, at: string) {
  const ran = runAlone(check, at);
  const listed = inGrok.get(check);
  if (listed?.startsWith("Run ") === true) {
    const { same, printed } = runAlone(listed, at);
    if (same !== ran.same) throw new Error(`Grok's line says otherwise: ${printed}`);
  }
  return ran;
}

/** What the command of a check prints in each shell, and whether each says that nothing changed, with one word that the command itself does not show. None may say both, or neither. */
export function runAlone(check: string, at: string, path = process.env["PATH"]) {
  const [, command = "", machine] =
    /^Run `(.*)` by itself, .*? If that is only (?:(\S+), and )?UNCHANGED and a word, the files it rests on /s.exec(
      check,
    ) ?? [];
  const printed = SHELLS.map((shell) => {
    const ran = spawnSync(shell, ["-c", command], {
      cwd: at,
      encoding: "utf8",
      env: { ...process.env, PATH: path },
    });
    return `${ran.stdout}${ran.stderr}`.split(/\s+/).filter(Boolean).join(" ");
  });
  const unchanged = printed.map((text) => {
    const [, named, word] = /^(?:(\S+) )?UNCHANGED: ([a-z]{6})$/.exec(text) ?? [];
    const clear = word !== undefined && named === machine && !command.includes(word);
    // The word alone, or the other verdict: the word beside a changed file's name was misread.
    if (!clear && /UNCHANGED|^(?!.*CHANGED: the finding no longer holds\.)/.test(text)) {
      throw new Error(`no clear verdict in: ${text}`);
    }
    return clear ? word : undefined;
  });
  const same = unchanged.every((word) => word !== undefined && word === unchanged[0]);
  return { same, word: unchanged[0], printed: printed.join("\n") };
}

/** All that an agent reads of a refusal, what to send next included. */
export function refusal(call: () => unknown): string {
  try {
    call();
  } catch (error) {
    if (error instanceof ToolFailure) return error.toText();
  }
  throw new Error("nothing was refused");
}
