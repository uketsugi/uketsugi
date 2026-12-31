/**
 * The routes of a person's own data: the download of everything they wrote, what deleting the
 * account takes, and the deletion itself, which only an edition that offers it has and only a
 * signed-in person, not an agent's token, may do.
 */
import { API_CSRF_HEADER, DELETE_ACCOUNT_WORDS, LOCAL_BACKUPS } from "@uketsugi/contracts";
import type { CapabilityDescriptor, MyData } from "@uketsugi/contracts";
import { closedAfterEach } from "@uketsugi/testkit";
import { describe, expect, test } from "vitest";
import { ownerServer } from "./support/signed-in.ts";

const TOKEN = "ukt_test_token_for_personal_data";
const BACKUPS = "Backups are kept thirty days.";
const closing = closedAfterEach();

const opened = (offered: boolean) =>
  ownerServer(closing, TOKEN, offered ? { personalData: { backups: BACKUPS } } : {});

const asPerson = (cookie: string, csrf: string, body?: unknown): RequestInit => ({
  method: "DELETE",
  headers: { cookie, [API_CSRF_HEADER]: csrf, "content-type": "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

describe("the account's routes", () => {
  test("an edition whose people can join a team says they can leave a group, and no other", async () => {
    const hosted = await ownerServer(closing, TOKEN, {
      joinLink: (code: string) => `https://example.test/join/${code}`,
    });
    const said = (await (await hosted.ask("/api/capabilities")).json()) as CapabilityDescriptor;
    expect(said.data.leave_group).toBe(true);
    const open = await opened(false);
    const local = (await (await open.ask("/api/capabilities")).json()) as CapabilityDescriptor;
    expect(local.data.leave_group).toBe(false);
  });

  test("an edition that offers deletion says so, with its words on backups; the open one does not, and has no such route", async () => {
    const offered = await opened(true);
    const said = (await (await offered.ask("/api/capabilities")).json()) as CapabilityDescriptor;
    expect(said.data).toEqual({ delete_account: true, leave_group: false, backups: BACKUPS });
    const open = await opened(false);
    const local = (await (await open.ask("/api/capabilities")).json()) as CapabilityDescriptor;
    expect(local.data).toEqual({
      delete_account: false,
      leave_group: false,
      backups: LOCAL_BACKUPS,
    });
    const refused = await open.ask(
      "/api/account",
      asPerson(open.cookie, open.csrf, { confirm: DELETE_ACCOUNT_WORDS }),
    );
    expect(refused.status).toBe(404);
  });

  test("only a signed-in person deletes the account, who must send the token's CSRF header and type the words that delete it", async () => {
    const { ask, cookie, csrf } = await opened(true);
    const named = { confirm: DELETE_ACCOUNT_WORDS };
    const byToken = await ask("/api/account", {
      method: "DELETE",
      headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify(named),
    });
    expect(byToken.status).toBe(403);
    const noCsrf = await ask("/api/account", {
      method: "DELETE",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify(named),
    });
    expect(noCsrf.status).toBe(403);
    const wrong = await ask("/api/account", asPerson(cookie, csrf, { confirm: "somebody else" }));
    expect(wrong.status).toBe(422);
    const done = await ask("/api/account", asPerson(cookie, csrf, named));
    expect(done.status).toBe(200);
    expect(await done.json()).toMatchObject({ facts: 0, tasks: 0 });
    // The session that did it ends with the account.
    expect((await ask("/api/session", { headers: { cookie } })).status).toBe(401);
  });

  test("everything a person wrote is downloaded as JSON or as Markdown, by a token or a session", async () => {
    const { ask } = await opened(true);
    const headers = { authorization: `Bearer ${TOKEN}` };
    const json = await ask("/api/export/mine", { headers });
    expect(json.headers.get("content-disposition")).toContain("uketsugi-export.json");
    expect(((await json.json()) as MyData).version).toBe(1);
    const text = await ask("/api/export/mine?format=markdown", { headers });
    expect(text.headers.get("content-type")).toContain("text/markdown");
    expect(await text.text()).toContain("Everything of yours in uketsugi");
    expect((await ask("/api/export/mine?format=xml", { headers })).status).toBe(422);
    expect((await ask("/api/account/contents", { headers })).status).toBe(200);
  });
});
