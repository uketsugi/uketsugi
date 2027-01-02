/**
 * The question a person is asked when an agent stores a wish of theirs: whether every session of
 * theirs is told its words at its start. It is made to be read whole where it is shown: Claude Code
 * shows three lines of a question, cuts each at the terminal's width and does not wrap
 * (`facts-at-start`, `rule-3.txt`), so the server breaks the lines itself. A claim that does not
 * fit in them is not asked about: the person marks it on the dashboard.
 */
import { oneLine } from "@uketsugi/contracts";
import { inputRequired } from "@modelcontextprotocol/server";

/** How many characters of a line of the question are read at a terminal 80 wide (72 were seen). */
const LINE = 72;
/** How many lines of a question are shown before the rest is folded away. */
const LINES = 3;
/** How many times a session's person is asked. */
export const QUESTIONS_A_SESSION = 2;

const TITLE = "Tell every session of yours this, in all your work?";

/** Said where the sessions' room is full: a yes would leave something out, or this one. */
const FULL = "There is no room for all you have asked: the oldest are left out.";

/** What the answer to the call says once the person has been asked: what came of it, for the agent to pass on. */
export const WISH_AGREED =
  "The person agreed: every session of theirs will be told this at its start.";
export const WISH_NOT_SET =
  "The person agreed, but it could not be set as a wish: it is stored as an ordinary fact, and their sessions find it when they search.";
export const WISH_NOT_AGREED =
  "The person did not agree to that: it is stored as an ordinary fact, and their sessions find it when they search.";

/** The answer that marks the fact: the value of the question's one field, and nothing else does. */
export const ALL_MY_WORK = "everywhere";

/**
 * The question's text: its title and the claim on the lines after it, each broken at a space.
 * Null where the claim is not one plain line of words, or does not fit the lines that are left.
 */
export function wishQuestion(claim: string, full: boolean): string | null {
  if (claim === "" || oneLine(claim) !== claim) return null;
  const lines: string[] = [];
  let line = "";
  for (const word of claim.split(" ")) {
    const next = line === "" ? word : `${line} ${word}`;
    if (next.length <= LINE) {
      line = next;
      continue;
    }
    if (line === "") return null;
    lines.push(line);
    line = word;
  }
  lines.push(line);
  const head = full ? [TITLE, FULL] : [TITLE];
  if (line.length > LINE || head.length + lines.length > LINES) return null;
  return [...head, ...lines].join("\n");
}

/** Whether an answer is the one yes: a single field, `show`, holding exactly the yes. Anything else is a no. */
export function isYes(answer: {
  action: string;
  content?: Record<string, unknown> | undefined;
}): boolean {
  const { content } = answer;
  return (
    answer.action === "accept" &&
    content !== undefined &&
    Object.keys(content).length === 1 &&
    content.show === ALL_MY_WORK
  );
}

/** The request the server sends: the text above and one choice, which only the answer to it sets. */
export function wishRequest(text: string): ReturnType<typeof inputRequired> {
  const spec = inputRequired.elicit({
    message: text,
    requestedSchema: {
      type: "object",
      properties: {
        show: {
          type: "string",
          title: "Tell them",
          enum: ["no", ALL_MY_WORK],
          enumNames: ["No, only when they search", "Yes, in all my work"],
          default: "no",
        },
      },
      required: ["show"],
    },
  });
  return inputRequired({ inputRequests: { wish: spec } });
}

/** How long a question waits for its answer, in milliseconds: a person at the terminal answers in minutes. */
const WAITS_MS = 10 * 60 * 1000;

/**
 * The questions the server put and has not had answered, and how many each session has been asked.
 * An answer is taken only for a question put here, for the same text and person, once: a call that
 * carries an answer nobody was asked for marks nothing.
 */
export interface Questions {
  /** Whether the session may be asked `what` now (twice a session at most); if so, it is counted and waits for its answer. */
  ask(session: string, what: string, at: Date): boolean;
  /** Whether `what` was asked and not yet answered: true once, and the question is spent. */
  answer(what: string, at: Date): boolean;
}

export function createQuestions(): Questions {
  const sessions = new Map<string, number>();
  const waiting = new Map<string, number>();
  return {
    ask(session, what, at) {
      const count = sessions.get(session) ?? 0;
      if (count >= QUESTIONS_A_SESSION) return false;
      sessions.delete(session);
      sessions.set(session, count + 1);
      waiting.set(what, at.getTime() + WAITS_MS);
      // Only the most recent are remembered.
      for (const map of [sessions, waiting]) {
        if (map.size > 1000) map.delete(map.keys().next().value as string);
      }
      return true;
    },
    answer(what, at) {
      const until = waiting.get(what);
      waiting.delete(what);
      return until !== undefined && until >= at.getTime();
    },
  };
}
