import { expect, test } from "vitest";
import { dollars } from "../src/index.ts";

test("a price is written without cents where there are none", () => {
  expect([0, 720, 1200, 2000, 5].map(dollars)).toEqual(["$0", "$7.20", "$12", "$20", "$0.05"]);
});
