/**
 * What Claude Code's hooks are answered. Claude Code runs a hook at points of a session and hands
 * it what it knows as JSON; the plugin's one script (`plugins/claude-code/hooks/to-server.sh`)
 * sends that on as it came, and what is answered here is the hook's output, in Claude Code's own
 * shape. So everything the plugin does is decided on the server, and the script holds no rule.
 *
 * - `SessionStart`: the conversation's session begins in the project the script names, and the
 *   answer is what the session starts from: the block, then its brief. Claude Code puts that in
 *   front of the agent before the first prompt, and again after a compaction or a resume.
 * - `PreToolUse`, before each call of one of the server's tools: which conversation the call
 *   belongs to, by the call's own id (`tool-uses.ts`).
 * - `UserPromptSubmit`, as a turn begins: what the person asked. The script sends this event only
 *   where the person turned on sending each turn, and says so in a header with everything it sends.
 * - `Stop`, as each turn ends: the agent's last message, as the session's note, and, where each
 *   turn is sent, as the turn's answer. Where the script names the session by its display id
 *   (`SESSION_HEADER`, Grok's), the note, and the turn's request and answer, go on that session.
 * - `SessionEnd`: that note is the session's last word.
 *
 * A server its harnesses sign in to has no token for a script to send: its plugin's hooks call the
 * tool `hook` over the connection the harness signed in (`HOOK_TOOL`, answered in `mcp.ts` by
 * `answerHook`, which is also what the route above uses). They name no folder: the session is the one
 * the agent's calls opened.
 *
 * A turn is kept only for a language model that reads the person's sessions (`keepTurn`): on a
 * server with none, a prompt that arrives is dropped where it lands.
 *
 * The project is this session's own word on where it is: the origin remote of the directory it
 * started in, which the script reads and sends in a header, since it cannot write into JSON. A
 * directory with no origin that names a project is a project of its own: the script sends the
 * machine's name and the directory, and `hookProject` makes the project's name of them.
 */
import type { ClaudeCodeHook, ClaudeCodeHookOutput } from "@uketsugi/contracts";
import { hookProject, ToolFailure, type App, type Caller, type TurnSide } from "@uketsugi/core";
import type { Context } from "hono";
import type { AuthEnv } from "./auth.ts";
import { blockOf, CLAUDE_CODE } from "./connect.ts";
import type { Edition } from "./compose.ts";
import { harnessOfClient } from "./harnesses.ts";
import type { ToolUses } from "./tool-uses.ts";

/** The header the script names the session's project in: the directory's origin remote. */
export const ORIGIN_HEADER = "x-uketsugi-origin";
/**
 * The headers the script names the folder in: this machine's name (`uname -n`) and the directory
 * the session started in. Each is sent with every byte as `%xx`, which is how any directory,
 * newlines and non-ASCII characters included, travels in a header and in curl's settings.
 */
export const MACHINE_HEADER = "x-uketsugi-machine";
export const DIRECTORY_HEADER = "x-uketsugi-directory";
/**
 * The header the script says in that its person turned on sending each turn: `true` where the
 * plugin's `capture` option was on, as the script reads it, and empty or absent where not. The
 * script decides how the option is spelled; this is the only word it sends.
 */
export const CAPTURE_HEADER = "x-uketsugi-capture";

/**
 * The header a harness's script names its session in where the harness's own id says nothing to the
 * server: the display id (`s-7f2c`) that the session's own results gave, which the script reads out of
 * the session's transcript. Grok's calls carry no id of their conversation, so only this ties its
 * hook to the session its calls opened. Sent with a `Stop`, it puts the note on that session.
 */
export const SESSION_HEADER = "x-uketsugi-session";
const SESSION_LABEL = /^s-[0-9a-f]{4}$/;

/**
 * The header a harness's script names itself in where its hooks are sent over this route but are
 * not Claude Code's (Codex's): its MCP client's name, which keys its sessions. Only the name of a
 * harness the server knows is taken; any other is Claude Code's.
 */
export const CLIENT_HEADER = "x-uketsugi-client";

/**
 * The header a session's start is answered with, `true` where a model reads this person's
 * sessions. The script sends what its person types only where it says so, and only in a session
 * that began after the server did: a server with no model is sent no turn.
 */
export const READING_HEADER = "X-Uketsugi-Reading";

/** What the script sent beside the hook's own input. */
export interface HookHeaders {
  readonly origin: string | undefined;
  /** The machine and directory as the headers hold them, percent-encoded. */
  readonly machine: string | undefined;
  readonly directory: string | undefined;
  /** Whether the person turned on sending each turn's request and final answer. */
  readonly capture: boolean;
  /** The session's display id, where the script read it out of the transcript. */
  readonly session?: string;
  /** Set by the road whose `Stop` also tells the person (`hook` over `/mcp`): the route a token plugin uses does not. */
  readonly tells?: true;
}

export interface HookDeps {
  readonly app: App;
  readonly edition: Edition;
  readonly toolUses: ToolUses;
  /** Told of an error no caller could act on. */
  readonly onError: (error: unknown) => void;
}

/** What a header sent by the script says, or undefined where it is not what the script sends. */
function decoded(value: string | undefined): string | undefined {
  try {
    return value === undefined ? undefined : decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

/**
 * Answers one hook, for the person its token belongs to. `client` is the name the harness's MCP
 * client gives on a call: what its sessions are keyed by, so that the hook lands on the session
 * the conversation's calls opened.
 */
export async function answerHookOf(
  { app, edition, toolUses, onError }: HookDeps,
  caller: Caller,
  client: string,
  hook: ClaudeCodeHook,
  { origin, machine, directory, capture, tells, session }: HookHeaders,
): Promise<ClaudeCodeHookOutput> {
  const project = hookProject(origin, decoded(machine), decoded(directory));
  const conversation = { client, id: hook.session_id, project };
  /** A turn's side goes on the session its hook names: by its harness's id, or by the display id where that is all it has. */
  const keep = (side: TurnSide) =>
    session === undefined
      ? app.keepTurn(caller, conversation, side)
      : app.keepLabelledTurn(caller, session, side);
  /** A prompt that can be put nowhere is answered 200 all the same; this keeps the next such fault from being silent. */
  const keepPrompt = async (prompt: string) => {
    if ((await keep({ request: prompt })) || prompt.trim() === "") return;
    onError(
      new Error(
        `A prompt of ${client} reached no session, and was dropped: the hook named no project, or the conversation's session is over.`,
      ),
    );
  };
  switch (hook.hook_event_name) {
    case "SessionStart": {
      const started = { name: client, version: null, conversationId: hook.session_id };
      // The block is what has the agent use memory at all: a brief that cannot be made is
      // reported and left out, and the session starts with the block alone.
      const brief = await app.beginSession(caller, started, project).catch((error: unknown) => {
        // A limit the edition holds the session to is told as its refusal is, not as an error.
        if (error instanceof ToolFailure) return error.toText();
        onError(error);
        return null;
      });
      const block = blockOf(edition);
      const context = brief === null ? block : `${block}\n${brief}`;
      return { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: context } };
    }
    case "PreToolUse":
      if (hook.tool_use_id !== undefined) {
        const word = {
          client,
          conversation: hook.session_id,
          ...(tells === undefined ? {} : { tells }),
        };
        toolUses.expect(caller.principalId, hook.tool_use_id, word);
      }
      return {};
    case "UserPromptSubmit":
      if (capture && hook.prompt !== undefined) await keepPrompt(hook.prompt);
      return {};
    case "Stop":
      if (hook.last_assistant_message !== undefined) {
        const answer = hook.last_assistant_message;
        if (session === undefined) await app.noteSession(caller, conversation, answer);
        else await app.noteLabelledSession(caller, session, answer);
        if (capture) await keep({ answer });
      }
      return {};
    case "SessionEnd":
      await app.endSession(caller, conversation);
      return {};
    default:
      return {};
  }
}

/**
 * What a hook is answered when the edition will not take it now (`Metering`): the harness goes on
 * and its person sees no error. A session that starts is told, once, in the block's place, why
 * memory is not working for it; every other hook is answered with nothing.
 */
export function turnedAway(
  block: string,
  hook: ClaudeCodeHook,
  refusal: ToolFailure,
): ClaudeCodeHookOutput {
  if (hook.hook_event_name !== "SessionStart") return {};
  const why = refusal.toText();
  return {
    hookSpecificOutput: {
      hookEventName: "SessionStart",
      additionalContext: `${block}\n${why}`,
    },
  };
}

/** The largest closing note taken although the person's requests are being turned away. */
const CLOSING_TAKEN_BYTES = 8 * 1024;

/** What arrived of one hook request, by whatever road: who sent it, what the count said of it, and how large it was. */
export interface HookArrived {
  readonly caller: Caller;
  /** What the edition's count said of the request: the hook is then answered in `turnedAway`'s words. */
  readonly refused: ToolFailure | undefined;
  /** What the request sent, in bytes; infinite where nothing says. */
  readonly bytes: number;
  /** When it arrived, by `performance.now()`. */
  readonly at: number;
  /** The JSON-RPC method the request holds, where it holds one that can be read. */
  readonly method?: string;
}

/**
 * One hook of the harness whose client is named `client`: what the edition's count said of it (it
 * is turned away, as the harness is told in `turnedAway`), or what the hook is answered.
 */
export async function answerHook(
  deps: HookDeps,
  { caller, refused, bytes }: HookArrived,
  client: string,
  hook: ClaudeCodeHook,
  sent: HookHeaders,
): Promise<ClaudeCodeHookOutput> {
  // What a session ends with is what the next session starts from: a small note turned away by the
  // count is taken from the edition's allowance for such notes, if it has one (`Metering.closing`).
  const closing = hook.hook_event_name === "Stop" || hook.hook_event_name === "SessionEnd";
  const metering = deps.edition.metering;
  const slowed =
    closing && bytes <= CLOSING_TAKEN_BYTES && refused !== undefined
      ? await metering?.closing?.(caller)
      : refused;
  const refusal = slowed ?? (await metering?.held?.(caller, hook.hook_event_name)) ?? null;
  if (refusal !== null) return turnedAway(blockOf(deps.edition), hook, refusal);
  return answerHookOf(deps, caller, client, hook, sent);
}

/**
 * One request of `/api/hooks/claude-code`, whose headers name the session's folder. The route is
 * Claude Code's plugin's: installed plugins call it, and it is in the contract, so it keeps its name
 * and answers for the harness it is named after. Another harness's hook comes as a call of
 * `HOOK_TOOL`, which says by its connection who sent it.
 */
export function answerHookRequest(
  deps: HookDeps,
  c: Context<AuthEnv>,
  hook: ClaudeCodeHook,
): Promise<ClaudeCodeHookOutput> {
  const label = c.req.header(SESSION_HEADER);
  const named = c.req.header(CLIENT_HEADER);
  const sent = {
    ...(label !== undefined && SESSION_LABEL.test(label) ? { session: label } : {}),
    origin: c.req.header(ORIGIN_HEADER),
    machine: c.req.header(MACHINE_HEADER),
    directory: c.req.header(DIRECTORY_HEADER),
    capture: c.req.header(CAPTURE_HEADER) === "true",
  };
  const bytes = Number(c.req.header("content-length") ?? Infinity);
  return answerHook(
    deps,
    { caller: c.get("caller"), refused: c.get("refused"), bytes, at: performance.now() },
    named !== undefined && harnessOfClient(named) !== undefined ? named : CLAUDE_CODE,
    hook,
    sent,
  ).then(async (output) => {
    if (hook.hook_event_name === "SessionStart") await markReading(deps, c);
    return output;
  });
}

/**
 * Says in `READING_HEADER`, on the answer to a session's start (or to a plugin's ask whether the
 * server answers), that a model reads this person's sessions. A lookup that fails leaves the
 * header out, which reads as no model: the start is answered, and the fault is reported.
 */
export async function markReading(
  { app, onError }: Pick<HookDeps, "app" | "onError">,
  c: Context<AuthEnv>,
): Promise<void> {
  const reads = await app.readsTurns(c.get("caller")).catch((error: unknown) => {
    onError(error);
    return false;
  });
  if (reads) c.header(READING_HEADER, "true");
}
