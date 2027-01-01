/**
 * What a conversation's hook leaves on its session.
 *
 * A session's note: where it stands, in the agent's own last words, sent as each turn ends. A
 * session has one note: a later one replaces it and the session goes on. When the harness says
 * the conversation has ended, the note it left becomes its last word: the session is closed, and
 * the brief of the person's next session in the project shows the note. A session that is killed
 * never says so, and its latest note is what the next brief has of it.
 *
 * A session's turns: what the person asked and the agent's final answer, each time, where the
 * person turned that on and a language model reads their sessions. Nothing reads a turn but that
 * model, once, after which it is deleted.
 *
 * A word goes on the session of its own conversation, by the harness's id of it, never on
 * whichever session the person has open in the project: two harnesses at work in one project each
 * keep their own.
 */
import { stillHere } from "../identity.ts";
import { LIMITS } from "@uketsugi/contracts";
import { servedByModel } from "../context.ts";
import { armDigest } from "../digest/arm.ts";
import type { Caller, Session, SessionNote } from "../domain.ts";
import type { CorePorts } from "../ports.ts";
import { keepFolder, projectNamed } from "../project.ts";
import { scanText } from "../scan/scanner.ts";
import { sessionState, type ClientInfo, type SessionInference } from "../sessions.ts";

/**
 * What a session's word is recorded with: the store and the clock, the one opener of sessions,
 * and what says whether a language model reads this person's sessions.
 */
export interface NotePorts extends Pick<CorePorts, "store" | "clock" | "ids" | "runner"> {
  readonly sessions: SessionInference;
}

/** The conversation a hook speaks for. */
export interface Conversation {
  /** The harness's name, as its MCP client gives it on a call. */
  readonly client: string;
  /** The harness's own id of the conversation. */
  readonly id: string;
  /** The project the conversation works in, as a call would name it, where its hook can say. */
  readonly project: unknown;
}

/**
 * How much of a message the scanner reads. An agent's last message can be as long as a request
 * may be and only its beginning is kept, so the rest is never read.
 */
const READ_CHARS = 16 * LIMITS.closing_note_chars;

/**
 * The beginning of a message as it may be kept, `keep` characters at most: scanned like any
 * write, then cut. A message longer than what is read may have a secret cut short where the
 * reading stops, which no rule then knows, and a scan that took much out ahead of it would bring
 * that end into what is kept. So of such a message nothing is kept that could be a cut secret's
 * beginning: the scanned text less as much as was read beyond what is kept.
 */
function keptOf(message: string, keep: number): string {
  const whole = message.trim();
  const scanned = scanText(whole.slice(0, READ_CHARS)).text;
  const beyond = READ_CHARS - keep;
  const sure =
    whole.length <= READ_CHARS ? scanned : scanned.slice(0, Math.max(0, scanned.length - beyond));
  return sure.slice(0, keep).trim();
}

/**
 * The session a conversation's word goes on, if it is to go anywhere. Where the hook names the
 * project, that is the conversation's session there, opened if `opening` and it has none that
 * has not closed: a conversation that made no call and was never begun has none, and one that
 * goes on after its session closed has none open. Where the hook cannot name the project (a
 * directory with no origin remote), it is the conversation's latest session, which a call of its
 * agent opened, and nothing is opened.
 */
async function sessionOf(
  ports: NotePorts,
  caller: Caller,
  of: Conversation,
  opening: boolean,
): Promise<Session | null> {
  const { orgId, principalId } = caller;
  const { sessions } = ports.store;
  const project = await projectNamed(ports, caller, of.project);
  const client: ClientInfo = { name: of.client, version: null, conversationId: of.id };
  if (project !== null && opening) return ports.sessions.continued(caller, client, project.key);
  const latest =
    project === null
      ? await sessions.latestIn(orgId, principalId, of.client, of.id)
      : await sessions.latestOf({
          orgId,
          principalId,
          clientName: of.client,
          conversationId: of.id,
          project: project.key,
        });
  const going = latest !== null && sessionState(latest, ports.clock.now()) !== "closed";
  return going ? latest : null;
}

/**
 * Puts what an agent's message holds on the session `find` names, for a caller who is still here:
 * null where the message holds nothing to keep or there is no session. On a server with a model,
 * the note is something for it to read once the session is over.
 */
async function noteOn(
  ports: NotePorts,
  caller: Caller,
  message: string,
  find: () => Promise<Session | null>,
): Promise<Session | null> {
  await stillHere(ports, caller);
  const text = keptOf(message, LIMITS.closing_note_chars);
  if (text === "") return null;
  const session = await find();
  if (session === null) return null;
  return writeNote(ports, caller, session, { text, final: false, at: ports.clock.now() }, "quiet");
}

/**
 * Records where a conversation's session stands: the beginning of the agent's last message,
 * scanned like any write and kept private to the person. Returns the session it was put on; null
 * where the message holds nothing to keep or there is no session to put it on.
 */
export async function noteSession(
  ports: NotePorts,
  caller: Caller,
  of: Conversation,
  message: string,
): Promise<Session | null> {
  return noteOn(ports, caller, message, () => sessionOf(ports, caller, of, true));
}

/** How many of a person's latest sessions a label is looked for among. */
const LABELLED_SEARCH = 200;

/**
 * Records where a session stands, for a hook that can say only what the session's own results said
 * of it: its display id (`s-7f2c`), which a harness's hook reads from the session's transcript
 * where the harness's calls carry no id of their conversation. Four characters are shared by
 * sessions of one person now and then, so a label that fits more than one session that has not
 * closed, or none, puts the note nowhere: none is better than one on a session that is not the
 * hook's. Returns the session it was put on.
 */
export async function noteLabelledSession(
  ports: NotePorts,
  caller: Caller,
  label: string,
  message: string,
): Promise<Session | null> {
  const named = () => labelledSession(ports, caller, label);
  return noteOn(ports, caller, message, named);
}

/** The one session of the person's, not closed, whose display id is `label`; null where none or several fit. */
async function labelledSession(
  ports: NotePorts,
  caller: Caller,
  label: string,
): Promise<Session | null> {
  const now = ports.clock.now();
  const recent = await ports.store.sessions.recent(
    caller.orgId,
    caller.principalId,
    LABELLED_SEARCH,
  );
  const [only, ...others] = recent.filter(
    (session) => session.displayId === label && sessionState(session, now) !== "closed",
  );
  return only === undefined || others.length > 0 ? null : only;
}

/**
 * Puts a note on a session and arms the model's reading of it, where a model reads this person's
 * sessions: once the session has been quiet a while, or now. Returns the session with its note.
 */
async function writeNote(
  ports: NotePorts,
  caller: Caller,
  session: Session,
  note: SessionNote,
  when: "quiet" | "now",
): Promise<Session> {
  // The folder is kept first: a failure between the two leaves no note whose folder is not kept.
  if (session.project !== null) await keepFolder(ports, caller, session.project);
  await ports.store.sessions.setNote(session.orgId, session.id, note);
  await armDigest(ports, session, when);
  return { ...session, note };
}

/** One side of a turn, as its hook sends it: what the person asked, or the agent's final answer. */
export type TurnSide = { readonly request: string } | { readonly answer: string };

/**
 * Keeps one side of a conversation's turn for the language model to read once the session is
 * over: its beginning, scanned like any write and private to the person. Only where a model reads
 * this person's sessions: on a server with none, or for a person its model does not serve, nothing
 * is kept, since nothing would ever read it. Returns whether it was kept.
 */
export async function keepTurn(
  ports: NotePorts,
  caller: Caller,
  of: Conversation,
  side: TurnSide,
): Promise<boolean> {
  return keepTurnOn(ports, caller, side, () => sessionOf(ports, caller, of, true));
}

/**
 * Keeps one side of a turn as `keepTurn` does, on the session a display id names, for a harness
 * whose hooks name no conversation (`noteLabelledSession`).
 */
export function keepLabelledTurn(
  ports: NotePorts,
  caller: Caller,
  label: string,
  side: TurnSide,
): Promise<boolean> {
  return keepTurnOn(ports, caller, side, () => labelledSession(ports, caller, label));
}

async function keepTurnOn(
  ports: NotePorts,
  caller: Caller,
  side: TurnSide,
  find: () => Promise<Session | null>,
): Promise<boolean> {
  // Said before anything else: a turn dropped as if kept is the one thing a caller cannot tell.
  await stillHere(ports, caller);
  if (!(await servedByModel(ports, caller))) return false;
  const text =
    "request" in side
      ? keptOf(side.request, LIMITS.turn_request_chars)
      : keptOf(side.answer, LIMITS.turn_answer_chars);
  if (text === "") return false;
  const session = await find();
  if (session === null) return false;
  const { sessions } = ports.store;
  const turn = { id: ports.ids.uuid(), at: ports.clock.now() };
  if ("request" in side) {
    await sessions.addTurn(caller.orgId, session.id, { ...turn, request: text, answer: null });
    await armDigest(ports, session, "quiet");
    return true;
  }
  const kept = await sessions.answerTurn(caller.orgId, session.id, { ...turn, answer: text });
  // The answer may have gone to its question's session, from before a pause: that one is read.
  const [answered] = kept === session.id ? [session] : await sessions.byIds(caller.orgId, [kept]);
  await armDigest(ports, answered ?? session, "quiet");
  return true;
}

/**
 * Ends a conversation's session, as of now: the note it left becomes its last word. A session
 * that made calls and finished no turn has no note, and closes without a word. One that only
 * began (no call, no note) is left as it is: it says nothing of how work stands, and no brief
 * tells of it. Returns the session it closed; null where there is none to close.
 */
export async function endSession(
  ports: NotePorts,
  caller: Caller,
  of: Conversation,
): Promise<Session | null> {
  await stillHere(ports, caller);
  const session = await sessionOf(ports, caller, of, false);
  if (session === null || (session.note === null && session.calls === 0)) return null;
  const note = { text: session.note?.text ?? "", final: true, at: ports.clock.now() };
  // The session is over: on a server with a model, what it left is read now.
  return writeNote(ports, caller, session, note, "now");
}
