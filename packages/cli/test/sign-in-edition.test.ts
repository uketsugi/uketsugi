/**
 * A server whose harnesses sign in themselves (an edition that gives the sign-in words): `setup`
 * and `doctor` say what is true of it, and its refusal of `/mcp` to a caller with no sign-in is
 * its ordinary answer, not a fault.
 */
import { connectInfo, withoutToken } from "@uketsugi/server";
import { afterEach, expect, test } from "vitest";
import { doctor } from "../src/doctor.ts";
import { setup } from "../src/setup.ts";
import { account } from "./machine.ts";
import { standInUkt } from "./stand-in.ts";
import { fakeIo } from "./support.ts";

const NO_TOKEN = "hosted: your harness signs in by itself, so there is no token to paste";

const closing: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(closing.splice(0).map((close) => close()));
});

/** The server of a sign-in edition: it wants a sign-in at `/mcp`, and says so in a refusal. */
const signInServer = (dataDir: string, origin: string) =>
  standInUkt(dataDir, {
    port: Number(new URL(origin).port),
    capabilities: {
      edition: "hosted",
      contract_version: "0",
      tools: [],
      features: {},
      degraded: [],
      dashboard: { sign_in: ["Sign in."], key_form: false, no_token: NO_TOKEN },
    },
    connect: (url) => withoutToken(connectInfo(url, null, false)),
    otherwise: {
      status: 401,
      body: { error: { what: "Sign in.", meaning: "Your harness signs in.", next: "Sign in." } },
    },
  });

async function theirAccount() {
  const made = await account();
  await setup(made.io(), { ...made.options, service: false }, made.env);
  await made.free();
  const stand = await signInServer(made.dataDir, made.origin);
  closing.push(() => stand.close());
  return made;
}

test("set-up says why there is no token in the server's words, and does not take its refusal of /mcp for a fault", async () => {
  const { env, io, options } = await theirAccount();

  const report = await setup(io(), { ...options, service: false }, env);

  expect(report.failure).toBeUndefined();
  expect(report.lines.join("\n")).toContain(NO_TOKEN);
  expect(report.lines.join("\n")).not.toContain("No harness here needs a token");
  expect(report.lines.join("\n")).not.toContain("answers, but");
});

test("doctor says the same, and finds no fault in what the server asks of a harness", async () => {
  const { dataDir } = await theirAccount();

  const report = await doctor(fakeIo(), { dataDir, llm: false }, {});

  const findings = report.data["findings"] as { check: string; state: string; detail: string }[];
  expect(findings.find((finding) => finding.check === "harnesses")?.detail).toBe(NO_TOKEN);
  expect(report.lines.join("\n")).not.toContain("No harness here needs a token");
  expect(findings.filter((finding) => ["server", "store"].includes(finding.check))).toEqual([
    expect.objectContaining({ check: "server", state: "ok" }),
    expect.objectContaining({ check: "store", state: "ok" }),
  ]);
});
