/** A publish that failed after the fact was stored, sent again in the same session, still arms the reading of that session. */
import { createApp, createTokenIdentity } from "@uketsugi/core";
import { toolCaller } from "@uketsugi/testkit";
import { expect, test } from "vitest";
import { scripted } from "./digest-world.ts";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

describeUseCases("a publish sent again after a failed arming", (w) => {
  test("arms the session's reading on the second call", async () => {
    let armed = 0;
    let failing = true;
    const jobs = new Proxy(w.store.jobs, {
      get(target, name, receiver) {
        if (name !== "armDigest") return Reflect.get(target, name, receiver) as unknown;
        return (...given: Parameters<typeof target.armDigest>) => {
          if (failing) {
            failing = false;
            return Promise.reject(new Error("the store failed once"));
          }
          armed += 1;
          return target.armDigest(...given);
        };
      },
    });
    const store = new Proxy(w.store, {
      get: (target, name, receiver) =>
        name === "jobs" ? jobs : (Reflect.get(target, name, receiver) as unknown),
    });
    const ports = { ...w.portsWith(w.embedder), runner: scripted({}), store };
    const app = createApp({ ...ports, identity: createTokenIdentity(ports) });
    const call = toolCaller(app, w.owner, CLIENT, "github.com/acme/retry");
    const input = { claim: "The queue retries five times", citations: "src/retry.ts:1" };
    await call("publish_fact", input).catch(() => undefined);
    expect(armed).toBe(0);
    await call("publish_fact", input);
    expect(armed).toBe(1);
  });
});

describeUseCases("a note on a session whose folder could not be kept", (w) => {
  test("leaves no note behind, and the same note sent again is kept with its folder", async () => {
    let failing = true;
    const projects = new Proxy(w.store.projects, {
      get(target, name, receiver) {
        if (name !== "choose") return Reflect.get(target, name, receiver) as unknown;
        return (...given: Parameters<typeof target.choose>) => {
          if (!failing) return target.choose(...given);
          failing = false;
          return Promise.reject(new Error("the store failed once"));
        };
      },
    });
    const store = new Proxy(w.store, {
      get: (target, name, receiver) =>
        name === "projects" ? projects : (Reflect.get(target, name, receiver) as unknown),
    });
    const ports = { ...w.portsWith(w.embedder), store };
    const app = createApp({ ...ports, identity: createTokenIdentity(ports) });
    const folder = "file://jason-mini/work/retry";
    const conversation = { client: CLIENT.name, id: "of-owner", project: folder };
    const noted = async () => {
      const [session] = await w.store.sessions.recent(w.owner.orgId, w.owner.principalId, 5);
      return session?.note?.text ?? null;
    };
    await expect(
      app.noteSession(w.owner, conversation, "I traced the retry path."),
    ).rejects.toThrow("failed once");
    expect(await noted()).toBeNull();
    await app.noteSession(w.owner, conversation, "I traced the retry path.");
    expect(await noted()).toBe("I traced the retry path.");
    expect(
      await w.store.projects.choice(w.owner.orgId, w.owner.principalId, folder),
    ).not.toBeNull();
  });
});
