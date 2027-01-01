/** A publish that was stored is never answered as refused because the server began to stop before the brief behind it was read. */
import { createApp, createTokenIdentity, ServerStopping, type Store } from "@uketsugi/core";
import { expect, test, vi } from "vitest";
import { CLIENT, describeUseCases } from "./use-case-world.ts";

/** The store as it is once a stop has begun: each use after the unit is refused. */
function stoppingAfterUnit(store: Store): Store {
  let stopped = false;
  const refusing = <T extends object>(repo: T): T =>
    new Proxy(repo, {
      get(target, name, receiver) {
        const member: unknown = Reflect.get(target, name, receiver);
        if (typeof member !== "function") return member;
        return (...given: unknown[]) =>
          stopped
            ? Promise.reject(new ServerStopping())
            : (member as (...args: unknown[]) => unknown).apply(target, given);
      },
    });
  return new Proxy(store, {
    get(target, name, receiver) {
      const member: unknown = Reflect.get(target, name, receiver);
      if (name === "unit")
        return async (...given: Parameters<Store["unit"]>) => {
          const result = await target.unit(...given);
          stopped = true;
          return result;
        };
      return typeof member === "object" && member !== null ? refusing(member) : member;
    },
  });
}

describeUseCases("a first publish whose brief comes after the stop began", (w) => {
  test("is answered with what it stored, and the stop is not logged as a fault", async () => {
    const onError = vi.fn();
    const store = stoppingAfterUnit(w.store);
    const ports = { ...w.portsWith(w.embedder), store };
    const app = createApp({ ...ports, identity: createTokenIdentity(ports) }, { onError });

    const answered = await app.callTool(
      w.owner,
      "publish_fact",
      {
        project: "github.com/acme/stopping",
        claim: "The queue retries five times",
        citations: "src/retry.ts:1",
      },
      CLIENT,
    );

    expect(answered.isError).toBe(false);
    expect(onError).not.toHaveBeenCalled();
  });
});
