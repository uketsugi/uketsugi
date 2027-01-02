/**
 * Writes what a plugin carries that another file or the server's code says: the rule Antigravity's
 * plugin carries, which is the block, and Grok's, Codex's and Antigravity's copies of the script Claude Code's plugin sends with
 * (Grok copies a plugin's folder alone, links left out, so the script is there as a file), and Antigravity's copy of the
 * queue Codex's plugin hands a turn's work on with. `pnpm
 * generate` writes them; a test fails when a file and its source disagree.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BLOCK_TEXT } from "@uketsugi/contracts";

const RULE_URL = new URL("../plugins/antigravity/rules/AGENTS.md", import.meta.url);

/** The rule as the block generates it now, and the path it belongs at. */
export function generatedRule(): { path: string; text: string } {
  return { path: fileURLToPath(RULE_URL), text: BLOCK_TEXT };
}

const SCRIPT_URL = new URL("../plugins/claude-code/hooks/to-server.sh", import.meta.url);
const GROK_SCRIPT_URL = new URL("../plugins/grok/hooks/to-server.sh", import.meta.url);
const CODEX_SCRIPT_URL = new URL("../plugins/codex/hooks/to-server.sh", import.meta.url);
const ANTIGRAVITY_SCRIPT_URL = new URL(
  "../plugins/antigravity/hooks/to-server.sh",
  import.meta.url,
);
const QUEUE_URL = new URL("../plugins/codex/hooks/queue.sh", import.meta.url);
const ANTIGRAVITY_QUEUE_URL = new URL("../plugins/antigravity/hooks/queue.sh", import.meta.url);

/** Grok's copy of the script, as it is now, and the path it belongs at. */
export function generatedGrokScript(): { path: string; text: string } {
  return { path: fileURLToPath(GROK_SCRIPT_URL), text: readFileSync(SCRIPT_URL, "utf8") };
}

/** Codex's copy of the script, as Grok's is. */
export function generatedCodexScript(): { path: string; text: string } {
  return { path: fileURLToPath(CODEX_SCRIPT_URL), text: readFileSync(SCRIPT_URL, "utf8") };
}

/** Antigravity's copy of the script, as Grok's is. */
export function generatedAntigravityScript(): { path: string; text: string } {
  return {
    path: fileURLToPath(ANTIGRAVITY_SCRIPT_URL),
    text: readFileSync(SCRIPT_URL, "utf8"),
  };
}

/** Antigravity's copy of the queue Codex's plugin keeps. */
export function generatedAntigravityQueue(): { path: string; text: string } {
  return {
    path: fileURLToPath(ANTIGRAVITY_QUEUE_URL),
    text: readFileSync(QUEUE_URL, "utf8"),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const { path, text } of [
    generatedRule(),
    generatedGrokScript(),
    generatedCodexScript(),
    generatedAntigravityScript(),
    generatedAntigravityQueue(),
  ])
    writeFileSync(path, text);
}
