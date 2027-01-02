/**
 * The wish question of a `publish_fact`, as the tool call that carries it goes through: whether to
 * ask, what the person's answer came to, and what the answer to the call says of it.
 */
import { allTold } from "@uketsugi/contracts";
import {
  wishesOf,
  wishFact,
  type Caller,
  type ClientInfo,
  type CorePorts,
  type ToolCallResult,
} from "@uketsugi/core";
import {
  CLIENT_CAPABILITIES_META_KEY,
  inputResponse,
  type ServerContext,
} from "@modelcontextprotocol/server";
import { withNote } from "./result-note.ts";
import { asksPerson, roomOf } from "./harnesses.ts";
import { toldWish } from "./handshake.ts";
import {
  isYes,
  WISH_AGREED,
  WISH_NOT_AGREED,
  WISH_NOT_SET,
  wishQuestion,
  wishRequest,
  type Questions,
} from "./wish-question.ts";

/** What a wish's question and its answer are made with: who the person is, the store and what has been asked. */
interface WishDeps {
  readonly caller: Caller;
  readonly ports: CorePorts;
  readonly questions: Questions;
  readonly onError: (error: unknown) => void;
}
/** What a person's answer to the wish question came to: the question to send, whether the fact is to be marked, or nothing to do. */
export type WishStep =
  { readonly question: ReturnType<typeof wishRequest> } | { readonly mark: boolean } | null;

/**
 * The claim of a `publish_fact` that offers itself as a wish and can be asked about: it rests on
 * the person's words alone, and the client is one seen to show a question and says this call can
 * take one. Null otherwise.
 */
function askableClaim(
  name: string,
  sent: Record<string, unknown>,
  ctx: ServerContext,
  client: ClientInfo,
): string | null {
  const { claim, citations } = sent;
  const told =
    Array.isArray(citations) &&
    citations.length > 0 &&
    citations.every((cite) => (cite as { kind?: unknown } | null)?.kind === "person");
  if (name !== "publish_fact" || sent.wish !== true || !told || typeof claim !== "string")
    return null;
  const envelope: Record<string, unknown> = ctx.mcpReq.envelope ?? {};
  const can = envelope[CLIENT_CAPABILITIES_META_KEY] as { elicitation?: unknown } | undefined;
  return asksPerson(client.name) && can?.elicitation !== undefined ? claim : null;
}

/**
 * The wish question of a `publish_fact` that says it holds a wish: asked only where
 * `askableClaim` allows, the claim can be read whole where it is shown, and the session has not
 * been asked twice. The fact is stored whatever comes of it; it is marked only by the exact answer
 * to a question this server put for this text.
 */
export async function wishOf(
  name: string,
  sent: Record<string, unknown>,
  ctx: ServerContext,
  client: ClientInfo,
  asked: WishDeps,
): Promise<WishStep> {
  const claim = askableClaim(name, sent, ctx, client);
  if (claim === null) return null;
  const what = `${asked.caller.principalId}\n${claim}`;
  const at = asked.ports.clock.now();
  const heard = inputResponse(ctx.mcpReq.inputResponses, "wish");
  if (heard.kind === "elicit") {
    return asked.questions.answer(what, at) ? { mark: isYes(heard) } : null;
  }
  const session = client.conversationId ?? `${asked.caller.principalId}\n${client.name}`;
  const told = (await wishesOf(asked.ports, asked.caller)).map(toldWish);
  const mine = { day: at.toISOString().slice(0, 10), claim };
  const text = wishQuestion(claim, !allTold([mine, ...told], roomOf(client.name)));
  if (text === null) return null;
  return asked.questions.ask(session, what, at) ? { question: wishRequest(text) } : null;
}

/**
 * Marks the fact a call stored as the person's wish, if it is the text they were asked about; the
 * fact stays stored whatever comes of it. Says whether it is now a wish.
 */
async function markStored(
  asked: WishDeps,
  result: ToolCallResult,
  claim: unknown,
): Promise<boolean> {
  const id = result.structuredContent.id;
  if (result.isError || typeof id !== "string" || typeof claim !== "string") return false;
  return wishFact(asked.ports, asked.caller, id, true, claim).then(
    () => true,
    (error) => {
      asked.onError(error);
      return false;
    },
  );
}

/** The answer to a call that asked the person about a wish, with what came of the question: the agent tells the person only what happened. */
function withWishSaid(result: ToolCallResult, wish: string): ToolCallResult {
  if (result.isError) return result;
  return withNote(result, "wish", wish, "\n");
}

/** The answer to a call, with what came of the wish question if its answer arrived with the call: the fact is marked on a yes, and the answer says what the person said. */
export async function wishSaid(
  asked: WishDeps,
  wish: WishStep,
  result: ToolCallResult,
  claim: unknown,
): Promise<ToolCallResult> {
  if (wish === null || !("mark" in wish)) return result;
  if (!wish.mark) return withWishSaid(result, WISH_NOT_AGREED);
  return withWishSaid(
    result,
    (await markStored(asked, result, claim)) ? WISH_AGREED : WISH_NOT_SET,
  );
}
