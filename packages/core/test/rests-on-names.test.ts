/**
 * The line a check asks an agent to run is made from words that came from outside: no name in it can
 * be more than a name, whatever shell reads it, and only the person whose fact it is gets one.
 */
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { checkOf, restsOnOf } from "../src/facts/rests-on.ts";
import {
  WHO,
  NOW,
  FILE,
  REPOSITORY,
  folder,
  project,
  OLD,
  logs,
  repository,
  began,
  checkFor,
  run,
} from "./rests-on-fixtures.ts";

/** Names a person's files really have, and names made to be more than a name. */
const ODD = [
  "Mother's flat; bin days & keys (1).toml",
  "-delete",
  "_own.py",
  ".hidden.py",
  "--exec=touch ran",
  "-exec touch ran ;",
  "!",
  "(",
  "=ls",
  "#5 {a,b} [draft].toml",
  ":(exclude)x",
  ":!x",
  "søndag 日本.toml",
  "[id].tsx",
  "%s;touch ran;.toml",
  "a && touch ran",
];

describe.concurrent("a name is only ever a name", () => {
  test.each(ODD)("%s", async (name) => {
    for (const repo of [false, true]) {
      const at = folder();
      logs(at);
      writeFileSync(join(at, name), "x");
      const session = await began(at);
      const named = repo ? REPOSITORY : `file://${hostname()}${at}`;
      const commit = repo ? { commit: repository(at) } : {};
      const check = checkFor({ files: [name], count: 1, ...commit }, named, session);
      expect(run(check, at)).toMatchObject({ same: true });
      // A pattern that takes the odd name in among others reads it as a file too.
      const whole = checkFor({ files: ["*"], count: 4, ...commit }, named, session);
      expect(run(whole, at)).toMatchObject({ same: true });
      expect(existsSync(join(at, "ran"))).toBe(false);
      expect(existsSync(join(at, name))).toBe(true);
    }
  });

  test.each([
    "$(touch ran).txt",
    "`touch ran`",
    "a\ntouch ran",
    "a\r.txt",
    "a b",
    "a‮txt.exe",
    "a\\b",
    'say "x"',
    "a|b",
    "a>b",
    "../secrets.txt",
    "a/../../b",
    "/etc/passwd",
    "~/.ssh/id",
    "src/**/x.py",
    "",
  ])("%j is refused when it is written", (name) => {
    for (const named of [REPOSITORY, "file://mini/home/ana/notes"]) {
      const call = () =>
        restsOnOf({ files: [name], count: 1, commit: "abcdef1" }, project(named), OLD);
      expect(call).toThrow(/rests_on\.files/);
    }
  });

  test.each(["/", "/*", "/home/*", "/home/*/notes", "/home"])(
    "a set that stands under %s, and would walk a disk, is refused",
    (path) => {
      const call = () => restsOnOf({ files: [`file://mini${path}`], count: 1 }, project("me"), OLD);
      expect(call).toThrow(/rests_on\.files/);
    },
  );
});

describe("who is given a check, and of what", () => {
  const given = { files: ["log-*.txt"], count: 3 };

  test("only the person whose fact it is", () => {
    const restsOn = restsOnOf({ ...given, commit: "abcdef1" }, project(REPOSITORY), OLD);
    const fact = { project: REPOSITORY, restsOn, author: "someone else", citations: FILE };
    expect(checkOf(fact, WHO, REPOSITORY, NOW)).toBeNull();
    expect(
      checkOf({ ...fact, restsOn: null, author: WHO, citations: FILE }, WHO, REPOSITORY, NOW),
    ).toBeNull();
  });

  test("a repository needs the commit and a folder the count, and another repository's reader gets no check", () => {
    const call = () => restsOnOf(given, project(REPOSITORY), OLD);
    expect(call).toThrow(/does not say enough/);
    const uncounted = () => restsOnOf({ files: ["a.py"] }, project("file://mini/home/ana"), OLD);
    expect(uncounted).toThrow(/does not say enough/);
    const restsOn = restsOnOf({ ...given, commit: "abcdef1" }, project(REPOSITORY), OLD);
    const fact = { project: REPOSITORY, restsOn, author: WHO, citations: FILE };
    expect(checkOf(fact, WHO, "example.test/choir/other", NOW)).toBeNull();
  });

  test("a claim that rests on a person's word or a web page besides says that no command settles it", () => {
    const restsOn = restsOnOf({ ...given, commit: "abcdef1" }, project(REPOSITORY), OLD);
    for (const other of [
      { kind: "person", who: "the chair" },
      { kind: "web", url: "https://example.test/fees" },
    ] as const) {
      const fact = {
        project: REPOSITORY,
        restsOn,
        author: WHO,
        citations: [...FILE, { citation: other, class: "testimony" as const }],
      };
      expect(checkOf(fact, WHO, REPOSITORY, NOW)?.says).toMatch(/^cannot be checked by a command/);
    }
  });

  test("files on another machine are said to be there, and get no command", () => {
    const check = checkFor(given, "file://mini/home/ana/notes", OLD, "file://laptop/home/ana");
    expect(check).toBe("cannot be checked from here: its files are on mini");
  });

  test("from another folder of the machine there is no command: below it, above it or a copy beside it", () => {
    const named = "file://mini/home/ana/notes";
    for (const here of ["notes/old", "notes-copy", "letters", ""]) {
      const check = checkFor(given, named, OLD, `file://mini/home/ana/${here}`.replace(/\/$/, ""));
      expect(check).toMatch(/^worked out from the files in \/home\/ana\/notes, not from the ones/);
    }
  });

  test("a folder whose own name could be read as more than a name is in no line, and is named without it", () => {
    for (const odd of ["$(touch x)", "`id`", 'a"b', "a\u202eb"]) {
      const named = `file://mini/home/ana/${odd}`;
      const check = checkFor(given, named, OLD);
      expect(check).toBe("cannot be checked by a command: the name of its folder has signs in it");
      const from = checkFor(given, named, OLD, "file://mini/home/ana/letters");
      expect(from).toMatch(/^worked out from the files in \/home\/ana\/[^`$"\u202e]+, not from/);
    }
  });

  test("a fact kept in `me` is checked in the folder its files are in, and nowhere else", async () => {
    const at = folder();
    logs(at);
    const machine = `file://${hostname()}`;
    const mine = { files: [`${machine}${at}/log-*.txt`], count: 3 };
    const session = await began(at);
    for (const here of ["me", `${machine}${at}`]) {
      const check = checkFor(mine, "me", session, here);
      expect(run(check, at)).toMatchObject({ same: true });
      expect(run(check, tmpdir())).toMatchObject({ same: false });
    }
    expect(checkFor(mine, "me", session, `${machine}${at}-copy`)).toMatch(/^worked out from/);
    const whole = { files: [`${machine}${at}`], count: 3 };
    expect(run(checkFor(whole, "me", session, "me"), at)).toMatchObject({ same: true });
    rmSync(join(at, "log-01.txt"));
    expect(run(checkFor(mine, "me", session, "me"), at)).toMatchObject({ same: false });
  });

  test("a pattern made to be slow is not", () => {
    const files = [`${"*a".repeat(200)}b`, `${"a".repeat(480)}c`];
    const began = performance.now();
    checkFor({ files, count: 2 }, "file://mini/home/ana/notes", OLD);
    expect(performance.now() - began).toBeLessThan(500);
  });

  test("the word a check prints is one set's, and another the next hour", async () => {
    const at = folder();
    logs(at);
    const ref = project(REPOSITORY);
    const commit = repository(at);
    const words = ["log-*.txt", "*.txt"].flatMap((file) => {
      const restsOn = restsOnOf({ files: [file], commit }, ref, OLD);
      const fact = { project: REPOSITORY, restsOn, author: WHO, citations: FILE };
      return [NOW, new Date(NOW.getTime() + 60 * 60_000)].map((now) => {
        const check = checkOf(fact, WHO, REPOSITORY, now);
        expect(run(check?.says ?? "", at).word).toBe(check?.words?.[0]);
        return check?.words?.[0];
      });
    });
    expect(new Set(words).size).toBe(4);
  });

  test("a name given whole, in the folder it is of, is kept from the folder", () => {
    const whole = { files: ["file://mini/home/ana/notes/a.py", "/home/ana/notes/b.py"], count: 2 };
    const kept = restsOnOf(whole, project("file://mini/home/ana/notes"), OLD);
    expect(kept?.files).toEqual(["a.py", "b.py"]);
  });

  test("the time counted from is before the session's first call, by more than clocks differ", () => {
    const began = new Date("2027-01-01T10:00:00Z");
    const kept = restsOnOf(given, project("file://mini/home/ana/notes"), began);
    expect(kept).toMatchObject({ since: "2027-01-01T09:55:00.000Z" });
  });
});
