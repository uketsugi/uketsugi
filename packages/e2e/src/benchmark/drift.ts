/**
 * Whether search holds up where the model's vectors are not the recorded ones: on another
 * processor the int8 model gives each text a vector within a hair of the recorded one (lowest
 * cosine 0.9978 on Apple silicon, none bit-identical) and a store can hold vectors of both, as one
 * restored from a backup made on another machine does. The benchmark is run with the vectors of
 * this machine in place of the recorded ones.
 *
 * "As good" is the benchmark's own parity floor and no second allowance: held-out hit@5 of at least
 * `PARITY_HIT_AT_5` (67 of 70, the recorded figure). A machine that comes out below it has lost
 * parity, whatever the size of its drift, and the figures say by how much: `describeRun` gives hit@1
 * and `changes` names every question whose answer moved. Random noise on the recorded vectors at the
 * Mac's size lands at 65 to 67 (`retrieval-drift.test.ts`), so a Mac may fall one or two short; the
 * check then fails and the real figure is known, which a bound widened beforehand would hide.
 */
import { figuresOf, firstRightRank, PARITY_HIT_AT_5, type QuestionResult } from "./run.ts";
import type { FactSet } from "./team-memory.ts";

/** The vector of a text, or undefined where there is none. */
export type Vectors = (text: string) => Float32Array | undefined;

/** The set with its answers' vectors from `documents` and its questions' from `queries`. */
export function withVectors(set: FactSet, documents: Vectors, queries: Vectors): FactSet {
  const embedder: FactSet["embedder"] = {
    ...set.embedder,
    embed: (asked) =>
      Promise.resolve(
        asked.map((text) => {
          const vector = queries(text);
          if (vector === undefined) throw new Error(`no vector for "${text.slice(0, 60)}"`);
          return vector;
        }),
      ),
  };
  return { ...set, vectorOf: documents, embedder };
}

const heldout = (results: readonly QuestionResult[]) =>
  figuresOf(results.filter((result) => result.question.split === "heldout"));

/** The figures of a run, as a line. */
export function describeRun(results: readonly QuestionResult[]): string {
  const f = heldout(results);
  return `held-out hit@1 ${f.hitAt1}/${f.answerable}, hit@5 ${f.hitAt5}/${f.answerable}, answerable low ${f.answerableLow}`;
}

/** Every question whose first right answer or whose top five differ from the recorded run's, as lines. */
export function changes(
  recorded: readonly QuestionResult[],
  run: readonly QuestionResult[],
): string[] {
  return run.flatMap((result, at) => {
    const was = recorded[at];
    if (was === undefined || was.returned.slice(0, 5).join() === result.returned.slice(0, 5).join())
      return [];
    const rank = (r: QuestionResult) => firstRightRank(r) ?? "not returned";
    return [
      `${result.question.id} (${result.question.split}): right answer ${rank(was)} -> ${rank(result)}; top five ${was.returned.slice(0, 5).join(" ")} -> ${result.returned.slice(0, 5).join(" ")}`,
    ];
  });
}

/** What is wrong with a run: it is below the benchmark's parity floor; empty where it is not. */
export function judge(run: readonly QuestionResult[]): string[] {
  const { hitAt5 } = heldout(run);
  return hitAt5 < PARITY_HIT_AT_5
    ? [`held-out hit@5 is ${hitAt5}, below the parity floor of ${PARITY_HIT_AT_5}`]
    : [];
}
