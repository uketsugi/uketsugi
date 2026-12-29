/**
 * Search on this machine is as good as the recorded run's: the benchmark's every answer and
 * question is embedded here, by the real model, and the benchmark is run on those vectors, and on
 * each mixture of them with the recorded ones (a store made on another machine and asked on this
 * one, one embedded half on each, and the other way round). `drift.ts` says what passes: the
 * benchmark's parity floor. The figures, hit@1 and every question that changed are printed whatever
 * the outcome.
 *
 * Needs UKT_MODEL_DIR. See deploy/vitest.config.js for how to run it.
 */
import { openLocalEmbedder, type LocalEmbedder } from "@uketsugi/embed";
import { afterAll, beforeAll, expect, test } from "vitest";
import { changes, describeRun, judge, withVectors } from "../src/benchmark/drift.ts";
import { runBenchmark } from "../src/benchmark/run.ts";
import { documentText, loadTeamMemory } from "../src/benchmark/team-memory.ts";

const set = loadTeamMemory();
let embedder: LocalEmbedder;
const here = new Map<string, Float32Array>();

beforeAll(async () => {
  const modelDir = process.env["UKT_MODEL_DIR"];
  if (modelDir === undefined) throw new Error("set UKT_MODEL_DIR to a model directory");
  embedder = openLocalEmbedder(modelDir);
  await embedder.load();
  for (const answer of set.answers) {
    const [vector] = await embedder.embed([documentText(answer)], "document");
    if (vector !== undefined) here.set(documentText(answer), vector);
  }
  for (const question of set.questions) {
    const [vector] = await embedder.embed([question.text], "query");
    if (vector !== undefined) here.set(question.text, vector);
  }
}, 600_000);

afterAll(() => embedder.close());

test("search with the vectors of this machine, alone and mixed with the recorded ones, is at the benchmark's parity floor", async () => {
  const recorded = await runBenchmark(set, "predecessor", "recorded");
  const mine = (text: string) => here.get(text);
  const theirs = (text: string) => set.vectorOf(text);
  // A store whose answers were embedded half on each machine, asked here.
  const halfHere = new Set(set.answers.filter((_, at) => at % 2 === 0).map(documentText));
  const half = (text: string) => (halfHere.has(text) ? mine(text) : theirs(text));
  const runs = {
    "recorded vectors": recorded,
    "this machine's vectors": await runBenchmark(
      withVectors(set, mine, mine),
      "predecessor",
      "recorded",
    ),
    "recorded answers, questions embedded here (a store brought here)": await runBenchmark(
      withVectors(set, theirs, mine),
      "predecessor",
      "recorded",
    ),
    "answers embedded half here and half on the recorded machine, questions here":
      await runBenchmark(withVectors(set, half, mine), "predecessor", "recorded"),
    "answers embedded here, recorded questions": await runBenchmark(
      withVectors(set, mine, theirs),
      "predecessor",
      "recorded",
    ),
  };
  const problems = Object.entries(runs).flatMap(([name, run]) => {
    console.log(`${name}: ${describeRun(run)}`);
    for (const line of changes(recorded, run)) console.log(`  changed: ${line}`);
    return judge(run).map((problem) => `${name}: ${problem}`);
  });

  expect(problems).toEqual([]);
}, 600_000);
