/**
 * The lines a check gives, word for word. The first are what every harness but one is given: they
 * were measured in sessions, and nothing done for another harness may move a character of them.
 */
import { expect, test } from "vitest";
import { hostname } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { NO_LINE_HERE } from "@uketsugi/contracts";
import type { RestsOn } from "../src/domain.ts";
import { checkOf, restsOnLine, restsOnOf } from "../src/facts/rests-on.ts";
import {
  began as beganAt,
  checkFor,
  FILE,
  folder,
  grokFor,
  logs,
  NOW,
  project,
  refusal,
  REPOSITORY,
  run,
  runAlone,
  SHELLS,
  WHO,
} from "./rests-on-fixtures.ts";

const began = new Date("2027-01-01T10:20:00Z");
const NOTES = "file://mini/home/ana/notes";

test("the lines that are not Grok's stay as they were measured", () => {
  const files = ["log-*.txt", "plan.toml"];
  expect(checkFor({ files, commit: "a9ec4491" }, REPOSITORY, began)).toMatchInlineSnapshot(
    `"Run \`git diff --stat --exit-code a9ec4491 -- ':(top,glob)log-*.txt' ':/plan.toml' && ! git ls-files -o -x __pycache__ -x node_modules -- ':(top,glob)log-*.txt' ':/plan.toml' | grep . && ! git ls-files --error-unmatch -- ':(top,glob)log-*.txt' ':/plan.toml' 2>&1 | grep -e ':(top' -e ':/' && echo UNCHANGED: 120713 | tr 0123456789 wdkzphbcnj || echo 'CHANGED: the finding no longer holds. Work it out again from the files as they are now.'\` by itself, and wait for what it prints. If that is only UNCHANGED and a word, the files it rests on have not changed since this was worked out."`,
  );
  expect(checkFor({ files, count: 4 }, NOTES, began)).toMatchInlineSnapshot(
    `"Run \`find . -maxdepth 0 -samefile /home/ana/notes \\( ! -newerct '2027-01-01 10:15:00Z' -o -newermt '2027-01-01 10:15:00Z' \\) | grep -q . && find . \\( -path './log-*.txt' ! -path './*/*' -o -path ./plan.toml -o -path './plan.toml/*' \\) -type f ! -newerct '2027-01-01 10:15:00Z' | wc -l | grep -qx ' *4' && find . \\( -path './log-*.txt' ! -path './*/*' -o -path ./plan.toml -o -path './plan.toml/*' \\) ! -type d | wc -l | grep -qx ' *4' && echo UNCHANGED: 704397 | tr 0123456789 wdkzphbcnj || echo 'CHANGED: the finding no longer holds. Work it out again from the files as they are now.'; find . \\( -path './log-*.txt' ! -path './*/*' -o -path ./plan.toml -o -path './plan.toml/*' \\) \\( -type l -o -type f -newerct '2027-01-01 10:15:00Z' \\)\` by itself, and wait for what it prints. If that is only UNCHANGED and a word, the files it rests on have not changed since this was worked out."`,
  );
  const mine = { files: [`${NOTES}/log-*.txt`], count: 3 };
  expect(checkFor(mine, "me", began)).toMatchInlineSnapshot(
    `"Run \`uname -n; find . -maxdepth 0 -samefile /home/ana/notes \\( ! -newerct '2027-01-01 10:15:00Z' -o -newermt '2027-01-01 10:15:00Z' \\) | grep -q . && find /home/ana/notes -maxdepth 1 \\( -path '/home/ana/notes/log-*.txt' \\) -type f ! -newerct '2027-01-01 10:15:00Z' | wc -l | grep -qx ' *3' && find /home/ana/notes -maxdepth 1 \\( -path '/home/ana/notes/log-*.txt' \\) ! -type d | wc -l | grep -qx ' *3' && echo UNCHANGED: 190934 | tr 0123456789 wdkzphbcnj || echo 'CHANGED: the finding no longer holds. Work it out again from the files as they are now.'; find /home/ana/notes -maxdepth 1 \\( -path '/home/ana/notes/log-*.txt' \\) \\( -type l -o -type f -newerct '2027-01-01 10:15:00Z' \\)\` by itself, and wait for what it prints. If that is only mini, and UNCHANGED and a word, the files it rests on have not changed since this was worked out."`,
  );
});

/** What Grok 1.0.77 was seen to run at its terminal with nothing allowed and no question, of what it says it does. */
const UNASKED = /^(?:git diff|git ls-files|ls|grep|pwd|hostname|tr|echo) /;

/** The commands of a line, one by one, without what stands in quotes. */
const commandsOf = (check: string): string[] => {
  const line = /^Run `(.*)` by itself, /s.exec(check)?.[1] ?? "";
  const bare = line.replaceAll(String.raw`'\''`, "").replace(/'[^']*'/g, "_");
  return bare.split(/\|\||&&|[|;]/).map((command) => `${command.trim()} `);
};

test("Grok's are made of what it runs unasked, and hold nothing that makes it ask", () => {
  const log = "log-*.txt";
  const sets = [
    [log],
    [log, "*.md"],
    ["Ana's (old) [1].toml", "sub/a b.toml"],
    ["."],
    ["sub/?og.txt"],
  ];
  const checks = sets.flatMap((files) => [
    grokFor({ files, commit: "a9ec4491" }, REPOSITORY, began),
    grokFor({ files, count: 4 }, NOTES, began),
    grokFor({ files: files.map((file) => `${NOTES}/${file}`), count: 3 }, "me", began, "me"),
  ]);
  for (const check of checks) {
    const commands = commandsOf(check);
    expect(commands.length, check).toBeGreaterThan(5);
    for (const command of commands) expect(command, check).toMatch(UNASKED);
    // At git's `-o` it asks, and at `--others`, which is the same, it does not.
    expect(check).not.toMatch(/git [^|&]* -o /);
  }
});

test.each([
  ["a pattern", ["log-*.txt"], 3],
  ["files and a folder", ["plan (1).toml", "more"], 3],
])(
  "the count Grok is asked for is got unasked, and is what its line compares: %s",
  async (_, files, count) => {
    const at = folder();
    logs(at);
    mkdirSync(join(at, "more", "deep"), { recursive: true });
    for (const name of ["plan (1).toml", "more/.hidden", "more/deep/a.py"]) {
      writeFileSync(join(at, name), "x");
    }
    const ref = project(`file://${hostname()}${at}`);
    const session = await beganAt(at);
    const next = refusal(() => restsOnOf({ files }, ref, session, [], true));
    const command = /`count`: what `(.*?)` prints\. Name/s.exec(next)?.[1] ?? "";
    for (const part of commandsOf(`Run \`${command}\` by itself, `)) expect(part).toMatch(UNASKED);
    for (const shell of SHELLS) {
      const ran = spawnSync(shell, ["-c", command], { cwd: at, encoding: "utf8" });
      expect([ran.stdout.trim(), ran.stderr], shell).toEqual([String(count), ""]);
    }
    expect(runAlone(grokFor({ files, count }, ref.key, session), at)).toMatchObject({ same: true });
  },
);

test.each([
  ["left out", { files: ["a/*.txt", "b/*.txt"] }],
  ["of narrower names", { files: ["a/one.txt", "b/two.txt"], count: 2 }],
])("a set whose count was %s has no line for anybody", (_, given) => {
  const ref = project(NOTES);
  const restsOn = restsOnOf(given, ref, began, [], true);
  expect(restsOn).not.toHaveProperty("count");
  const fact = { project: ref.key, restsOn, author: WHO, citations: FILE };
  for (const only of [false, true]) {
    expect(checkOf(fact, WHO, ref.key, NOW, only)).toEqual({ says: NO_LINE_HERE });
  }
  expect(restsOnLine(restsOn as RestsOn)).toMatch(/^a\/\*\.txt, b\/\*\.txt as they were at /);
});

test("where no such line can be made Grok is told that the finding was not checked", () => {
  for (const files of [["log-*.txt", "plan.toml"], ["a/*.txt", "b/*.txt"], ["*/notes.toml"]]) {
    expect(grokFor({ files, count: 4 }, NOTES, began)).toBe(NO_LINE_HERE);
  }
});

test("Grok's line on a Mac asks its `ls` for the time in its own way", () => {
  const check = grokFor({ files: ["log-*.txt"], count: 4 }, "file://mini/Users/ana/notes", began);
  expect(check).toContain("ls -Agocq -D :%s: . 2>/dev/null | grep ");
  expect(check).not.toContain("--time-style");
});

test("an `ls` that knows neither way never says unchanged", async () => {
  const at = folder();
  logs(at);
  const given = { files: ["log-*.txt"], count: 3 };
  const check = grokFor(given, `file://${hostname()}${at}`, await beganAt(at));
  expect(runAlone(check, at)).toMatchObject({ same: true });
  const bin = folder();
  for (const fake of ["exit 1", 'echo "-rw-r--r-- 1 9 Jan  1 20:25 log-01.txt"']) {
    writeFileSync(join(bin, "ls"), `#!/bin/sh\n${fake}\n`, { mode: 0o755 });
    const path = `${bin}:${process.env["PATH"]}`;
    expect(runAlone(check, at, path)).toMatchObject({ same: false });
  }
});

test("a link added counts for either line, and a name that is only like the pattern for neither", async () => {
  const at = folder();
  logs(at);
  writeFileSync(join(at, "log-02.txt.old"), "there before the session");
  const project = `file://${hostname()}${at}`;
  const check = checkFor({ files: ["log-*.txt"], count: 3 }, project, await beganAt(at));
  // `run` fails where Grok's line comes to another end than the measured one.
  for (const like of ["log-01.txt.bak", "log-04_txt", "a log-05.txt"]) {
    writeFileSync(join(at, like), "x");
    expect(run(check, at), like).toMatchObject({ same: true });
  }
  symlinkSync(join(at, "log-01.txt"), join(at, "log-09.txt"));
  expect(run(check, at)).toMatchObject({ same: false });
});

test("a name that looks like another's line in the list changes no count", async () => {
  const at = folder();
  logs(at);
  const given = { files: ["log-*.txt"], count: 3 };
  const check = grokFor(given, `file://${hostname()}${at}`, await beganAt(at));
  const late = "log-\n-rw-r--r-- 1 9 :1000000000: log-9.txt";
  writeFileSync(join(at, late), "x");
  expect(runAlone(check, at)).toMatchObject({ same: false });
});
