/** What of the database's errors a person is told to send again, and what stays an error of ours. */
import { OrganizationChanged } from "@uketsugi/core";
import { expect, test } from "vitest";
import { inWords } from "../src/moved.ts";

const failing = (error: object) => () => Promise.reject(Object.assign(new Error("db"), error));

test("a serialization failure, a deadlock and the foreign key a move can be behind are a race, told in words with the cause kept", async () => {
  for (const error of [
    { code: "40001" },
    { code: "40P01" },
    { code: "23503", constraint: "sessions_org_id_project_fkey" },
  ]) {
    const told = await inWords(failing(error)).catch((caught: unknown) => caught);
    expect(told).toBeInstanceOf(OrganizationChanged);
    expect((told as OrganizationChanged).cause).toMatchObject(error);
  }
});

test("any other foreign key, and any other error, is not called a race and passes as it is", async () => {
  for (const error of [
    { code: "23503", constraint: "facts_org_id_audience_id_fkey" },
    { code: "23503" },
    { code: "23505" },
    {},
  ]) {
    const told = await inWords(failing(error)).catch((caught: unknown) => caught);
    expect(told).not.toBeInstanceOf(OrganizationChanged);
    expect(told).toMatchObject(error);
  }
});
