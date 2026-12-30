/**
 * `GET /api/messages`: what an edition says to the person asking, nothing where it has no word to
 * say, and a page that stands where the edition cannot read its messages.
 */
import { type MessageList } from "@uketsugi/contracts";
import { acceptToken } from "@uketsugi/core";
import { afterEach, expect, test } from "vitest";
import { composeServer, openLocalPorts, type Edition } from "../src/index.ts";
import { HARNESS_REFUSALS } from "../src/errors.ts";

const TOKEN = "ukt_test_token_for_messages";
const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const close of closing.splice(0).reverse()) await close();
});

const NOTE: MessageList = [
  { id: "payment-late", weight: "act", line: "A line.", link: { says: "See", to: "/plan" } },
];

async function asked(messages: Edition["messages"], errors: unknown[] = []) {
  const local = await openLocalPorts({ requireToken: true });
  closing.push(() => local.close());
  await acceptToken(local.ports, local.owner, TOKEN, "test");
  const server = composeServer({
    ports: local.ports,
    edition: { name: "e", refusals: HARNESS_REFUSALS, ...(messages ? { messages } : {}) },
    onError: (error) => errors.push(error),
  });
  closing.push(() => server.close());
  const ask = (authorization?: string) =>
    server.fetch(
      new Request("http://127.0.0.1/api/messages", {
        headers: {
          host: "127.0.0.1",
          origin: "http://127.0.0.1",
          ...(authorization === undefined ? {} : { authorization }),
        },
      }),
    );
  return { ask, owner: local.owner };
}

test("an edition with no messages answers an empty list, and nobody unknown is answered", async () => {
  const { ask } = await asked(undefined);
  const reply = await ask(`Bearer ${TOKEN}`);
  expect(reply.status).toBe(200);
  expect(await reply.json()).toEqual([]);
  expect((await ask()).status).toBeGreaterThanOrEqual(401);
});

test("an edition's messages are asked of the caller and given as they are", async () => {
  const callers: string[] = [];
  const { ask, owner } = await asked({
    shown: (caller) => {
      callers.push(caller.principalId);
      return Promise.resolve(NOTE);
    },
  });
  expect(await (await ask(`Bearer ${TOKEN}`)).json()).toEqual(NOTE);
  expect(callers).toEqual([owner.principalId]);
});

test("a message that cannot be read is logged and the answer is an empty list", async () => {
  const errors: unknown[] = [];
  const { ask } = await asked({ shown: () => Promise.reject(new Error("no table")) }, errors);
  const reply = await ask(`Bearer ${TOKEN}`);
  expect(reply.status).toBe(200);
  expect(await reply.json()).toEqual([]);
  expect(errors).toHaveLength(1);
});
