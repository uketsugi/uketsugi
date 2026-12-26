/** What reaches the server's log: a fault, and a race told to a caller, but not a plain refusal. */
import { OrganizationChanged, ToolFailure } from "@uketsugi/core";
import { Hono } from "hono";
import { expect, test } from "vitest";
import { errorHandler } from "../src/errors.ts";

test("a race told to a caller is logged too, so that one that goes on is seen; a refusal is not", async () => {
  const logged: unknown[] = [];
  const app = new Hono();
  app.onError(errorHandler((error) => logged.push(error)));
  app.get("/race", () => {
    throw new OrganizationChanged(new Error("deadlock"));
  });
  app.get("/refusal", () => {
    throw new ToolFailure("forbidden", { what: "No.", meaning: "Nothing changed.", next: "Stop." });
  });
  app.get("/ours", () => {
    throw new Error("a foreign key of ours");
  });
  expect((await app.request("/race")).status).toBe(503);
  expect(logged).toHaveLength(1);
  expect((await app.request("/refusal")).status).toBe(403);
  expect(logged).toHaveLength(1);
  expect((await app.request("/ours")).status).toBe(500);
  expect(logged).toHaveLength(2);
});
