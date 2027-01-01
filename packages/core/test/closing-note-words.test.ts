/**
 * What is said of a closing note is said in the same words everywhere, and the numbers in them
 * are the code's own: a document that has drifted, or a wait that was changed in one place, fails here.
 */
import { readFileSync } from "node:fs";
import {
  LIMITS,
  NOTE_SHORT,
  NOTE_WORDS,
  PLUGIN_WORDS,
  RETENTION,
  TURN_OFF,
  TURN_SENT,
  WAIT_WORDS,
} from "@uketsugi/contracts";
import { expect, test } from "vitest";
import { WAIT_MS } from "../src/digest/budget.ts";
import { RUNNING_TURN_MS } from "../src/digest/record.ts";

const doc = (name: string) =>
  readFileSync(new URL(`../../../docs/${name}`, import.meta.url), "utf8").replace(/\s+/g, " ");

test("the documents that speak of a closing note say the same words: a short sentence where a person is, the rest once on Your data", () => {
  for (const name of ["agents.md", "sharing.md"]) expect(doc(name), name).toContain(NOTE_SHORT);
  expect(doc("your-data.md")).toContain(NOTE_WORDS);
  expect(doc("your-data.md")).toContain(WAIT_WORDS);
  // What is sent of every turn, and how to keep back what is typed, is said the same in each place that tells a person.
  for (const name of ["your-data.md", "sharing.md"]) {
    expect(doc(name), name).toContain(TURN_SENT);
    expect(doc(name), name).toContain(TURN_OFF);
  }
  // What the plugin does and sends is said in the document as it is before a person is asked.
  expect(doc("agents.md")).toContain(PLUGIN_WORDS);
  // The wait is said once: the other document points to it.
  expect(doc("language-model.md")).not.toContain("every 30 minutes");
  const lines = RETENTION.map((row) => row.kept);
  expect(lines.some((kept) => kept.includes(NOTE_WORDS))).toBe(true);
  expect(lines.some((kept) => kept.includes(WAIT_WORDS))).toBe(true);
});

test("no place says that a switch or a server with no model keeps back the agent's last message", () => {
  const option = readFileSync(
    new URL("../../server/plugins/claude-code/.claude-plugin/plugin.json", import.meta.url),
    "utf8",
  );
  const told = [TURN_OFF, option, ...["agents.md", "language-model.md"].map(doc)];
  for (const words of told) {
    expect(words).not.toMatch(/none of it|is sent nothing\.|always goes/);
    expect(words).toMatch(/agent's last message (is|can) still (be )?sent/);
  }
  for (const name of ["your-data.md", "sharing.md"])
    expect(doc(name), name).not.toContain("none of it");
});

test("the words give the length kept and the waits the model step holds to", () => {
  expect(NOTE_WORDS).toContain(
    `first ${LIMITS.closing_note_chars.toLocaleString("en-US")} characters`,
  );
  expect(WAIT_WORDS).toContain(`every ${WAIT_MS / 60_000} minutes`);
  expect(WAIT_WORDS).toContain("twelve hours");
  expect(RUNNING_TURN_MS).toBe(12 * 3_600_000);
});
