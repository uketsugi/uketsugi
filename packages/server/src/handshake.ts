/**
 * What the server says of itself at `initialize` and `server/discover`: its usual text and, where
 * the person has marked wishes for all their work, those words as far as the harness's room goes.
 */
import { instructionsWith, SERVER_INSTRUCTIONS, type Wish } from "@uketsugi/contracts";
import { wishesOf, type CorePorts, type Fact } from "@uketsugi/core";
import type { McpRequestContext } from "@modelcontextprotocol/server";
import { roomOf } from "./harnesses.ts";
import type { HookArrived } from "./hooks.ts";

/** A wish as the handshake tells it: the day it was stored and its claim. */
export function toldWish(fact: Fact): Wish {
  return { day: fact.createdAt.toISOString().slice(0, 10), claim: fact.claim ?? "" };
}

/**
 * The text for this caller's harness. Any request but the start of a session is answered the usual
 * text, which it never sends on, and so is one whose wishes cannot be read.
 */
export async function instructionsFor(
  ports: CorePorts,
  arrived: HookArrived,
  ctx: McpRequestContext,
  onError: (error: unknown) => void,
): Promise<string> {
  const starts = arrived.method === "initialize" || arrived.method === "server/discover";
  if (!starts) return SERVER_INSTRUCTIONS;
  const wishes = await wishesOf(ports, arrived.caller).catch((error: unknown) => {
    onError(error);
    return [];
  });
  const product = (ctx.requestInfo?.headers.get("user-agent") ?? "").split(/[/\s]/)[0] ?? "";
  return instructionsWith(wishes.map(toldWish), roomOf(product));
}
