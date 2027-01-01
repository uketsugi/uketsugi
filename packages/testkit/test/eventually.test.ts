import { expect, test } from "vitest";
import { eventually } from "../src/eventually.ts";

test("a wait that never comes true gives up before the test's own limit, with what it last saw", async () => {
  const never = await eventually(() => {
    throw new Error("the count was 1, not 3");
  }).then(
    () => "came true",
    (error: Error) => error.message,
  );
  expect(never).toBe("the count was 1, not 3");
}, 5000);

test("a wait that comes true gives back what it saw, whatever the limit", async () => {
  let calls = 0;
  const seen = await eventually(() => {
    if ((calls += 1) < 3) throw new Error("not yet");
    return "seen";
  });
  expect(seen).toBe("seen");
}, 5000);
