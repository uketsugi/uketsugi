/** What launchd is asked, and when, for the service of a Mac: against a `launchctl` that is as strict as the real one where `ukt` must not rely on luck. */
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { userInfo } from "node:os";
import { describe, expect, test } from "vitest";
import { doctor, type Finding } from "../src/doctor.ts";
import { resolveHome } from "../src/home.ts";
import { launchd } from "../src/launchd.ts";
import { pauseFor, serviceState } from "../src/service.ts";
import { setup } from "../src/setup.ts";
import { uninstall } from "../src/uninstall.ts";
import { upgrade } from "../src/upgrade.ts";
import { macAccount } from "./machine.ts";

const LABEL = "io.github.uketsugi";
const GUI = `gui/${userInfo().uid}`;

/** The commands that changed something, as a person would type them. */
const asked = (ran: readonly string[]): string[] =>
  ran.filter((line) => !/^launchctl (list|managername)$/.test(line));

describe("the agent of a first set-up", () => {
  test("is written for the person alone, enabled, then loaded, with its log's folder made first", async () => {
    const made = await macAccount();

    const report = await setup(made.io(), { ...made.options, yes: true }, made.env);

    expect(report.failure).toBeUndefined();
    expect(asked(made.machine.ran)).toEqual([
      `launchctl enable ${GUI}/${LABEL}`,
      `launchctl bootstrap ${GUI} ${made.machine.serviceFile}`,
    ]);
    // Owned by the person and not writable by anyone else, which launchd requires of its agents.
    expect((await stat(made.machine.serviceFile)).mode & 0o022).toBe(0);
    const text = await readFile(made.machine.serviceFile, "utf8");
    expect(text).toContain(`<key>Label</key>\n  <string>${LABEL}</string>`);
    expect(text).toContain("<key>SuccessfulExit</key>\n    <false/>");
    expect(text).toContain("<key>ExitTimeOut</key>\n  <integer>60</integer>");
    expect(text).not.toContain("ThrottleInterval");
    expect(text).toContain(`<string>${made.dataDir}/server.log</string>`);
    expect(launchd.dataDirOf(text)).toBe(made.dataDir);
    expect(made.machine.running).toBe(true);
  });

  test("is not loaded where the folder of its log is not there: launchd would fail the job", async () => {
    const made = await macAccount();
    await setup(made.io(), { ...made.options, yes: true }, made.env);
    await made.machine.stopServer();
    await rm(made.dataDir, { recursive: true });

    const refused = await made.machine.run(
      "launchctl",
      ["bootstrap", GUI, made.machine.serviceFile],
      {
        env: made.env,
      },
    );

    expect(refused?.code).toBe(5);
  });

  test("is left neither loaded nor written where its server does not start", async () => {
    const made = await macAccount();
    made.machine.onStart = () => Promise.reject(new Error("the port is taken"));

    const report = await setup(made.io(), { ...made.options, yes: true }, made.env);

    expect(report.failure?.what).toContain("The service was not started");
    const state = await serviceState(made.io(), made.env);
    expect(state.text).toBeNull();
    expect(made.machine.loaded).toBe(false);
    expect(made.machine.running).toBe(false);
    await expect(stat(made.machine.serviceFile)).rejects.toThrow();
  });
});

describe("a second set-up", () => {
  test("changes nothing where all is in place, and starts the agent again, once it is stopped and gone, where something is new", async () => {
    const made = await macAccount();
    await setup(made.io(), { ...made.options, yes: true }, made.env);
    made.machine.ran.length = 0;

    await setup(made.io(), { ...made.options, yes: true }, made.env);
    expect(asked(made.machine.ran)).toEqual([]);

    made.machine.leavesAfter = 1500;
    await setup(
      made.io(),
      { ...made.options, yes: true, model: true, plan: false },
      {
        ...made.env,
        UKT_LAUNCHER: "/opt/uketsugi/other/ukt",
      },
    );
    // The label was stopped, and not loaded again until launchd no longer listed it.
    const lines = made.machine.ran;
    const out = lines.indexOf(`launchctl bootout ${GUI}/${LABEL}`);
    const back = lines.findIndex((line) => line.startsWith("launchctl bootstrap"));
    expect(out).toBeGreaterThan(-1);
    expect(back).toBeGreaterThan(out);
    expect(
      lines.slice(out, back).filter((line) => line === "launchctl list").length,
    ).toBeGreaterThan(2);
    expect(made.machine.running).toBe(true);
    expect(await readFile(made.machine.serviceFile, "utf8")).toContain("/opt/uketsugi/other/ukt");
  });
});

describe("the agent of a server a verb needs the store of", () => {
  test("is stopped and waited for, and loaded again after the work", async () => {
    const made = await macAccount();
    await setup(made.io(), { ...made.options, yes: true }, made.env);
    made.machine.ran.length = 0;
    made.machine.leavesAfter = 800;
    const pause = await pauseFor(
      made.io(),
      made.env,
      resolveHome(made.dataDir, made.env),
      "restore",
    );

    let during: boolean | null = null;
    await pause?.around(async () => {
      during = made.machine.loaded;
    });

    expect(during).toBe(false);
    expect(asked(made.machine.ran)).toEqual([
      `launchctl bootout ${GUI}/${LABEL}`,
      `launchctl bootstrap ${GUI} ${made.machine.serviceFile}`,
    ]);
    expect(made.machine.running).toBe(true);
  });

  test("is stopped and started again by upgrade, and taken away, with its folders and its file, by uninstall", async () => {
    const made = await macAccount();
    await setup(made.io(), { ...made.options, yes: true }, made.env);
    made.machine.ran.length = 0;

    // The install script swapped a release in at `lib` and asks `ukt` to settle it.
    const lib = join(made.home, "lib", "uketsugi");
    await mkdir(join(lib, "bin"), { recursive: true });
    await writeFile(join(lib, "VERSION"), "uketsugi 0.3.0\n");
    await writeFile(join(lib, "bin", "ukt"), "#!/bin/sh\n");
    const env = { ...made.env, UKT_LAUNCHER: join(lib, "bin", "ukt") };
    await setup(made.io(), { ...made.options, yes: true }, env);
    made.machine.ran.length = 0;

    const settled = await upgrade(made.io(), { settle: lib, dataDir: made.dataDir }, env);

    expect(settled.lines[0]).toContain(`Your service (${LABEL}) was restarted and answers on it.`);
    expect(asked(made.machine.ran)).toEqual([
      `launchctl bootout ${GUI}/${LABEL}`,
      `launchctl bootstrap ${GUI} ${made.machine.serviceFile}`,
    ]);
    const removed = await uninstall(made.io(), { dataDir: made.dataDir, yes: true }, env);

    expect(removed.failure).toBeUndefined();
    expect(made.machine.loaded).toBe(false);
    await expect(stat(made.machine.serviceFile)).rejects.toThrow();
    // The folders set-up made for the agent's file are gone with it.
    await expect(stat(`${made.home}/Library`)).rejects.toThrow();
  });
});

describe("a server that keeps failing", () => {
  test("is said to be failing, and its fix is to start it again, not a load that launchd would refuse", async () => {
    const made = await macAccount();
    await setup(made.io(), { ...made.options, yes: true }, made.env);
    await made.machine.stopServer();
    made.machine.keepFailing();

    const report = await doctor(made.io(), { dataDir: made.dataDir }, made.env);
    const [service] = (report.data["findings"] as Finding[]).filter((f) => f.check === "service");

    expect(service?.state).toBe("fail");
    expect(service?.fix).toContain("launchctl kickstart -k");
    const state = await serviceState(made.io(), made.env);
    expect(state.manager && state.failing).toBe(true);
  });
});

describe("a shell outside the desktop session", () => {
  test("cannot reach the agent, and says so in the words of launchd", async () => {
    const made = await macAccount();
    await setup(made.io(), { ...made.options, yes: true }, made.env);
    made.machine.cutOff();

    const state = await serviceState(made.io(), made.env);

    expect(state.manager).toBe(false);
    expect(!state.manager && state.why).toContain('says "Background", not "Aqua"');
    // What is on disk can still be read from there.
    expect(state.text).not.toBeNull();
  });
});

describe("a data folder with a space and an & in it", () => {
  test("is written into the property list escaped, read back as it was, and served", async () => {
    const made = await macAccount({ folder: "my data & <more>" });

    const report = await setup(made.io(), { ...made.options, yes: true }, made.env);

    expect(report.failure).toBeUndefined();
    const text = await readFile(made.machine.serviceFile, "utf8");
    expect(text).toContain("my data &amp; &lt;more&gt;/server.log");
    expect(text).not.toContain("my data & <more>");
    expect(launchd.dataDirOf(text)).toBe(made.dataDir);
    expect(made.machine.running).toBe(true);
    const state = await serviceState(made.io(), made.env);
    expect(state.manager && state.running).toBe(true);
  });
});

describe("a server launchd has loaded and not yet started", () => {
  test("is on its way up and not down: set-up waits for it, and the agent is left in place", async () => {
    const made = await macAccount();
    made.machine.spawnsAfter = 1500;

    const report = await setup(made.io(), { ...made.options, yes: true }, made.env);

    expect(report.failure).toBeUndefined();
    expect(made.machine.running).toBe(true);
    await expect(stat(made.machine.serviceFile)).resolves.toBeDefined();
  });

  test("is told at once where it did start and ended badly", async () => {
    const made = await macAccount();
    made.machine.onStart = () => Promise.reject(new Error("the store is locked"));

    const report = await setup(made.io(), { ...made.options, yes: true }, made.env);

    expect(report.failure?.what).toContain("The service was not started");
    // How long that took is the machine's; whether it waited is not: a wait asks the manager again every quarter of a second.
    expect(made.machine.ran.filter((line) => line === "launchctl list").length).toBeLessThanOrEqual(
      10,
    );
  });

  test("is waited for by an upgrade, which does not put the release before back", async () => {
    const made = await macAccount();
    await setup(made.io(), { ...made.options, yes: true }, made.env);
    const lib = join(made.home, "lib", "uketsugi");
    await mkdir(join(lib, "bin"), { recursive: true });
    await writeFile(join(lib, "VERSION"), "uketsugi 0.3.0\n");
    await writeFile(join(lib, "bin", "ukt"), "#!/bin/sh\n");
    const env = { ...made.env, UKT_LAUNCHER: join(lib, "bin", "ukt") };
    await setup(made.io(), { ...made.options, yes: true }, env);
    made.machine.spawnsAfter = 1500;

    const settled = await upgrade(made.io(), { settle: lib, dataDir: made.dataDir }, env);

    expect(settled.lines[0]).toContain("was restarted and answers on it");
    expect(made.machine.running).toBe(true);
  });
});

describe("an upgrade whose new release does not start", () => {
  test("puts the release before back and leaves the old server answering", async () => {
    const made = await macAccount();
    await setup(made.io(), { ...made.options, yes: true }, made.env);
    const lib = join(made.home, "lib", "uketsugi");
    await mkdir(join(lib, "bin"), { recursive: true });
    await mkdir(`${lib}.previous`, { recursive: true });
    await writeFile(join(lib, "VERSION"), "uketsugi 0.3.0\n");
    await writeFile(join(`${lib}.previous`, "VERSION"), "uketsugi 0.2.0\n");
    await writeFile(join(lib, "bin", "ukt"), "#!/bin/sh\n");
    const env = { ...made.env, UKT_LAUNCHER: join(lib, "bin", "ukt") };
    await setup(made.io(), { ...made.options, yes: true }, env);
    const works = made.machine.onStart;
    let starts = 0;
    made.machine.onStart = (file) =>
      ++starts === 1
        ? Promise.reject(new Error("the new release cannot open the store"))
        : (works?.(file) ?? Promise.resolve());

    const failure = (await upgrade(made.io(), { settle: lib, dataDir: made.dataDir }, env).catch(
      (error: unknown) => error,
    )) as { failure: { what: string; meaning: string } };

    expect(failure.failure.what).toContain("did not start");
    expect(failure.failure.meaning).toContain("is back and your service answers on it");
    expect(await readFile(join(lib, "VERSION"), "utf8")).toContain("uketsugi 0.2.0");
    expect(made.machine.running).toBe(true);
    await expect(stat(made.machine.serviceFile)).resolves.toBeDefined();
  });
});
