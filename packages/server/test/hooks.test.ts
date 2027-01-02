import { BLOCK_TEXT, type ClaudeCodeHookOutput } from "@uketsugi/contracts";
import { acceptToken, createApp, createTokenIdentity, listProjects } from "@uketsugi/core";
import { expect, test } from "vitest";
import { composeServer, openLocalPorts } from "../src/index.ts";

const TOKEN = "ukt_test_token_for_the_hooks";

test("a session whose brief cannot be made starts with the block alone, and the fault is reported", async () => {
  const local = await openLocalPorts({});
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  // A store that cannot say how the project's last session ended stands in for any fault in a brief.
  const sessions = Object.create(local.ports.store.sessions) as typeof local.ports.store.sessions;
  sessions.previous = () => Promise.reject(new Error("no disk"));
  const reported: unknown[] = [];
  const server = composeServer({
    ports: { ...local.ports, store: { ...local.ports.store, sessions } },
    onError: (error) => reported.push(error),
  });
  try {
    const started = await server.fetch(
      new Request("http://127.0.0.1/api/hooks/claude-code", {
        method: "POST",
        headers: {
          host: "127.0.0.1",
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
          "x-uketsugi-origin": "https://github.com/acme/billing-service.git",
        },
        body: JSON.stringify({ hook_event_name: "SessionStart", session_id: "c-1" }),
      }),
    );
    expect(started.status).toBe(200);
    const output = (await started.json()) as ClaudeCodeHookOutput;
    expect(output.hookSpecificOutput?.additionalContext).toBe(BLOCK_TEXT);
    expect(reported).toEqual([new Error("no disk")]);
  } finally {
    await server.close();
    await local.close();
  }
});

/** The script's encoding of a value for a header: every byte as `%xx`, so any text travels as ASCII. */
const asSent = (value: string) =>
  [...Buffer.from(value, "utf8")].map((byte) => `%${byte.toString(16).padStart(2, "0")}`).join("");

/** A server with one person, and a way to send it a conversation's hooks as the script sends them. */
async function folderServer() {
  const local = await openLocalPorts({});
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const server = composeServer({ ports: local.ports });
  const send = async (event: object, headers: Record<string, string>) => {
    const response = await server.fetch(
      new Request("http://127.0.0.1/api/hooks/claude-code", {
        method: "POST",
        headers: {
          host: "127.0.0.1",
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
          ...headers,
        },
        body: JSON.stringify({ session_id: "c-1", ...event }),
      }),
    );
    expect(response.status).toBe(200);
    return (await response.json()) as ClaudeCodeHookOutput;
  };
  const sessionIn = (key: string) =>
    local.ports.store.sessions.latest(local.owner.orgId, local.owner.principalId, key);
  const close = async () => {
    await server.close();
    await local.close();
  };
  const keys = async () =>
    (await listProjects(local.ports, local.owner)).projects.map((project) => project.key);
  return { send, sessionIn, close, keys };
}

const FOLDERS = [
  "/home/ann/work",
  "/home/jé/proj",
  "/srv/データ",
  "/tmp/a b",
  "/tmp/%41",
  '/tmp/say "hi" now',
  "/tmp/back\\slash",
  "/tmp/two\nlines",
];

test.each(FOLDERS)(
  "a session in %j with no origin begins in the folder's project, and its note lands there",
  async (directory) => {
    const { send, sessionIn, close } = await folderServer();
    try {
      const folder = {
        "x-uketsugi-machine": asSent("Box"),
        "x-uketsugi-directory": asSent(directory),
      };
      const started = await send({ hook_event_name: "SessionStart" }, folder);
      const context = started.hookSpecificOutput?.additionalContext ?? "";
      expect(context.startsWith(BLOCK_TEXT)).toBe(true);
      expect(context.length).toBeGreaterThan(BLOCK_TEXT.length);
      // The agent's own text for the folder names the same project.
      const key = `file://box${directory}`;
      expect(await sessionIn(key)).not.toBeNull();
      await send({ hook_event_name: "Stop", last_assistant_message: "Did the thing." }, folder);
      expect((await sessionIn(key))?.note?.text).toBe("Did the thing.");
    } finally {
      await close();
    }
  },
);

test("an origin that names a project wins over the folder; one that does not leaves the folder", async () => {
  const { send, sessionIn, close } = await folderServer();
  try {
    const folder = {
      "x-uketsugi-machine": asSent("box"),
      "x-uketsugi-directory": asSent("/srv/api"),
    };
    await send(
      { hook_event_name: "SessionStart" },
      { ...folder, "x-uketsugi-origin": "https://github.com/acme/api.git" },
    );
    expect(await sessionIn("github.com/acme/api")).not.toBeNull();
    expect(await sessionIn("file://box/srv/api")).toBeNull();
    await send(
      { hook_event_name: "SessionStart", session_id: "c-2" },
      { ...folder, "x-uketsugi-origin": "/srv/git/api.git" },
    );
    expect(await sessionIn("file://box/srv/api")).not.toBeNull();
  } finally {
    await close();
  }
});

test("with no machine, no folder's project is made and the session starts with the block alone", async () => {
  const { send, close } = await folderServer();
  try {
    const started = await send(
      { hook_event_name: "SessionStart" },
      { "x-uketsugi-directory": asSent("/srv/api") },
    );
    expect(started.hookSpecificOutput?.additionalContext).toBe(BLOCK_TEXT);
  } finally {
    await close();
  }
});

test("a session in a subgroup repository begins in its project, and no key holds the remote's userinfo", async () => {
  const { send, sessionIn, close, keys } = await folderServer();
  try {
    const folder = {
      "x-uketsugi-machine": asSent("box"),
      "x-uketsugi-directory": asSent("/srv/tideclock"),
    };
    const origin = "https://ci:secret@gitlab.com/orbit-labs/platform/tideclock.git";
    await send({ hook_event_name: "SessionStart" }, { ...folder, "x-uketsugi-origin": origin });
    expect(await sessionIn("gitlab.com/orbit-labs/platform/tideclock")).not.toBeNull();
    expect(await sessionIn("file://box/srv/tideclock")).toBeNull();
    const stop = { hook_event_name: "Stop", last_assistant_message: "Did the thing." };
    await send(stop, { ...folder, "x-uketsugi-origin": origin });
    const stored = await keys();
    expect(stored).toEqual(["gitlab.com/orbit-labs/platform/tideclock"]);
    expect(JSON.stringify(stored)).not.toContain("secret");
  } finally {
    await close();
  }
});

test("a turn is kept only where the script says `true`, the one word it sends for sending each turn", async () => {
  const local = await openLocalPorts({});
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const kept: unknown[] = [];
  const sessions = Object.create(local.ports.store.sessions) as typeof local.ports.store.sessions;
  sessions.addTurn = (...turn) => {
    kept.push(turn[2]);
    return Promise.resolve();
  };
  // A model that serves this person, so that what a hook hands over is kept for it to read.
  const runner = { kind: "stand-in", serves: () => Promise.resolve(true) } as never;
  const server = composeServer({
    ports: { ...local.ports, runner, store: { ...local.ports.store, sessions } },
  });
  try {
    const sendPrompt = async (prompt: string, capture?: string) => {
      const response = await server.fetch(
        new Request("http://127.0.0.1/api/hooks/claude-code", {
          method: "POST",
          headers: {
            host: "127.0.0.1",
            authorization: `Bearer ${TOKEN}`,
            "content-type": "application/json",
            "x-uketsugi-origin": "https://github.com/acme/turns.git",
            ...(capture === undefined ? {} : { "x-uketsugi-capture": capture }),
          },
          body: JSON.stringify({ hook_event_name: "UserPromptSubmit", session_id: "c-9", prompt }),
        }),
      );
      expect(response.status).toBe(200);
    };
    for (const capture of [undefined, "", "false", "yes", "on", "1", "TRUE"])
      await sendPrompt(`dropped ${capture ?? "absent"}`, capture);
    expect(kept).toEqual([]);
    await sendPrompt("kept", "true");
    expect(kept).toMatchObject([{ request: "kept" }]);
  } finally {
    await server.close();
    await local.close();
  }
});

test("what /api/hooks/claude-code sends is filed under Claude Code, the road every installed plugin of it uses", async () => {
  const local = await openLocalPorts({});
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const server = composeServer({ ports: local.ports });
  try {
    const send = (body: object) =>
      server.fetch(
        new Request("http://127.0.0.1/api/hooks/claude-code", {
          method: "POST",
          headers: {
            host: "127.0.0.1",
            authorization: `Bearer ${TOKEN}`,
            "content-type": "application/json",
            "x-uketsugi-origin": "https://github.com/acme/billing-service.git",
          },
          body: JSON.stringify(body),
        }),
      );
    await send({ hook_event_name: "SessionStart", session_id: "c-1" });
    await send({
      hook_event_name: "Stop",
      session_id: "c-1",
      last_assistant_message: "Left off at the retry job.",
    });
    const session = await local.ports.store.sessions.latest(
      local.owner.orgId,
      local.owner.principalId,
      "github.com/acme/billing-service",
    );
    expect(session).toMatchObject({
      clientName: "claude-code",
      conversationId: "c-1",
      note: { text: "Left off at the retry job." },
    });
  } finally {
    await server.close();
    await local.close();
  }
});

test("a Stop that names its session by the display id its results gave leaves the note on that session, whatever id its harness has", async () => {
  const local = await openLocalPorts({});
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const server = composeServer({ ports: local.ports });
  const app = createApp({ ...local.ports, identity: createTokenIdentity(local.ports) });
  const client = { name: "grok-shell-uketsugi", version: null, conversationId: "connection-1" };
  const sessionOf = async (label: string) => {
    const [found] = (
      await local.ports.store.sessions.recent(local.owner.orgId, local.owner.principalId, 50)
    ).filter((session) => session.displayId === label);
    return found;
  };
  const stop = (label: string | null) =>
    server.fetch(
      new Request("http://127.0.0.1/api/hooks/claude-code", {
        method: "POST",
        headers: {
          host: "127.0.0.1",
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
          ...(label === null ? {} : { "x-uketsugi-session": label }),
        },
        body: JSON.stringify({
          hook_event_name: "Stop",
          session_id: "01a2cb64-4303-7ae2-8053-3a71a3fcec86",
          last_assistant_message: "Stopped at the retry test.",
        }),
      }),
    );
  try {
    const result = await app.callTool(
      local.owner,
      "search_facts",
      { project: "github.com/acme/billing-service", query: "retry" },
      client,
    );
    const label = String(result.structuredContent["session"]);
    // The harness's own id is of no help: a note by it lands nowhere.
    expect((await stop(null)).status).toBe(200);
    expect((await sessionOf(label))?.note).toBeNull();
    // A header that is not a display id is no label: the hook is taken as any other, by its own session id.
    for (const odd of ["s-not", "S-1A2B", `${label}0`]) {
      expect((await stop(odd)).status).toBe(200);
      expect((await sessionOf(label))?.note, odd).toBeNull();
    }
    await app.callTool(
      local.owner,
      "search_facts",
      { project: "github.com/acme/billing-service", query: "retry" },
      {
        name: "claude-code",
        version: null,
        conversationId: "01a2cb64-4303-7ae2-8053-3a71a3fcec86",
      },
    );
    expect((await stop(label.toUpperCase())).status).toBe(200);
    const unlabelled = await local.ports.store.sessions.latestIn(
      local.owner.orgId,
      local.owner.principalId,
      "claude-code",
      "01a2cb64-4303-7ae2-8053-3a71a3fcec86",
    );
    expect(unlabelled?.note?.text).toBe("Stopped at the retry test.");
    expect((await sessionOf(label))?.note).toBeNull();
    expect((await stop(label)).status).toBe(200);
    expect((await sessionOf(label))?.note?.text).toBe("Stopped at the retry test.");
  } finally {
    await server.close();
    await local.close();
  }
});

test("a prompt that can be put on no session is answered 200 and reported, and one that is kept is not", async () => {
  const local = await openLocalPorts({});
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const runner = { kind: "stand-in", serves: () => Promise.resolve(true) } as never;
  const reported: unknown[] = [];
  const server = composeServer({
    ports: { ...local.ports, runner },
    onError: (error) => reported.push(error),
  });
  const prompt = async (headers: Record<string, string>, text = "First words") => {
    const response = await server.fetch(
      new Request("http://127.0.0.1/api/hooks/claude-code", {
        method: "POST",
        headers: {
          host: "127.0.0.1",
          authorization: `Bearer ${TOKEN}`,
          "content-type": "application/json",
          "x-uketsugi-capture": "true",
          "x-uketsugi-client": "codex-mcp-client",
          ...headers,
        },
        body: JSON.stringify({
          hook_event_name: "UserPromptSubmit",
          session_id: "c-5",
          prompt: text,
        }),
      }),
    );
    expect(response.status).toBe(200);
  };
  try {
    await prompt({});
    expect(reported).toHaveLength(1);
    expect(String(reported[0])).toMatch(/reached no session/);
    await prompt({
      "x-uketsugi-machine": asSent("box"),
      "x-uketsugi-directory": asSent("/work/x"),
    });
    expect(reported).toHaveLength(1);
    // Only the fault is told: a person whose turns are not read sends no capture header, and an empty prompt is no loss.
    await prompt({ "x-uketsugi-capture": "" });
    await prompt({}, "  ");
    expect(reported).toHaveLength(1);
  } finally {
    await server.close();
    await local.close();
  }
});
