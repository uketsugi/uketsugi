/**
 * Set-up's offer of a harness's plugin, the one thing it does to a harness, and only on the
 * person's yes to that question: they are told what the plugin does and sends, then asked. `--yes`
 * is no answer to it, since the plan does not name it. Which harness has a plugin to offer, the
 * words and the commands are the server's rows (`ConnectInfo`).
 */
import type { ConnectInfo } from "@uketsugi/contracts";
import { readToken, type Home } from "./home.ts";
import { dirFlag } from "./program.ts";
import { lastLine, type Io } from "./report.ts";
import type { SetupOptions } from "./setup-parts.ts";

export interface Offered {
  /** The harnesses, by id, whose plugin was installed: nothing is left to type for them. */
  readonly installed: ReadonlySet<string>;
  /** What there is to say of the offer above the lines for each harness. */
  readonly lines: readonly string[];
}

/** How long a harness is waited for to say which plugins it has: it is asked about nothing else. */
const LIST_WITHIN_MS = 20_000;

/** Runs a plugin's install lines, which read the token from the environment where the server takes one; null once done, else why not. */
async function failedToInstall(
  io: Io,
  env: NodeJS.ProcessEnv,
  home: Home,
  { needs_token, token_env }: ConnectInfo,
  install: string,
): Promise<string | null> {
  const token = needs_token ? await readToken(home) : null;
  const given = token === null || token_env === undefined ? env : { ...env, [token_env]: token };
  const ran = await io.run("sh", ["-ec", install], { env: given });
  if (ran === null) return "there is no shell to run it";
  return ran.code === 0 ? null : lastLine(ran);
}

/** Offers each plugin the server's rows have an offer for, where its harness is on this machine and does not have it. */
export async function offerPlugins(
  io: Io,
  env: NodeJS.ProcessEnv,
  home: Home,
  options: SetupOptions,
  info: ConnectInfo,
): Promise<Offered> {
  const installed = new Set<string>();
  const lines: string[] = [];
  const ask = io.interactive && options.json !== true && options.yes !== true;
  for (const { id, name, plugin } of info.harnesses) {
    if (plugin?.offer === undefined) continue;
    if (!ask) {
      lines.push(
        `${name} has a plugin as well: \`ukt setup${dirFlag(options)}\` at a terminal says what it does and sends, and asks before it installs it.`,
      );
      continue;
    }
    const { about, list, listed_as } = plugin.offer;
    const listed = await io.run("sh", ["-c", list], { env, within: LIST_WITHIN_MS });
    if (listed?.code !== 0 || listed.stdout.includes(listed_as)) continue;
    io.err(`${name} has a plugin. ${about}`);
    if (!(await io.confirm(`Install the plugin in ${name}?`))) continue;
    const why = await failedToInstall(io, env, home, info, plugin.install);
    if (why === null) installed.add(id);
    else
      lines.push(`The plugin was not installed in ${name}: ${why}. The lines below do without it.`);
  }
  return { installed, lines };
}
