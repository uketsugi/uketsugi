/**
 * The check a fact carries, run as an agent runs it: by a real shell, over real files and real
 * repositories. Every way a set of files can change must show.
 */
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { ToolFailure } from "../src/failure.ts";
import {
  REPOSITORY,
  folder,
  LOGS,
  OLD,
  logs,
  git,
  repository,
  began,
  checkFor,
  run,
  runAlone,
} from "./rests-on-fixtures.ts";

/** All that an agent reads of a refusal, what to send next included. */
function refusal(call: () => unknown): string {
  try {
    call();
  } catch (error) {
    if (error instanceof ToolFailure) return error.toText();
  }
  throw new Error("nothing was refused");
}

const CHANGES: Record<string, (at: string) => void> = {
  "a file changed": (at) => {
    writeFileSync(join(at, "log-02.txt"), "Cost of log-02.txt: 88 euros\n");
  },
  "a file changed and its date put back": (at) => {
    const { atime, mtime } = lstatSync(join(at, "log-02.txt"));
    writeFileSync(join(at, "log-02.txt"), "Cost of log-02.txt: 88 euros\n");
    utimesSync(join(at, "log-02.txt"), atime, mtime);
  },
  "an older file put in a file's place": (at) => {
    writeFileSync(join(at, "draft"), "Cost of log-02.txt: 88 euros\n");
    utimesSync(join(at, "draft"), OLD, OLD);
    renameSync(join(at, "draft"), join(at, "log-02.txt"));
  },
  "a file with an old date added to the set": (at) => {
    writeFileSync(join(at, "log-04.txt"), "Cost of log-04.txt: 9 euros\n");
    utimesSync(join(at, "log-04.txt"), OLD, OLD);
  },
  "a file gone": (at) => {
    rmSync(join(at, "log-03.txt"));
  },
  "one gone and another come": (at) => {
    renameSync(join(at, "log-03.txt"), join(at, "gone.md"));
    writeFileSync(join(at, "log-09.txt"), "x");
  },
  "a file become a link": (at) => {
    renameSync(join(at, "log-03.txt"), join(at, "elsewhere.md"));
    symlinkSync("elsewhere.md", join(at, "log-03.txt"));
  },
};

describe.concurrent.each(["in a folder", "in a repository"])("%s", (where) => {
  const repo = where === "in a repository";

  async function set(files: string[]) {
    const at = folder();
    logs(at);
    const session = await began(at);
    const named = repo ? REPOSITORY : `file://${hostname()}${at}`;
    const given = { files, count: 3, ...(repo ? { commit: repository(at) } : {}) };
    return { at, check: checkFor(given, named, session) };
  }

  test("files nobody touched, read or listed or not, read as unchanged, and so does a file beside them", async () => {
    for (const files of [
      ["log-*.txt"],
      ["l?g-*.txt"],
      ["log-*", "*.txt"],
      ...(repo ? [LOGS, ["log-0?.txt"], ["log-*.txt", "log-02.txt"]] : []),
    ]) {
      const { at, check } = await set(files);
      execFileSync("sh", ["-c", "cat log-*; ls -la"], { cwd: at });
      writeFileSync(join(at, "beside.md"), "x");
      expect(run(check, at)).toMatchObject({ same: true });
    }
  });

  test.each(Object.entries(CHANGES))("%s shows", async (_what, change) => {
    const { at, check } = await set(["log-*.txt"]);
    change(at);
    expect(run(check, at)).toMatchObject({ same: false });
  });

  test("a folder named whole shows a file added deep in it", async () => {
    const at = folder();
    logs(at);
    mkdirSync(join(at, "set/deep"), { recursive: true });
    for (const name of LOGS) renameSync(join(at, name), join(at, "set", name));
    for (const name of LOGS) writeFileSync(join(at, name), "x");
    const session = await began(at);
    const named = repo ? REPOSITORY : `file://${hostname()}${at}`;
    const given = { files: ["set/"], count: 3, ...(repo ? { commit: repository(at) } : {}) };
    const check = checkFor(given, named, session);
    expect(run(check, at)).toMatchObject({ same: true });
    writeFileSync(join(at, "set/deep/more.txt"), "x");
    expect(run(check, at)).toMatchObject({ same: false });
  });

  // Git keeps where a link leads, and its line says when that changes.
  test.skipIf(repo)("a link in a set is named: what it leads to is not looked at", async () => {
    const at = folder();
    logs(at);
    symlinkSync("elsewhere.md", join(at, "log-04.txt"));
    const check = checkFor(
      { files: ["log-*.txt"], count: 4 },
      `file://${hostname()}${at}`,
      await began(at),
    );
    expect(run(check, at).printed).toContain("./log-04.txt");
  });

  test("names, folders and patterns of several depths are one set with one count", async () => {
    const at = folder();
    logs(at);
    const put = (name: string) => {
      mkdirSync(join(at, name, ".."), { recursive: true });
      writeFileSync(join(at, name), "x");
    };
    for (const name of ["a/b/deep.txt", "a/one.md", "plan [1].toml", "n/x.csv", "n/y.csv"])
      put(name);
    const commit = repo ? repository(at) : undefined;
    const files = ["log-*.txt", "a/", "plan [1].toml", "n/*.csv"];
    const named = repo ? REPOSITORY : `file://${hostname()}${at}`;
    const check = checkFor({ files, count: 8, ...(commit && { commit }) }, named, await began(at));
    expect(run(check, at)).toMatchObject({ same: true });
    for (const beside of ["log-x/beside.txt", "n/m/z.csv", "other.md"]) put(beside);
    // The folder `log-x` is no file of the pattern's in a folder, nor is what it holds in git.
    expect(run(check, at)).toMatchObject({ same: true });
    for (const added of ["a/b/c/new.txt", "n/z.csv"]) {
      put(added);
      utimesSync(join(at, added), OLD, OLD);
      expect(run(check, at), added).toMatchObject({ same: false });
      rmSync(join(at, added));
    }
  });

  test.skipIf(repo)("a `find` that does not know the option never says unchanged", async () => {
    const at = folder();
    logs(at);
    const check = checkFor(
      { files: ["log-*.txt"], count: 3 },
      `file://${hostname()}${at}`,
      await began(at),
    );
    // As BusyBox's answers it: an error, and no name.
    const fake =
      '#!/bin/sh\ncase "$*" in *-newerct*) echo "find: unrecognized: -newerct" >&2; exit 1;; esac\nexec /usr/bin/find "$@"\n';
    const bin = folder();
    writeFileSync(join(bin, "find"), fake, { mode: 0o755 });
    expect(run(check, at)).toMatchObject({ same: true });
    expect(runAlone(check, at, `${bin}:${process.env["PATH"]}`)).toMatchObject({ same: false });
  });

  test("a name with a date, or of one note, is as wide as its kind", async () => {
    const at = folder();
    const put = (name: string) => {
      mkdirSync(join(at, name, ".."), { recursive: true });
      writeFileSync(join(at, name), "x");
    };
    for (const name of ["m/2025-12.md", "m/2026-01.md", "y/2026/a.csv", "src/a.py"]) put(name);
    for (const name of LOGS) put(name);
    const commit = repo ? repository(at) : undefined;
    const named = repo ? REPOSITORY : `file://${hostname()}${at}`;
    const session = await began(at);
    for (const [files, wide, count, added, beside] of [
      [["m/2025-*.md", "m/2026-*.md"], ["m/*.md"], 2, "m/2027-01.md", "m/b.py"],
      [["m/2026-01.md"], ["m/*.md"], 2, "m/cancelled.md", "m/b.py"],
      [["y/2026/*.csv"], ["y/*/*.csv"], 1, "y/2027/a.csv", "y/2026/b.py"],
      [["src/a.py"], ["src/a.py"], 1, "src/a.py", "src/b.py"],
    ] as const) {
      const narrow = files[0] !== wide[0];
      const given = { files: [...files], count, ...(commit && { commit }) };
      if (!repo && narrow) {
        // The agent counted the files of its own names, and counts again for the wider ones.
        const call = () => checkFor(given, named, session);
        expect(call).toThrow(`A file added beside \`${files[0]}\` would not show.`);
        expect(refusal(call)).toContain(
          `\`files\`: ${JSON.stringify(wide)}, and with \`count\`: what \`find `,
        );
      }
      const check = checkFor({ ...given, files: repo ? [...files] : [...wide] }, named, session);
      put(beside);
      expect(run(check, at), files[0]).toMatchObject({ same: true });
      put(added);
      if (narrow) utimesSync(join(at, added), OLD, OLD);
      else appendFileSync(join(at, added), "y");
      expect(run(check, at), added).toMatchObject({ same: false });
      if (narrow) rmSync(join(at, added));
    }
  });

  test("the project's own folder can be the set", async () => {
    for (const files of [["."], ["./"]]) {
      const { at, check } = await set(files);
      if (!repo) expect(run(check, at)).toMatchObject({ same: true });
      writeFileSync(join(at, "log-07.txt"), "x");
      expect(run(check, at)).toMatchObject({ same: false });
    }
  });

  test("a count that was wrong, or a name that is no file, never reads as unchanged", async () => {
    const { at } = await set(["log-*.txt"]);
    const named = repo ? REPOSITORY : `file://${hostname()}${at}`;
    const commit = repo ? { commit: git(at, "rev-parse", "HEAD") } : {};
    const later = new Date(Date.now() + 10 * 60_000);
    for (const files of [["log-*.txt", "missing.py"], ["lgo-*.txt"]]) {
      // In a repository git says which name stands for nothing, and no count is given.
      const check = checkFor({ files, ...(repo ? {} : { count: 4 }), ...commit }, named, later);
      expect(run(check, at)).toMatchObject({ same: false });
    }
  });
});

describe("in another folder than the one that was looked at", () => {
  /** A folder of logs, and an older copy of it in which one differs; both were there before the session began. */
  async function twins() {
    const top = folder();
    const [club, copy] = [join(top, "club"), join(top, "copy")];
    for (const at of [club, copy]) {
      mkdirSync(join(at, "sub"), { recursive: true });
      logs(at);
    }
    writeFileSync(join(copy, "log-02.txt"), "Cost of log-02.txt: 88 euros\n");
    const session = await began(top);
    const check = (at: string) =>
      checkFor({ files: ["log-*.txt"], count: 3 }, `file://${hostname()}${at}`, session);
    return { top, club, copy, check };
  }

  test("the line run in a copy, below the folder or above it reads as changed, though no file there was touched", async () => {
    const { top, club, copy, check } = await twins();
    expect(run(check(club), club)).toMatchObject({ same: true });
    for (const at of [copy, join(club, "sub"), top]) {
      expect(run(check(club), at)).toMatchObject({ same: false });
    }
  });

  test("a link that leads to the folder is the folder, and one that has come to lead elsewhere is not", async () => {
    const { top, club, copy, check } = await twins();
    const link = join(top, "link");
    symlinkSync(club, link);
    expect(run(check(club), link)).toMatchObject({ same: true });
    rmSync(link);
    symlinkSync(copy, link);
    expect(run(check(club), link)).toMatchObject({ same: false });
    expect(run(check(link), link)).toMatchObject({ same: false });
  });

  test("another folder put in its place by a new name reads as changed", async () => {
    const { top, club, copy, check } = await twins();
    renameSync(club, join(top, "club-before"));
    renameSync(copy, club);
    expect(run(check(club), club)).toMatchObject({ same: false });
  });
});

describe("in a repository", () => {
  test("a clone or a worktree is judged by its own files, with what is not committed there", () => {
    const at = folder();
    logs(at);
    const commit = repository(at);
    const check = checkFor({ files: ["log-*.txt"], commit }, REPOSITORY, OLD);
    const [clone, tree] = [join(folder(), "clone"), join(folder(), "tree")];
    git(at, "clone", "-q", at, clone);
    git(at, "worktree", "add", "-q", tree);
    for (const other of [clone, tree]) {
      expect(run(check, other)).toMatchObject({ same: true });
      appendFileSync(join(other, "log-01.txt"), "and 9 euros\n");
      expect(run(check, other)).toMatchObject({ same: false });
      expect(run(check, at)).toMatchObject({ same: true });
    }
  });

  test("a commit of nothing but zeros is none", () => {
    for (const commit of ["0000000", "0".repeat(40)]) {
      const call = () => checkFor({ files: ["a.py"], commit }, REPOSITORY, OLD);
      expect(refusal(call)).toContain("with `commit`: what `git rev-parse HEAD` prints");
    }
  });

  test("`*` at a folder's end is the folder, which may hold folders alone", () => {
    const at = folder();
    mkdirSync(join(at, "src/app"), { recursive: true });
    writeFileSync(join(at, "src/app/a.py"), "x");
    const given = { files: ["src/*"], commit: repository(at) };
    const check = checkFor(given, REPOSITORY, OLD);
    expect(run(check, at)).toMatchObject({ same: true });
    writeFileSync(join(at, "src/app/b.py"), "x");
    expect(run(check, at)).toMatchObject({ same: false });
  });

  test("another clone reads as unchanged, from any folder of it, and a commit with a false date as changed", () => {
    const at = folder();
    logs(at);
    mkdirSync(join(at, "src"));
    writeFileSync(join(at, "src/a.py"), "x");
    const check = checkFor(
      { files: ["log-*.txt"], count: 3, commit: repository(at) },
      REPOSITORY,
      OLD,
    );
    const clone = join(folder(), "clone");
    git(at, "clone", "-q", at, clone);
    expect(run(check, clone)).toMatchObject({ same: true });
    expect(run(check, join(clone, "src"))).toMatchObject({ same: true });
    appendFileSync(join(clone, "log-01.txt"), "and 9 euros\n");
    git(clone, "-c", "commit.gpgsign=false", "commit", "-aqm", "two", "--date", "2020-01-01");
    expect(run(check, clone)).toMatchObject({ same: false });
  });

  test("a file git is told to leave alone still shows when it joins the set", () => {
    const at = folder();
    logs(at);
    const given = { files: ["log-*.txt"], count: 3, commit: repository(at) };
    const check = checkFor(given, REPOSITORY, OLD);
    appendFileSync(join(at, ".git/info/exclude"), "log-08.txt\n");
    writeFileSync(join(at, "log-08.txt"), "x");
    expect(run(check, at)).toMatchObject({ same: false });
  });

  test("what a cloned repository brings with it runs no program", () => {
    const at = folder();
    logs(at);
    writeFileSync(join(at, ".gitattributes"), "*.txt diff=own filter=own\n");
    const program = join(at, "program.sh");
    writeFileSync(program, `#!/bin/sh\necho ran >> ${at}/ran\ncat\n`);
    chmodSync(program, 0o755);
    writeFileSync(join(at, ".gitconfig"), `[diff "own"]\n\ttextconv = ${program}\n`);
    const given = { files: ["log-*.txt"], count: 3, commit: repository(at) };
    const clone = join(folder(), "clone");
    git(at, "clone", "-q", at, clone);
    appendFileSync(join(clone, "log-01.txt"), "more\n");
    run(checkFor(given, REPOSITORY, OLD), clone);
    // Nor does a person's own way of showing differences, set for their machine.
    git(clone, "config", "diff.external", program);
    git(clone, "config", "diff.own.textconv", program);
    git(clone, "config", "diff.own.command", program);
    run(checkFor(given, REPOSITORY, OLD), clone);
    expect(existsSync(join(at, "ran"))).toBe(false);
  });
});
