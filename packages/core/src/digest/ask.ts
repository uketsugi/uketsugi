/** One question put to the model for a reading, and the check that the person is still served. */
import { servedByModel } from "../context.ts";
import type { Session } from "../domain.ts";
import { AnswerError, type Chore, type CorePorts, type ModelRunner } from "../ports.ts";
import { scanMaterial } from "../scan/scanner.ts";
import { costOf, countedFor } from "./budget.ts";

/** How long a model may take over one question. */
const CHORE_MS = 120_000;

/**
 * How many times in all a chore is put to the model for an answer that can be read. In 4 of about
 * 420 readings (distill-scored) one answer was not JSON; the model is not held to be the same
 * twice, so a second asking may read, and a third covers two bad answers in a row. A session
 * that is bad three times is one the model cannot read, and more would only spend the person's
 * tokens: the failure is then said as it is today.
 */
export const ASKINGS = 3;

/** The model has stopped serving the person being read (they said no meanwhile): nothing more is asked, and nothing it said is used. */
export class NoLongerServed extends Error {}

/** What a question needs of the reading it is for. */
interface Asking {
  readonly ports: CorePorts & { readonly runner: ModelRunner };
  readonly reading: { readonly session: Session };
  /** Counted into as the model is asked, so that a reading that fails half-way still says what it cost. */
  readonly spent: { input: number; output: number };
  /** Aborts when the server is stopping: a question in flight is given up, and asked again later. */
  readonly halt: AbortSignal;
}

/**
 * Puts one question to the model, within its time, and counts what it cost: the provider's own
 * count, or the estimate for an answer that came back unreadable without one. The person is
 * checked before the question and after it, so that a person who said no has no more words sent
 * and what came back is thrown away; a question already sent is not recalled.
 */
export async function ask(run: Asking, chore: Chore): Promise<unknown> {
  const { runner, clock } = run.ports;
  const served = () => servedByModel(run.ports, run.reading.session);
  if (!(await served())) throw new NoLongerServed();
  const signal = AbortSignal.any([run.halt, clock.timeout(CHORE_MS)]);
  const count = (answer: Parameters<typeof countedFor>[1]) => {
    const counted = countedFor(chore, answer);
    run.spent.input += counted.input;
    run.spent.output += counted.output;
  };
  // What the model is given is scanned in full: the facts it is shown may hold contacts.
  const material = scanMaterial(chore.material);
  const answer = await runner.run({ ...chore, material }, signal).catch((error: unknown) => {
    if (error instanceof AnswerError) {
      count({ inputTokens: error.spent?.input ?? 0, outputTokens: error.spent?.output ?? 0 });
    }
    throw error;
  });
  count(answer);
  if (!(await served())) throw new NoLongerServed();
  return answer.output;
}

/** What is left of the session's room and of the day's, in tokens, when a reading begins. */
export interface Room {
  readonly session: number;
  readonly day: number;
}

/**
 * Puts a question and reads the answer with `read`, which throws `AnswerError` for one it cannot
 * read. Such an answer is asked for again, up to `ASKINGS` in all, while what the reading has
 * counted so far, the estimate for another asking and `keep` (what is held back for the questions
 * that follow) stay within `room`: every asking counts as any other. What the provider refuses or
 * limits is not an unreadable answer and goes up at once.
 */
export async function askRead<T>(
  run: Asking,
  chore: Chore,
  read: (answer: unknown) => T,
  room: Room,
  keep: number,
): Promise<T> {
  for (let asked = 1; ; asked += 1) {
    try {
      return read(await ask(run, chore));
    } catch (error) {
      const needed = run.spent.input + run.spent.output + costOf(chore) + keep;
      const again = asked < ASKINGS && needed <= room.session && needed <= room.day;
      if (!(error instanceof AnswerError) || !again) throw error;
    }
  }
}
