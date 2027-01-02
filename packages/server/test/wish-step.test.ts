import type { ToolCallResult } from "@uketsugi/core";
import { expect, test } from "vitest";
import { WISH_NOT_SET } from "../src/wish-question.ts";
import { wishSaid } from "../src/wish-step.ts";

test("a yes that could not be set is told as that, not as a no, and the failure is reported", async () => {
  const errors: unknown[] = [];
  const result = {
    content: [{ type: "text", text: "published" }],
    structuredContent: { id: "01a2d063-8109-73ff-91f9-f73921eb0a46" },
    isError: false,
  } as unknown as ToolCallResult;
  const deps = {
    caller: {},
    ports: {},
    questions: {},
    onError: (error: unknown) => errors.push(error),
  } as unknown as Parameters<typeof wishSaid>[0];
  const said = await wishSaid(deps, { mark: true }, result, "A claim");
  expect(said.structuredContent["wish"]).toBe(WISH_NOT_SET);
  expect(said.content[0]?.text).toContain("agreed");
  expect(errors).toHaveLength(1);
});
