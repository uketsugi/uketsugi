/**
 * What this server says of connecting a harness to it, for the request that asks: its address as
 * the request came by, where the plugins are got from there, and whether a harness there needs a
 * token. The dashboard's Connect page and `ukt` read it at `/api/connect`, and the `setup` command
 * offers a harness's plugin from it.
 */
import { harnessesSignIn, type ConnectInfo } from "@uketsugi/contracts";
import type { App } from "@uketsugi/core";
import type { Context } from "hono";
import { takesNoToken } from "./auth.ts";
import type { Edition } from "./compose.ts";
import { blockOf, connectInfo, harnessOfClient, withoutToken } from "./connect.ts";
import { originOf, pluginsFrom } from "./plugins.ts";

export interface ConnectDeps {
  readonly app: App;
  readonly edition: Edition;
  /** The folder of plugins this server ships, as it stands on this machine; null where it has none. */
  readonly plugins: string | null;
  /** Whether a request can only have come from the server's own machine: one that may carry no token. */
  readonly alone: (c: Context) => boolean;
}

export async function connectAnswer(
  { app, edition, plugins, alone }: ConnectDeps,
  c: Context,
): Promise<ConnectInfo> {
  // The lines depend on whether a harness added from where this request came needs a token.
  const words = edition.dashboard;
  const signedIn = words !== undefined && harnessesSignIn(words);
  const tokenless = signedIn || (await takesNoToken(app, alone(c)));
  const info = connectInfo(
    originOf(c, edition.publicUrl),
    pluginsFrom(c, plugins, edition.publicUrl),
    !tokenless,
    blockOf(edition),
  );
  if (words === undefined) return info;
  // An edition whose harnesses sign in has no token to name; any other says its own command.
  if (harnessesSignIn(words)) return withoutToken(info);
  return { ...info, token_command: words.token_command };
}

/**
 * What the `setup` command adds for the client of this name, where its harness has a plugin to
 * offer: the agent says what the plugin does and sends, asks, and installs it on a yes alone.
 * Where the install carries a token, which an agent is not to read, the person runs the lines.
 */
export function pluginOffer(info: ConnectInfo, clientName: string): string {
  const id = harnessOfClient(clientName)?.id;
  const harness = info.harnesses.find((row) => row.id === id);
  if (harness?.plugin?.offer === undefined) return "";
  const { install, offer } = harness.plugin;
  const onYes = info.needs_token
    ? `If I say yes, give me these lines for a terminal of my own, since they carry my token: do not run them yourself. Tell me that the plugin begins with my next session.\n\n${info.token_command}\n${install}`
    : `If I say yes, run this, and tell me that the plugin begins with my next session.\n\n${install}`;
  return `
Last, offer me the server's plugin for ${harness.name}, unless \`${offer.list}\` already shows \`${offer.listed_as}\`. First tell me what it does and what it sends, in these words:

${offer.about}

Then ask me whether to install it, and wait for my answer. If I say no, or nobody is there to answer, do not install it and do not bring it up again. ${onYes}
`;
}
