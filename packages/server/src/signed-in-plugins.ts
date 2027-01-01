/**
 * The plugins of a server whose harnesses sign in to it themselves. They hold no token, header or
 * option: each is this server's address, the block, and (Claude Code) the hooks that hand their
 * event to the server over the connection the harness has signed in, which is why the open
 * edition's plugin, whose configured Authorization header would stop Claude Code signing in by
 * OAuth, is not used. Made here from the server's own public address, so they cannot differ from
 * the server that serves them.
 */
import { readFileSync } from "node:fs";
import { SERVER_NAME } from "@uketsugi/contracts";
import { CLAUDE_CODE, HOOK_TOOL, PLUGIN_NAME } from "./connect.ts";
import { CLAUDE_CODE_TELLING } from "./telling.ts";

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/**
 * What a plugin of the folder says of itself, its name and its address, read from the folder's own
 * manifest: `manifest` is that file's path under `plugins/`. The description is this server's own,
 * and the version is left out, since the folder's is stamped at a build.
 */
function aboutOf(manifest: string): { name: string; description: string; homepage: string } {
  const { name, homepage } = JSON.parse(
    readFileSync(new URL(`../plugins/${manifest}`, import.meta.url), "utf8"),
  ) as { name: string; homepage: string };
  return {
    name,
    description: "Memory and task handoff for the agents of the person who uses it.",
    homepage,
  };
}

/**
 * A hook that hands the server the fields it reads of the event, each as Claude Code fills it in.
 * Claude Code names a plugin's server `plugin:<plugin>:<server>`. `onFailure: "continue"`: a memory
 * that does not answer never stops the call or the turn it was told of (from 2.1.353 a hook of
 * this kind may otherwise block the call it guards).
 */
const tell = (event: string, fields: readonly string[]) => ({
  type: "mcp_tool",
  server: `plugin:${PLUGIN_NAME}:${SERVER_NAME}`,
  tool: HOOK_TOOL,
  input: {
    hook_event_name: event,
    ...Object.fromEntries(["session_id", ...fields].map((field) => [field, `\${${field}}`])),
  },
  timeout: CLAUDE_CODE_TELLING.hookWaitsSeconds,
  onFailure: "continue",
});

/**
 * Each plugin's files by path, for the server at `origin`, under the id of the harness (`HARNESSES`) it is for. Not hooked, on purpose: `SessionEnd`
 * (in an interactive session it prints an error at every exit, even when all is well) and
 * `SessionStart` as a call of the server (Claude Code skips those at launch), so the block is
 * printed from a file at the start and the brief comes with the session's first call.
 */
export function signedInPlugins(
  origin: string,
  block: string,
): Record<string, Record<string, string>> {
  const url = `${origin}/mcp`;
  return {
    [CLAUDE_CODE]: {
      ".claude-plugin/plugin.json": json({
        ...aboutOf("claude-code/.claude-plugin/plugin.json"),
        mcpServers: { [SERVER_NAME]: { type: "http", url } },
      }),
      "block.md": block,
      "hooks/hooks.json": json({
        hooks: {
          SessionStart: [
            {
              hooks: [
                { type: "command", command: "cat", args: ["${CLAUDE_PLUGIN_ROOT}/block.md"] },
              ],
            },
          ],
          PreToolUse: [
            {
              matcher: `mcp__plugin_${PLUGIN_NAME}_${SERVER_NAME}__.*`,
              hooks: [tell("PreToolUse", ["tool_use_id"])],
            },
          ],
          Stop: [{ hooks: [tell("Stop", ["last_assistant_message"])] }],
        },
      }),
    },
    antigravity: {
      "plugin.json": json(aboutOf("antigravity/plugin.json")),
      "mcp_config.json": json({ mcpServers: { [SERVER_NAME]: { url } } }),
      "rules/AGENTS.md": block,
    },
  };
}
