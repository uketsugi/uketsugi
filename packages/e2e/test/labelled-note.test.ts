/** A hook that knows only the display id its session's results gave (Grok's) leaves its note on that session, and on no other. */
import { createApp, createTokenIdentity } from "@uketsugi/core";
import { expect, test } from "vitest";
import { describeUseCases, PROJECT } from "./use-case-world.ts";

const grok = (connection: string) => ({
  name: "grok-shell-uketsugi",
  version: null,
  conversationId: connection,
});

describeUseCases("a note by the session's display id", (w) => {
  /** A session opened by a call of a Grok connection, and the id its result gave it. */
  async function opened(connection: string): Promise<string> {
    const result = await w.app.callTool(
      w.owner,
      "search_facts",
      { project: PROJECT, query: "anything" },
      grok(connection),
    );
    return String(result.structuredContent["session"]);
  }
  const noteOf = async (connection: string) =>
    (
      await w.store.sessions.latestIn(
        w.owner.orgId,
        w.owner.principalId,
        grok(connection).name,
        connection,
      )
    )?.note?.text ?? null;

  test("goes on the session of that id and on no other of the person's", async () => {
    const first = await opened("conn-a");
    await opened("conn-b");
    const noted = await w.app.noteLabelledSession(w.owner, first, "Stopped at the retry test.");
    expect(noted?.displayId).toBe(first);
    expect(await noteOf("conn-a")).toBe("Stopped at the retry test.");
    expect(await noteOf("conn-b")).toBeNull();
  });

  test("goes nowhere where no session has the id, or the session has closed", async () => {
    expect(await w.app.noteLabelledSession(w.owner, "s-zzzz", "Nobody's.")).toBeNull();
    const label = await opened("conn-c");
    await w.app.endSession(w.owner, {
      client: grok("conn-c").name,
      id: "conn-c",
      project: PROJECT,
    });
    await w.app.noteLabelledSession(w.owner, label, "Too late.");
    expect(await noteOf("conn-c")).not.toBe("Too late.");
  });

  test("goes nowhere where two sessions that have not closed share the id: none is better than one on the wrong session", async () => {
    const label = await opened("conn-d");
    const [one] = await w.store.sessions.recent(w.owner.orgId, w.owner.principalId, 1);
    if (one === undefined) throw new Error("no session");
    // The same four characters on another session of the person's, as two sessions can have.
    const sessions = Object.create(w.store.sessions) as typeof w.store.sessions;
    sessions.recent = () => Promise.resolve([one, { ...one, id: `other-${one.id.slice(-4)}` }]);
    const ports = { ...w.portsWith(null), store: { ...w.store, sessions } };
    const app = createApp({ ...ports, identity: createTokenIdentity(ports) });
    expect(await app.noteLabelledSession(w.owner, label, "Ambiguous.")).toBeNull();
    expect(await noteOf("conn-d")).toBeNull();
  });

  test("a Claude Code plugin's Stop run inside Grok, which names no label, still opens a session of its own and notes it: why that plugin's script skips it there", async () => {
    const label = await opened("conn-e");
    const before = await w.store.sessions.recent(w.owner.orgId, w.owner.principalId, 50);
    const noted = await w.app.noteSession(
      w.owner,
      { client: "claude-code", id: "grok-session-id", project: PROJECT },
      "A second note.",
    );
    const after = await w.store.sessions.recent(w.owner.orgId, w.owner.principalId, 50);
    expect(noted?.clientName).toBe("claude-code");
    expect(after.length).toBe(before.length + 1);
    // Not on the Grok session, which is why a second note would be a stray one.
    expect(await noteOf("conn-e")).toBeNull();
    expect(noted?.displayId).not.toBe(label);
  });
});
