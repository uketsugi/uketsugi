/**
 * Writes what a plugin carries that another file or the server's code says: the rule Antigravity's
 * plugin carries, which is the block, and Grok's and Codex's copies of the script Claude Code's plugin sends with
 * (Grok copies a plugin's folder alone, links left out, so the script is there as a file). `pnpm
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

/** Grok's copy of the script, as it is now, and the path it belongs at. */
export function generatedGrokScript(): { path: string; text: string } {
  return { path: fileURLToPath(GROK_SCRIPT_URL), text: readFileSync(SCRIPT_URL, "utf8") };
}

/** Codex's copy of the script, as Grok's is. */
export function generatedCodexScript(): { path: string; text: string } {
  return { path: fileURLToPath(CODEX_SCRIPT_URL), text: readFileSync(SCRIPT_URL, "utf8") };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const { path, text } of [generatedRule(), generatedGrokScript(), generatedCodexScript()])
    writeFileSync(path, text);
}
