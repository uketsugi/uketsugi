/** One question put to the model for a reading, and the check that the person is still served. */
import { servedByModel } from "../context.ts";
import type { Session } from "../domain.ts";
import type { Chore, CorePorts, ModelRunner } from "../ports.ts";
import { scanMaterial } from "../scan/scanner.ts";
import { countedFor } from "./budget.ts";

/** How long a model may take over one question. */
const CHORE_MS = 120_000;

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
 * count. The person is checked before the question and after it, so that a person who said no
 * has no more words sent and what came back is thrown away; a question already sent is not recalled.
 */
export async function ask(run: Asking, chore: Chore): Promise<unknown> {
  const { runner, clock } = run.ports;
  const served = () => servedByModel(run.ports, run.reading.session);
  if (!(await served())) throw new NoLongerServed();
  const signal = AbortSignal.any([run.halt, clock.timeout(CHORE_MS)]);
  // What the model is given is scanned in full: the facts it is shown may hold contacts.
  const answer = await runner.run({ ...chore, material: scanMaterial(chore.material) }, signal);
  const counted = countedFor(chore, answer);
  run.spent.input += counted.input;
  run.spent.output += counted.output;
  if (!(await served())) throw new NoLongerServed();
  return answer.output;
}
