/**
 * `/mcp`: Streamable HTTP through the MCP SDK, stateless. Each request gets a fresh low-level
 * server for its caller, so nothing is kept between requests and both protocol revisions are
 * answered by the same handlers. Tool arguments reach core unvalidated: a fault in them is a tool
 * result with the product's error shape, never an SDK error. The two commands, `activate` and
 * `setup`, are MCP prompts without arguments: each returns its text as one message from the person.
 * `setup` names the instruction file of the harness that asks for it.
 */
import {
  CONTRACT_VERSION,
  oneLine,
  PROMPT_DESCRIPTIONS,
  promptText,
  allTold,
  SERVER_NAME,
  TOOLS,
  type ClaudeCodeHook,
  type ClaudeCodeHookOutput,
  type ConnectInfo,
  type PromptName,
  type ToolName,
} from "@uketsugi/contracts";
import {
  failedResult,
  ToolFailure,
  UnknownToolError,
  wishesOf,
  wishFact,
  validateRequest,
  writesOf,
  type App,
  type Caller,
  type ClientInfo,
  type CorePorts,
  type ToolCallResult,
} from "@uketsugi/core";
import {
  CLIENT_CAPABILITIES_META_KEY,
  CLIENT_INFO_META_KEY,
  createMcpHandler,
  inputResponse,
  ProtocolError,
  ProtocolErrorCode,
  Server,
  type McpHttpHandler,
  type ServerContext,
} from "@modelcontextprotocol/server";
import type { Edition } from "./compose.ts";
import {
  blockOf,
  CONVERSATION_ID_KEYS,
  harnessOfClient,
  HOOK_TOOL,
  instructionFileOf,
  toolUseOf,
} from "./connect.ts";
import { pluginOffer } from "./connect-answer.ts";
import { CLAUDE_CODE_TELLING, FIRST_ANSWER_PATIENCE_MS, isAttended } from "./telling.ts";
import { asksPerson, roomOf } from "./harnesses.ts";
import { instructionsFor, toldWish } from "./handshake.ts";
import {
  createQuestions,
  isYes,
  wishQuestion,
  wishRequest,
  type Questions,
} from "./wish-question.ts";
import { createConnections, type Connections } from "./connections.ts";
import { answerHook, turnedAway, type HookArrived, type HookDeps } from "./hooks.ts";
import type { Metering } from "./metering.ts";
import type { ToolUses } from "./tool-uses.ts";

/** A client's word about itself, on one line of printable text and bounded: it becomes part of a session's key, and an operator's terminal shows it. */
function textOf(value: unknown, max = 120): string | null {
  const text = typeof value === "string" ? oneLine(value.slice(0, max)) : "";
  return text === "" ? null : text;
}

/**
 * What the client says of itself. The newer revision names the client on every request; the older
 * one only at `initialize`, which a stateless server has not kept, so the first product of the
 * User-Agent stands in for it.
 */
function saidBy(server: Server, ctx: ServerContext): ClientInfo {
  const envelope: Record<string, unknown> = ctx.mcpReq.envelope ?? {};
  const sent = envelope[CLIENT_INFO_META_KEY] as { name?: unknown; version?: unknown } | undefined;
  const named = sent ?? server.getClientVersion();
  const [product, productVersion] = (ctx.http?.req?.headers.get("user-agent") ?? "").split(/[/\s]/);
  const meta: Record<string, unknown> = ctx.mcpReq._meta ?? {};
  const conversationId = CONVERSATION_ID_KEYS.map((key) => textOf(meta[key])).find(
    (id) => id !== null,
  );
  return {
    name: textOf(named?.name) ?? textOf(product) ?? "unknown",
    version: textOf(named?.version) ?? (named === undefined ? textOf(productVersion) : null),
    conversationId: conversationId ?? null,
  };
}

/** What every request is read with: who sent it, and what tells which conversation it belongs to. */
interface Asked {
  readonly caller: Caller;
  readonly connections: Connections;
  readonly toolUses: ToolUses;
  readonly metering: Metering | undefined;
  readonly onError: (error: unknown) => void;
  /** What a hook sent as a call of `HOOK_TOOL` is answered with, and what arrived of its request. */
  readonly hooks: HookDeps;
  readonly arrived: HookArrived;
  readonly ports: CorePorts;
  readonly questions: Questions;
  /** What the server says of connecting a harness from where this request came. */
  readonly connect: () => Promise<ConnectInfo>;
}

/** A client, and whether a hook of ours has said which conversation its call belongs to: that hook tells the person at the end of the turn. */
type Heard = ClientInfo & { readonly hooked?: true };

/**
 * The client of a request, with the conversation the request belongs to: the client's own id
 * where it sends one; else, for a tool call, the conversation its harness's hook said the call
 * belongs to (`tool-uses.ts`), under the name the hook's sessions are keyed by; else the
 * connection the request came on. Every request is read with this, the lists a client opens with
 * among them, since a connection is known from its beginning. `call` is given for a tool call:
 * its arguments, which name its project.
 */
function clientOf(
  server: Server,
  ctx: ServerContext,
  { caller, connections, toolUses }: Asked,
  call?: Record<string, unknown>,
): Heard {
  const said = saidBy(server, ctx);
  if (said.conversationId !== null) return said;
  const project = call?.["project"];
  const connection = connections.of({
    person: caller.principalId,
    client: said.name,
    number: ctx.mcpReq.id,
    call: call !== undefined,
    project: typeof project === "string" ? project : null,
  });
  const toolUse = call === undefined ? undefined : toolUseOf(said.name, ctx.mcpReq._meta ?? {});
  const told = toolUse === undefined ? null : toolUses.of(caller.principalId, toolUse, connection);
  if (told === null) return { ...said, conversationId: connection };
  return {
    ...said,
    name: told.client,
    conversationId: told.conversation,
    ...(told.tells === true ? { hooked: true as const } : {}),
  };
}

function isToolName(name: string): name is ToolName {
  return TOOLS.some((tool) => tool.name === name);
}

/** What metering is asked of a call to a tool the contract holds, bound to the call; none where there is no metering. */
function meteredCall(asked: Asked, name: string, client: ClientInfo) {
  const { metering, caller } = asked;
  if (metering === undefined || !isToolName(name)) return null;
  const call = { tool: name, writes: writesOf(name), client };
  return {
    before: () => metering.before(caller, call),
    after: (result: ToolCallResult) => metering.after(caller, call, result),
  };
}

function isPromptName(name: string): name is PromptName {
  return Object.hasOwn(PROMPT_DESCRIPTIONS, name);
}

/** The two commands, offered the same to every caller. */
function servePrompts(server: Server, asked: Asked): void {
  server.setRequestHandler("prompts/list", (_request, ctx) => {
    clientOf(server, ctx, asked);
    return {
      prompts: Object.entries(PROMPT_DESCRIPTIONS).map(([name, description]) => ({
        name,
        description,
      })),
    };
  });
  server.setRequestHandler("prompts/get", async (request, ctx) => {
    const { name } = request.params;
    if (!isPromptName(name)) {
      throw new ProtocolError(ProtocolErrorCode.InvalidParams, `Unknown prompt: ${name}`);
    }
    const client = clientOf(server, ctx, asked).name;
    const said = promptText(name, instructionFileOf(client), blockOf(asked.hooks.edition));
    const text = name === "setup" ? said + pluginOffer(await asked.connect(), client) : said;
    return {
      description: PROMPT_DESCRIPTIONS[name],
      messages: [{ role: "user" as const, content: { type: "text" as const, text } }],
    };
  });
}

/**
 * A hook of the plugin's, which a harness's plugin sends as a call of `HOOK_TOOL` over the connection it
 * signed in. It is answered as a hook of `/api/hooks/claude-code` is, and never with an error for a
 * limit: the harness goes on and its person sees none. A hook that is not what the route takes
 * is the one thing told as a failure.
 */
async function hookCall(
  asked: Asked,
  ctx: ServerContext,
  client: string,
  args: Record<string, unknown>,
): Promise<Partial<ToolCallResult> & Pick<ToolCallResult, "content" | "isError">> {
  const { hooks, arrived } = asked;
  const said = (output: object) => ({
    content: [{ type: "text" as const, text: JSON.stringify(output) }],
    isError: false,
  });
  let hook: ClaudeCodeHook;
  try {
    hook = validateRequest("ClaudeCodeHook", "body", args);
  } catch (error) {
    if (error instanceof ToolFailure) return failedResult(error);
    throw error;
  }
  // The hook names no folder: the session is the one the agent's calls opened.
  const sent = {
    origin: undefined,
    machine: undefined,
    directory: undefined,
    capture: false,
    tells: true as const,
  };
  let answer: ClaudeCodeHookOutput;
  try {
    answer = await answerHook(hooks, arrived, client, hook, sent);
  } catch (error) {
    if (!(error instanceof ToolFailure)) throw error;
    answer = turnedAway(blockOf(hooks.edition), hook, error);
  }
  // Last, when the reply is otherwise ready: a hook that was turned away tells as well. One second
  // of the harness's wait is left for the way back.
  const waits = CLAUDE_CODE_TELLING.hookWaitsSeconds * 1000 - 1000;
  const told = hook.hook_event_name === "Stop" ? await tellingOf(asked, ctx, client, waits) : null;
  return said(told === null ? answer : { ...answer, systemMessage: told.you });
}

/**
 * What the edition has to tell this person, asked last, and never waited for past `patience`
 * milliseconds: after that the answer goes without it, and the edition is told that the harness
 * has gone (`Listener.gone`), so that what it was about to say is not marked as said and is said to
 * a later answer. A message that cannot be read fails nothing. The request's own signal says a
 * client has hung up; a client of the older protocol gives up without hanging up, and a hook's
 * patience is what is left of the time it waits.
 */
async function tellingOf(
  { caller, hooks, onError }: Asked,
  ctx: ServerContext,
  client: string,
  patience: number,
) {
  const request = ctx.http?.req;
  const tell = hooks.edition.messages?.tell;
  if (request === undefined || tell === undefined) return null;
  let gaveUp = patience <= 0;
  const to = {
    attended: isAttended(harnessOfClient(client)?.telling, request.headers.get("user-agent")),
    gone: () => gaveUp || request.signal.aborted,
  };
  const told = tell(caller, to).catch(onError);
  let timer: NodeJS.Timeout | undefined;
  const tired = new Promise<undefined>((done) => {
    timer = setTimeout(
      () => {
        gaveUp = true;
        done(undefined);
      },
      Math.max(0, patience),
    );
  });
  try {
    return (await Promise.race([told, tired])) ?? null;
  } finally {
    clearTimeout(timer);
  }
}

/** A session's first answer, which carries its brief, with what the service has to say to its person where no hook of ours will say it at the turn's end. */
async function withNotice(
  asked: Asked,
  ctx: ServerContext,
  client: Heard,
  result: ToolCallResult,
): Promise<ToolCallResult> {
  const first = result.structuredContent["brief"] !== undefined;
  const told =
    first && client.hooked !== true
      ? await tellingOf(asked, ctx, client.name, FIRST_ANSWER_PATIENCE_MS)
      : null;
  if (told === null) return result;
  return {
    ...result,
    structuredContent: { ...result.structuredContent, service_notice: told.they },
    content: result.content.map((part) => ({ ...part, text: `${part.text}\n\n${told.they}` })),
  };
}

/** What a person's answer to the wish question came to: the question to send, whether the fact is to be marked, or nothing to do. */
type WishStep =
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
  client: Heard,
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
async function wishOf(
  name: string,
  sent: Record<string, unknown>,
  ctx: ServerContext,
  client: Heard,
  asked: Asked,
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

/** Marks the fact a call stored as the person's wish, if it is the text they were asked about; the fact stays stored whatever comes of it. */
async function markStored(asked: Asked, result: ToolCallResult, claim: unknown): Promise<void> {
  const id = result.structuredContent.id;
  if (result.isError || typeof id !== "string" || typeof claim !== "string") return;
  await wishFact(asked.ports, asked.caller, id, true, claim).catch(asked.onError);
}

function serverFor(app: App, asked: Asked, instructions: string): Server {
  const server = new Server(
    { name: SERVER_NAME, version: CONTRACT_VERSION },
    { capabilities: { tools: {}, prompts: {} }, instructions },
  );
  servePrompts(server, asked);
  server.setRequestHandler("tools/list", (_request, ctx) => {
    clientOf(server, ctx, asked);
    return {
      tools: app.tools.map((tool) => ({
        ...tool,
        inputSchema: { type: "object" as const, ...tool.inputSchema },
      })),
    };
  });
  server.setRequestHandler("tools/call", async (request, ctx) => {
    const { name, arguments: args } = request.params;
    if (name === HOOK_TOOL) return hookCall(asked, ctx, saidBy(server, ctx).name, args ?? {});
    try {
      const sent = args ?? {};
      const client = clientOf(server, ctx, asked, sent);
      const wish = await wishOf(name, sent, ctx, client, asked);
      if (wish !== null && "question" in wish) return wish.question;
      const metered = meteredCall(asked, name, client);
      const refused = (await metered?.before()) ?? null;
      const result =
        refused === null
          ? await app.callTool(asked.caller, name, sent, client)
          : failedResult(refused);
      if (refused === null) await metered?.after(result).catch(asked.onError);
      if (wish?.mark === true) await markStored(asked, result, sent.claim);
      const given = await withNotice(asked, ctx, client, result);
      return {
        content: given.content,
        structuredContent: given.structuredContent,
        isError: given.isError,
      };
    } catch (error) {
      if (error instanceof UnknownToolError) {
        throw new ProtocolError(ProtocolErrorCode.InvalidParams, error.message);
      }
      throw error;
    }
  });
  return server;
}

/** What goes with a request through the SDK, to the server built for it. */
type Extra = Record<string, unknown> & Pick<Asked, "arrived" | "connect">;

/** The MCP handler: `fetch(request, caller, refused)` serves one request for an authenticated caller, which the edition's count may have turned away (`refused`: told only to a hook). */
export interface McpEndpoint {
  fetch(
    request: Request,
    caller: Caller,
    refused: ToolFailure | undefined,
    method: string | undefined,
    connect: Asked["connect"],
  ): Promise<Response>;
  close(): Promise<void>;
}

export function createMcpEndpoint(
  app: App,
  ports: CorePorts,
  toolUses: ToolUses,
  onError: (error: unknown) => void,
  edition: Edition,
): McpEndpoint {
  const connections = createConnections(ports);
  const hooks = { app, edition, toolUses, onError };
  const questions = createQuestions();
  const handler: McpHttpHandler = createMcpHandler(
    async (ctx) => {
      const extra = ctx.authInfo?.extra as Extra | undefined;
      if (extra === undefined)
        throw new Error("an MCP server was built for an unauthenticated request");
      const { arrived, connect } = extra;
      const { caller } = arrived;
      const { metering } = edition;
      const instructions = await instructionsFor(ports, arrived, ctx, onError);
      return serverFor(
        app,
        {
          caller,
          connections,
          toolUses,
          metering,
          onError,
          hooks,
          arrived,
          ports,
          questions,
          connect,
        },
        instructions,
      );
    },
    { legacy: "stateless", onerror: onError },
  );
  return {
    fetch: (request, caller, refused, method, connect) => {
      const bytes = Number(request.headers.get("content-length") ?? Infinity);
      const arrived = { caller, refused, bytes, at: performance.now(), method };
      const extra: Extra = { arrived, connect };
      return handler.fetch(request, {
        authInfo: { token: "", clientId: caller.principalId, scopes: [], extra },
      });
    },
    close: () => handler.close(),
  };
}
