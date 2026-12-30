import { execFile, spawn } from "node:child_process";
import { chmod, copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, test } from "vitest";
import { fakeRelease, tempDir } from "./support.ts";

const run = promisify(execFile);
const INSTALLER = fileURLToPath(new URL("../../../deploy/install.sh", import.meta.url));
/** The tests that run the script on this machine itself need it to be the one the script installs for. */
const here = process.platform === "linux" && process.arch === "x64";

describe.runIf(here)("deploy/install.sh, as a person's first command", () => {
  test("--help prints the whole of the script's opening comment, to its last sentence", async () => {
    const { stdout } = await run("sh", [INSTALLER, "--help"]);
    expect(stdout.trimEnd().endsWith("after an upgrade that went well.")).toBe(true);
  });

  test("says how to put the command on the PATH, for this shell and for new ones", async () => {
    const dir = await tempDir();
    const { file, sha256 } = await fakeRelease(dir);
    const home = join(dir, "home");
    await mkdir(home);
    const install = (shell: string) =>
      run("sh", [INSTALLER, "--tarball", file, "--sha256", sha256], {
        env: { HOME: home, PATH: "/usr/bin:/bin", SHELL: shell },
      });
    const bin = join(home, ".local", "bin");

    const { stdout, stderr } = await install("/usr/bin/zsh");
    expect(stderr).toContain(`Installing uketsugi from the file ${file}`);
    expect(stdout).toContain(
      `Installed uketsugi 0.0.0 in ${join(home, ".local", "lib", "uketsugi")}`,
    );
    expect(stdout.split("\n").slice(-7, -1)).toEqual([
      `${bin} is not on your PATH. Add it for this shell:`,
      `  export PATH="${bin}:$PATH"`,
      "and for new ones:",
      `  echo 'export PATH="${bin}:$PATH"' >> ${home}/.zshrc`,
      "",
      `Next: ukt setup   (or now: ${bin}/ukt setup)`,
    ]);
    expect((await install("/bin/bash")).stdout).toContain(`>> ${home}/.bashrc`);
    expect((await install("/bin/dash")).stdout).toContain(`>> ${home}/.profile`);
    // With the directory on the PATH already there is nothing to add.
    const fresh = join(dir, "fresh");
    await mkdir(fresh);
    const onPath = await run("sh", [INSTALLER, "--tarball", file, "--sha256", sha256], {
      env: { HOME: fresh, PATH: `${join(fresh, ".local", "bin")}:/usr/bin:/bin` },
    });
    expect(onPath.stdout).not.toContain("PATH");
    expect(onPath.stdout.trimEnd().endsWith("Next: ukt setup")).toBe(true);
  });

  test("says what it is downloading before it downloads, so that a slow line does not look hung", async () => {
    const dir = await tempDir();
    const { file, sha256 } = await fakeRelease(dir);
    const tarball = await readFile(file);
    const server = createServer((_request, response) => response.end(tarball));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/release.tar.gz`;
    try {
      const { stdout, stderr } = await run(
        "sh",
        [INSTALLER, "--tarball", url, "--sha256", sha256],
        {
          env: { HOME: dir, PATH: "/usr/bin:/bin" },
        },
      );
      expect(stderr.split("\n")[0]).toBe(`Downloading uketsugi from ${url}`);
      expect(stdout).toContain("Installed uketsugi 0.0.0");
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test("read from a pipe, installs when its build was told where the release is served, and says why it cannot when not", async () => {
    const dir = await tempDir();
    const { file, sha256 } = await fakeRelease(dir);
    const tarball = await readFile(file);
    const server = createServer((_request, response) => response.end(tarball));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const served = `http://127.0.0.1:${(server.address() as AddressInfo).port}/releases`;
    // The copy a build ships: the script with its release's name, checksum and address filled in.
    const built = async (url: string): Promise<string> =>
      (await readFile(INSTALLER, "utf8"))
        .replace(/^BUILT_LINUX_X64=.*$/m, `BUILT_LINUX_X64="release.tar.gz ${sha256}"`)
        .replace(/^BUILT_URL=.*$/m, `BUILT_URL="${url}"`);
    /** `curl …/install.sh | sh`: the script arrives on standard input, beside no file. */
    const piped = (script: string, home: string) =>
      new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
        const shell = spawn("sh", [], { env: { HOME: home, PATH: "/usr/bin:/bin" } });
        const out: string[] = [];
        const err: string[] = [];
        shell.stdout.on("data", (text: Buffer) => out.push(text.toString()));
        shell.stderr.on("data", (text: Buffer) => err.push(text.toString()));
        shell.on("close", (code) => resolve({ code, stdout: out.join(""), stderr: err.join("") }));
        shell.stdin.end(script);
      });
    try {
      const [withAddress, without] = [join(dir, "home-1"), join(dir, "home-2")];
      await mkdir(withAddress);
      await mkdir(without);

      const installed = await piped(await built(served), withAddress);
      expect(installed.stderr).toContain(`Downloading uketsugi from ${served}/release.tar.gz`);
      expect(installed.stdout).toContain("Installed uketsugi 0.0.0");
      expect(installed.code).toBe(0);

      const refused = await piped(await built(""), without);
      expect(refused.code).toBe(1);
      expect(refused.stderr.trim().split("\n")).toEqual([
        "install.sh: this copy of the install script was built without the address of its release, so it cannot fetch it.",
        "Nothing was installed. Put release.tar.gz in the folder this script is in and run it from there, or pass --tarball <file or URL>.",
      ]);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  /**
   * A release whose `ukt` is a script of the test's own: it knows the verb `upgrade` (or not), says
   * its version, and records what it was asked in `calls` and ends as `UKT_TEST_SETTLE` says.
   */
  const scripted = (label: string, calls: string, verb: boolean): string => `#!/bin/sh
case "$1 $2" in
  "--help ") ${verb ? 'echo "  upgrade [options]  fetch the newest release"' : 'echo "  serve  run the server"'}; exit 0 ;;
  "upgrade --settle") echo "${label} settle $3" >> ${calls}; echo "settled by ${label}"; exit "\${UKT_TEST_SETTLE:-0}" ;;
esac
echo ${label}
`;

  describe("over an earlier release", () => {
    /** Installs the release `old` and then the release `next` over it, as a person runs the script twice. */
    async function upgradeFrom(old: boolean, next: boolean, settle = "0") {
      const dir = await tempDir();
      const calls = join(dir, "calls");
      const [first, second] = [join(dir, "a"), join(dir, "b")];
      await mkdir(first);
      await mkdir(second);
      const older = await fakeRelease(first, scripted("0.1.0", calls, old), "0.1.0");
      const newer = await fakeRelease(second, scripted("0.2.0", calls, next), "0.2.0");
      const home = join(dir, "home");
      await mkdir(home);
      const install = (release: { file: string; sha256: string }) =>
        run("sh", [INSTALLER, "--tarball", release.file, "--sha256", release.sha256], {
          env: { HOME: home, PATH: "/usr/bin:/bin", UKT_TEST_SETTLE: settle },
        }).then(
          (ran) => ({ code: 0, ...ran }),
          (error: { code: number; stdout: string; stderr: string }) => error,
        );
      const fresh = await install(older);
      const upgraded = await install(newer);
      const lib = join(home, ".local", "lib", "uketsugi");
      return { fresh, upgraded, lib, calls: await readFile(calls, "utf8").catch(() => "") };
    }

    test("says what it will do first, keeps the release it replaced, and has the new one settle the service", async () => {
      const { fresh, upgraded, lib, calls } = await upgradeFrom(true, true);

      expect(fresh.stdout).not.toContain("Upgrading");
      expect(upgraded.stdout.split("\n").slice(0, 3)).toEqual([
        `Upgrading uketsugi 0.1.0 to 0.2.0 in ${lib}.`,
        `The release you have is kept at ${lib}.previous. If your service (uketsugi.service) is this install's and running, it is restarted on the new release, and`,
        "if its server does not answer, the release you have is put back and started again.",
      ]);
      expect(upgraded.stdout).toContain("settled by 0.2.0");
      expect(upgraded.stdout).toContain("Installed uketsugi 0.2.0");
      expect(upgraded.stdout).not.toContain("Next: ukt setup");
      expect(upgraded.stdout).not.toContain("Restarted");
      expect(calls.trim()).toBe(`0.2.0 settle ${lib}`);
      expect(await readFile(join(`${lib}.previous`, "VERSION"), "utf8")).toBe("uketsugi 0.1.0\n");
    });

    /** Installs the release 0.1.0, then 0.2.0, then 0.2.0 again, the second time as `again` says. */
    async function installedTwice(settle: string, again: "same" | "from-nothing") {
      const dir = await tempDir();
      const calls = join(dir, "calls");
      const home = join(dir, "home");
      await mkdir(home);
      const lib = join(home, ".local", "lib", "uketsugi");
      const make = async (version: string) => {
        const where = join(dir, `r-${version}-${Math.random().toString(36).slice(2)}`);
        await mkdir(where);
        return fakeRelease(where, scripted(version, calls, true), version);
      };
      const install = async (release: { file: string; sha256: string }, state: string) =>
        run("sh", [INSTALLER, "--tarball", release.file, "--sha256", release.sha256], {
          env: { HOME: home, PATH: "/usr/bin:/bin", UKT_TEST_SETTLE: state },
        }).then(
          (ran) => ({ code: 0, ...ran }),
          (error: { code: number; stdout: string; stderr: string }) => error,
        );
      if (again === "same") await install(await make("0.1.0"), "0");
      await install(await make("0.2.0"), "0");
      const second = await install(await make("0.2.0"), settle);
      const versionOf = (folder: string) =>
        readFile(join(folder, "VERSION"), "utf8").catch(() => "none");
      return {
        second,
        current: await versionOf(lib),
        previous: await versionOf(`${lib}.previous`),
      };
    }

    test("the same release put over itself keeps the release before it as the way back", async () => {
      const { second, current, previous } = await installedTwice("0", "same");

      expect(second.code).toBe(0);
      expect(current).toBe("uketsugi 0.2.0\n");
      expect(previous).toBe("uketsugi 0.1.0\n");
      const line = second.stdout.split("\n")[1] ?? "";
      expect(line).toContain("so 0.1.0, the release before it, stays at ");
      expect(line).toContain(".previous, which is where `ukt rollback` goes.");
    });

    test("a server of the same release that does not answer: the release it replaced runs, and the way back is still the earlier one", async () => {
      const { second, current, previous } = await installedTwice("1", "same");

      expect(second.code).toBe(1);
      expect(current).toBe("uketsugi 0.2.0\n");
      expect(previous).toBe("uketsugi 0.1.0\n");
    });

    test("with no other release before it, the same release put over itself is as it always was: the replaced copy is the one before", async () => {
      const { current, previous } = await installedTwice("0", "from-nothing");

      expect(current).toBe("uketsugi 0.2.0\n");
      expect(previous).toBe("uketsugi 0.2.0\n");
    });

    test("ends without claiming an install when the settling says the new server did not start", async () => {
      const { upgraded } = await upgradeFrom(true, true, "1");

      expect(upgraded.code).toBe(1);
      expect(upgraded.stdout).not.toContain("Installed uketsugi");
      expect(upgraded.stderr).toContain(
        "Nothing was installed: the release you had is the one that runs.",
      );
    });

    test("leaves the settling to the release it replaced when the new one predates the verb, and says so when neither has it", async () => {
      const older = await upgradeFrom(true, false);
      const neither = await upgradeFrom(false, false);

      expect(older.upgraded.stdout).toContain("settled by 0.1.0");
      expect(older.calls.trim()).toBe(`0.1.0 settle ${older.lib}`);
      expect(neither.upgraded.stdout).toContain(
        "Neither release can restart or check your service. If it is running, restart it: systemctl --user restart uketsugi",
      );
      expect(neither.upgraded.stdout).not.toContain("Restarted");
      expect(neither.upgraded.code).toBe(0);
    });
  });
});

/** What a machine says of itself to the script: the answers of `uname`, `sw_vers` and `sysctl`. */
interface FakeMachine {
  readonly os: "Linux" | "Darwin";
  /** What `uname -m` says, which a Terminal under Rosetta makes `x86_64` on Apple silicon. */
  readonly arch: string;
  /** What `sw_vers -productVersion` says; left out where there is no such program. */
  readonly macos?: string;
  /** What `sysctl -n hw.optional.arm64` says: 1 on Apple silicon, and no such name on an Intel Mac. */
  readonly arm64?: boolean;
  /** What `sysctl -n sysctl.proc_translated` says in this shell. */
  readonly translated?: boolean;
}

/** A folder of stand-in programs for `machine`, to put first on the PATH. */
async function standIns(dir: string, machine: FakeMachine): Promise<string> {
  const bin = join(dir, "standins");
  await mkdir(bin, { recursive: true });
  const program = async (name: string, body: string): Promise<void> => {
    await writeFile(join(bin, name), `#!/bin/sh\n${body}\n`);
    await chmod(join(bin, name), 0o755);
  };
  await program(
    "uname",
    `case "$1" in -s) echo ${machine.os} ;; -m) echo ${machine.arch} ;; *) exec /usr/bin/uname "$@" ;; esac`,
  );
  if (machine.macos !== undefined) await program("sw_vers", `echo ${machine.macos}`);
  await program(
    "sysctl",
    `case "$2" in
  hw.optional.arm64) ${machine.arm64 === true ? "echo 1" : 'echo "sysctl: unknown oid" >&2; exit 1'} ;;
  sysctl.proc_translated) echo ${machine.translated === true ? 1 : 0} ;;
  *) exit 1 ;;
esac`,
  );
  return bin;
}

describe("deploy/install.sh, on each machine", () => {
  /** A release folder as a build ships it: the script with both archives' lines set, beside both archives. */
  async function shipped(dir: string): Promise<string> {
    const folder = join(dir, "shipped");
    await mkdir(folder);
    for (const [platform, line] of [
      ["linux-x64", "BUILT_LINUX_X64"],
      ["darwin-arm64", "BUILT_DARWIN_ARM64"],
    ] as const) {
      const made = join(dir, platform);
      await mkdir(made);
      const { file, sha256 } = await fakeRelease(made, `#!/bin/sh\necho ${platform}\n`, platform);
      await copyFile(file, join(folder, `uketsugi-0.0.0-${platform}.tar.gz`));
      const script = await readFile(join(folder, "install.sh"), "utf8").catch(() =>
        readFile(INSTALLER, "utf8"),
      );
      await writeFile(
        join(folder, "install.sh"),
        script.replace(
          new RegExp(`^${line}=.*$`, "m"),
          `${line}="uketsugi-0.0.0-${platform}.tar.gz ${sha256} 1 MB"`,
        ),
      );
    }
    return join(folder, "install.sh");
  }

  async function installOn(machine: FakeMachine, shell = "/bin/sh") {
    const dir = await tempDir();
    const script = await shipped(dir);
    const home = join(dir, "home");
    await mkdir(home);
    const bin = await standIns(dir, machine);
    const ran = await run("sh", [script], {
      env: { HOME: home, PATH: `${bin}:/usr/bin:/bin`, SHELL: shell },
    }).then(
      (done) => ({ code: 0, ...done }),
      (error: { code: number; stdout: string; stderr: string }) => error,
    );
    const lib = join(home, ".local", "lib", "uketsugi");
    return {
      ...ran,
      home,
      lib,
      installed: await stat(lib).then(
        () => true,
        () => false,
      ),
    };
  }

  test.each([
    ["Linux on x86-64", { os: "Linux", arch: "x86_64" }, "linux-x64"],
    [
      "a Mac with Apple silicon on macOS 14",
      { os: "Darwin", arch: "arm64", macos: "14.5", arm64: true },
      "darwin-arm64",
    ],
    [
      "a Mac with Apple silicon on macOS 26",
      { os: "Darwin", arch: "arm64", macos: "26.1", arm64: true },
      "darwin-arm64",
    ],
    [
      "Apple silicon whose Terminal runs under Rosetta and says x86_64",
      { os: "Darwin", arch: "x86_64", macos: "15.2", arm64: true, translated: true },
      "darwin-arm64",
    ],
  ] as const)("installs the release of %s", async (_name, machine, platform) => {
    const { code, stdout, installed, lib } = await installOn(machine);

    expect(code).toBe(0);
    expect(stdout).toContain(`Installed uketsugi ${platform} in ${lib}`);
    expect(installed).toBe(true);
  });

  test.each([
    [
      "an Intel Mac",
      { os: "Darwin", arch: "x86_64", macos: "14.5" },
      "this Mac has an Intel processor",
    ],
    [
      "a Mac with macOS 13",
      { os: "Darwin", arch: "arm64", macos: "13.6.1", arm64: true },
      "needs macOS 14 or newer, and this Mac has macOS 13.6.1",
    ],
    ["Linux on ARM", { os: "Linux", arch: "aarch64" }, "this machine is Linux-aarch64"],
  ] as const)(
    "refuses %s, and says why, before it installs anything",
    async (_name, machine, why) => {
      const { code, stderr, installed } = await installOn(machine);

      expect(code).toBe(1);
      expect(stderr).toContain(why);
      expect(stderr).toContain("Nothing was installed.");
      expect(installed).toBe(false);
    },
  );
});

describe("the line the installer prints for the PATH, on a Mac", () => {
  const mac: FakeMachine = { os: "Darwin", arch: "arm64", macos: "15.2", arm64: true };

  /** Which of a login bash's start-up files the person has, and what is in each. */
  test.each([
    ["no start-up file", {}],
    ["only a .profile", { ".profile": "export MINE=profile\n" }],
    ["a .bash_profile", { ".bash_profile": "export MINE=bash_profile\n" }],
    ["a .bash_login", { ".bash_login": "export MINE=bash_login\n" }],
    [
      "a .bash_login and a .profile",
      { ".bash_login": "export MINE=bash_login\n", ".profile": "export OTHER=1\n" },
    ],
  ] as const)(
    "is found by a new login bash, with %s and nothing of the person's lost",
    async (_name, had: Readonly<Record<string, string>>) => {
      const dir = await tempDir();
      const script = await (async () => {
        const made = join(dir, "release");
        await mkdir(made);
        const { file, sha256 } = await fakeRelease(made);
        return { file, sha256 };
      })();
      const home = join(dir, "home");
      await mkdir(home);
      for (const [name, text] of Object.entries(had)) await writeFile(join(home, name), text);
      const bin = await standIns(dir, mac);
      const env = { HOME: home, PATH: `${bin}:/usr/bin:/bin`, SHELL: "/bin/bash" };
      const { stdout } = await run(
        "sh",
        [INSTALLER, "--tarball", script.file, "--sha256", script.sha256],
        { env },
      );
      const printed = stdout.split("\n").find((line) => line.startsWith("  echo "));
      expect(printed).toBeDefined();

      // The person types the line the installer printed, then opens a new Terminal window.
      await run("sh", ["-c", printed ?? ""], { env });
      const found = await run("bash", ["-l", "-c", 'command -v ukt; echo "mine=${MINE:-}"'], {
        env: { HOME: home, PATH: "/usr/bin:/bin" },
      });

      expect(found.stdout.split("\n")[0]).toBe(join(home, ".local", "bin", "ukt"));
      const mine = Object.values(had)
        .join("")
        .match(/MINE=(\w+)/)?.[1];
      expect(found.stdout).toContain(`mine=${mine ?? ""}`);
      // What the person had is still there, in the same file.
      for (const [name, text] of Object.entries(had))
        expect(await readFile(join(home, name), "utf8")).toContain(text);
    },
  );
});
