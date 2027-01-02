import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { connectMcp } from "@uketsugi/testkit";
import { describe, expect, test } from "vitest";
import { checkCalls, lastUse, standing, startFailureFinding } from "../src/doctor-upgrade.ts";
import { resolveHome } from "../src/home.ts";
import { token } from "../src/host-verbs.ts";
import { serve } from "../src/serve.ts";
import { setup } from "../src/setup.ts";
import { fakeIo, tempDir } from "./support.ts";
import { version } from "../src/version.ts";
import { mkdir, writeFile } from "node:fs/promises";

describe("ukt doctor says whether a harness reached the server lately", () => {
  test("says a server nobody has called is installed and not yet in use, then who called and when", async () => {
    const dataDir = join(await tempDir(), "data");
    const serving = await serve(fakeIo(), { dataDir, host: "127.0.0.1", port: "0" }, {});
    try {
      const home = resolveHome(dataDir, {});
      const none = await checkCalls(home);
      const held = (await token(fakeIo(), { dataDir }, {})).lines[0] ?? "";
      const client = await connectMcp({
        url: `${String(serving.report.data["url"])}/mcp`,
        token: held,
        client: { name: "claude-code", version: "2.1.325" },
      });
      await client.callTool("search_facts", { project: "github.com/acme/api", query: "x" });
      await client.close();
      const some = await checkCalls(home);

      expect(none).toEqual([
        expect.objectContaining({
          state: "ok",
          detail:
            "no harness has called this server in the last 7 days: it is installed, not yet in use",
        }),
      ]);
      expect(some[0]?.detail).toMatch(/^the memory was last used by claude-code 0 minutes ago$/);
    } finally {
      await serving.close();
    }
  });
});

describe("the use doctor reads from the sessions Activity lists", () => {
  test("an older session listed for its waiting reading is no use of the last days, and the newest call of each agent is", () => {
    const now = new Date("2026-12-31T12:00:00Z");
    const at = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
    const listed = [
      { client: "claude-code", last_call_at: at(1) },
      { client: "claude-code", last_call_at: at(2) },
      { client: "codex", last_call_at: at(30) },
    ];
    expect([...lastUse(listed, now)]).toEqual([["claude-code", at(1)]]);
    expect(lastUse([listed[2] as (typeof listed)[number]], now).size).toBe(0);
  });
});

describe("ukt doctor says what it knows of the agents", () => {
  const MINUTE = 60_000;
  const search = { project: "github.com/acme/api", query: "x" };

  /** A server of its own, called once by an agent with the right token. */
  async function served(requireToken = false) {
    const dataDir = join(await tempDir(), "data");
    const serving = await serve(
      fakeIo(),
      { dataDir, host: "127.0.0.1", port: "0", requireToken },
      {},
    );
    const url = `${String(serving.report.data["url"])}/mcp`;
    const held = (await token(fakeIo(), { dataDir }, {})).lines[0] ?? "";
    const call = async (name: string, version: string) => {
      const client = await connectMcp({ url, token: held, client: { name, version } });
      await client.callTool("search_facts", search);
      await client.close();
    };
    const refuse = (agent: string) =>
      fetch(url, {
        method: "POST",
        headers: { authorization: "Bearer ukt_replaced", "user-agent": agent },
      });
    return {
      dataDir,
      serving,
      home: resolveHome(dataDir, {}),
      call,
      refuse,
      url,
    };
  }

  test("a caller refused and not let through since is a warning, with what it sent, how often and when, and what to do", async () => {
    const { serving, home, call, refuse } = await served();
    try {
      await call("claude-code", "2.1.325");
      expect((await refuse("agy-client/1.5")).status).toBe(401);
      expect((await refuse("agy-client/1.5")).status).toBe(401);
      // Another agent calls after it: that says nothing of this one.
      await call("claude-code", "2.1.325");

      const [finding] = await checkCalls(home, new Date(Date.now() + 5 * MINUTE));
      expect(finding).toMatchObject({ check: "calls", state: "warn" });
      expect(finding?.detail).toContain(
        "agy-client/1.5 sent a token this server does not know, 2 times, the last 5 minutes ago",
      );
      expect(finding?.fix).toContain("add the server to it again");
      // The server answered it, so it is the token that is wrong, and the fix says so and not that the server is off.
      expect(finding?.fix).toContain("has a wrong one");
      expect(finding?.fix).not.toContain("sent no token");
    } finally {
      await serving.close();
    }
  });

  test("a caller that sent no token on a server that asks for one is told apart from one that sent a wrong token", async () => {
    const { serving, home, refuse, url } = await served(true);
    try {
      await refuse("agy-client/1.5");
      await fetch(url, { method: "POST", headers: { "user-agent": "codex/1" } });

      const [finding] = await checkCalls(home);
      expect(finding?.detail).toContain("agy-client/1.5 sent a token this server does not know");
      expect(finding?.detail).toContain("codex/1 sent no token");
      expect(finding?.fix).toContain("has a wrong one");
      expect(finding?.fix).toContain("was added by the address alone");
    } finally {
      await serving.close();
    }
  });

  test("says as plain fact, and no warning, that a request of that name was accepted after it was refused", async () => {
    const { serving, home, call, refuse } = await served();
    try {
      expect((await refuse("claude-code/2.1.325")).status).toBe(401);
      await call("claude-code", "2.1.325");
      // `connectMcp` sends no user agent of that name: the same name's next call is made by hand.
      const answered = await fetch(`${String(serving.report.data["url"])}/mcp`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${(await token(fakeIo(), { dataDir: home.dataDir }, {})).lines[0]}`,
          "user-agent": "claude-code/2.1.325",
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 0, method: "ping" }),
      });
      expect(answered.status).not.toBe(401);

      const [finding] = await checkCalls(home);
      expect(finding).toMatchObject({ state: "ok" });
      expect(finding?.notes?.join("\n")).toContain(
        "refused earlier, and a request of that name was accepted since (mended, or another person's or machine's agent of the same kind): claude-code/2.1.325 sent a token this server does not know, 1 time",
      );
    } finally {
      await serving.close();
    }
  });

  test("names at most three callers, those that sent a token first, and how many more", async () => {
    const { serving, home, refuse } = await served(true);
    try {
      await refuse("agy-client/1.5");
      for (const each of ["probe1", "probe2", "probe3", "probe4"]) {
        await fetch(`${String(serving.report.data["url"])}/mcp`, {
          method: "POST",
          headers: { "user-agent": each },
        });
      }
      const [finding] = await checkCalls(home);
      expect(finding?.state).toBe("warn");
      const named = finding?.detail.split(": ").slice(1).join(": ") ?? "";
      expect(named.startsWith("agy-client/1.5 sent a token this server does not know")).toBe(true);
      expect(named).toContain("probe4 sent no token");
      expect(named).not.toContain("probe1");
      expect(named).toMatch(/; and 2 more$/);
    } finally {
      await serving.close();
    }
  });

  test("tells of nothing refused more than a day ago", async () => {
    const { serving, home, refuse } = await served();
    try {
      await refuse("agy-client/1.5");
      const [finding] = await checkCalls(home, new Date(Date.now() + 25 * 60 * 60_000));
      expect(finding?.state).toBe("ok");
      expect(finding?.detail).not.toContain("agy-client");
    } finally {
      await serving.close();
    }
  });

  test("the step for an agent at an old address stands while the server has accepted nothing since it started, and no longer once it accepted a connection", async () => {
    const { dataDir, serving, call } = await served();
    await call("claude-code", "2.1.325");
    await serving.close();
    const second = await serve(fakeIo(), { dataDir, host: "127.0.0.1", port: "0" }, {});
    try {
      const home = resolveHome(dataDir, {});
      for (const later of [MINUTE, 3 * 60 * MINUTE]) {
        const [finding] = await checkCalls(home, new Date(Date.now() + later));
        expect(finding).toMatchObject({ check: "calls", state: "ok" });
        expect(finding?.detail).toMatch(/^the memory was last used by claude-code /);
        expect(finding?.fix).toContain("accepted nothing at /mcp since it started");
        expect(finding?.fix).toContain("if you have used claude-code since");
      }
      // What is no agent's does not end it: `ukt setup`'s own check of the tool list, and a browser's GET.
      const base = `${String(second.report.data["url"])}`;
      await setup(
        fakeIo(),
        {
          dataDir,
          service: false,
          model: false,
          yes: true,
          host: "127.0.0.1",
          port: new URL(base).port,
        },
        {},
      );
      await fetch(`${base}/mcp`, { headers: { accept: "text/event-stream" } });
      expect((await checkCalls(home))[0]?.fix).toContain(
        "accepted nothing at /mcp since it started",
      );
      // A connection with no tool call is an accepted request: the agent is getting through.
      const url = `${String(second.report.data["url"])}/mcp`;
      const held = (await token(fakeIo(), { dataDir }, {})).lines[0] ?? "";
      await (
        await connectMcp({ url, token: held, client: { name: "claude-code", version: "2.1.325" } })
      ).close();
      const [after] = await checkCalls(home);
      expect(after).toMatchObject({ state: "ok" });
      expect(after?.fix).toBeUndefined();
    } finally {
      await second.close();
    }
  });
});

describe("standing refusals", () => {
  const refusal = (last_at: string, through_at: string | null) => ({
    agent: "a",
    sent: "no token" as const,
    count: 1,
    last_at,
    through_at,
  });

  test("a refusal stands until a request of its name was accepted after it, and a tie is a refusal", () => {
    const at = "2026-12-29T10:00:00.000Z";
    expect(standing([refusal(at, null)])).toHaveLength(1);
    expect(standing([refusal(at, at)])).toHaveLength(1);
    expect(standing([refusal(at, "2026-12-29T09:59:59.999Z")])).toHaveLength(1);
    expect(standing([refusal(at, "2026-12-29T10:00:00.001Z")])).toHaveLength(0);
  });
});

describe("a start that fails", () => {
  test("keeps its reason although the data directory did not exist yet, and doctor gives the reason and its way out", async () => {
    const dataDir = join(await tempDir(), "not-made-yet");

    await expect(serve(fakeIo(), { dataDir, port: "seventy" }, {})).rejects.toThrow();
    const home = resolveHome(dataDir, {});

    expect(await readFile(home.startFailureFile, "utf8")).toContain('"seventy" is not a value');
    const finding = await startFailureFinding(home, "not running");
    expect(finding).toMatchObject({
      check: "server",
      state: "fail",
      fix: "Pass a whole number from 0 to 65535.",
    });
  });
});

describe("ukt --version", () => {
  test("says what a release's own VERSION file says, so that a candidate is not taken for the release", async () => {
    const dir = await tempDir();
    await mkdir(join(dir, "bin"));
    await writeFile(join(dir, "VERSION"), "uketsugi 0.3.0+140a0fb\nnode v24\n");
    const env = { UKT_LAUNCHER: join(dir, "bin", "ukt") };

    expect(version(env)).toBe("0.3.0+140a0fb");
    await writeFile(join(dir, "VERSION"), "uketsugi 0.3.0\n");
    expect(version(env)).toBe("0.3.0");
    // Run from source, or from a folder with no VERSION, the package's own version stands.
    expect(version({})).toMatch(/^\d+\.\d+\.\d+$/);
    expect(version({ UKT_LAUNCHER: join(await tempDir(), "bin", "ukt") })).toMatch(/^\d+\./);
  });
});
