/**
 * The check of `drift.ts` is the benchmark's parity floor: the recorded vectors pass it, and random
 * noise at the size of a fault does not. (Noise at the Mac's size, lowest cosine 0.996 to 0.998,
 * lands at held-out hit@5 65 to 67, so whether a Mac passes is for its run to say.) No model is
 * needed, the vectors being the recorded ones with noise on them.
 */
import { describe, expect, test } from "vitest";
import { judge, withVectors } from "../src/benchmark/drift.ts";
import { runBenchmark } from "../src/benchmark/run.ts";
import { loadTeamMemory } from "../src/benchmark/team-memory.ts";

/** Noise of a standard deviation `sigma` on each component, then unit length; the same every run. */
function noisyVectors(source: (text: string) => Float32Array | undefined, sigma: number) {
  let state = 12345;
  const uniform = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state + 1) / 2 ** 32;
  };
  const made = new Map<string, Float32Array>();
  return (text: string): Float32Array | undefined => {
    const known = made.get(text);
    if (known !== undefined) return known;
    const vector = source(text);
    if (vector === undefined) return undefined;
    const noisy = vector.map(
      (x) => x + sigma * Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform()),
    );
    const length = Math.sqrt(noisy.reduce((sum, x) => sum + x * x, 0));
    const unit = noisy.map((x) => x / length);
    made.set(text, unit);
    return unit;
  };
}

describe("the parity floor catches a fault, and a machine that is exact", () => {
  const set = loadTeamMemory();
  const ran = async (sigma: number) => {
    const vectors = noisyVectors((text) => set.vectorOf(text), sigma);
    return runBenchmark(withVectors(set, vectors, vectors), "predecessor", "recorded");
  };

  test("the recorded vectors pass it, and noise that is a fault (lowest cosine about 0.92) does not", async () => {
    expect(judge(await runBenchmark(set, "predecessor", "recorded"))).toEqual([]);
    expect(judge(await ran(0.02))).toHaveLength(1);
  }, 120_000);
});
