import { SERVER_INSTRUCTIONS } from "@uketsugi/contracts";
import type { Caller, CorePorts } from "@uketsugi/core";
import { expect, test } from "vitest";
import { instructionsFor } from "../src/handshake.ts";
import type { HookArrived } from "../src/hooks.ts";

test("a session still connects, with the usual text, when the person's wishes cannot be read", async () => {
  const broken = new Error("the store is down");
  const ports = {
    store: {
      facts: {
        list: () => Promise.reject(broken),
      },
    },
  } as unknown as CorePorts;
  const arrived = { caller: { principalId: "p" } as Caller, method: "initialize" } as HookArrived;
  const told: unknown[] = [];
  const text = await instructionsFor(ports, arrived, {} as never, (error) => told.push(error));
  expect(text).toBe(SERVER_INSTRUCTIONS);
  expect(told).toEqual([broken]);
});
