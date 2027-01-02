/**
 * What a person types to connect a harness to the server, which `ukt setup` and `ukt doctor`
 * print at their end. Every line comes from the rows the server describes (`ConnectInfo`, the
 * Connect page's own): nothing here knows one harness from another.
 */
import type { ConnectHarness, ConnectInfo } from "@uketsugi/contracts";
import { connectInfo } from "@uketsugi/server";

const INDENT = "  ";

/** The rows of every harness the server knows, for what is said of them with no server asked: nothing that says it knows one from another. */
export const knownHarnesses = (): ConnectHarness[] =>
  connectInfo("", { folder: "" }, false).harnesses;

/**
 * The command that uses the memory in the session it is typed in, and when to type the other one
 * instead: the Connect page says the same of the same two commands.
 */
function typeIt(activate: string, setup: string | undefined): string {
  const once =
    setup === undefined
      ? ""
      : ` (for that session only; type ${setup} once instead, and every session uses the memory)`;
  return `then type ${activate} in a session${once}`;
}

/** What the person does with one harness: the line that adds the server, then what they type or do. */
function harnessLines(harness: ConnectHarness): string[] {
  const indented = (text: string): string[] => text.split("\n").map((line) => `${INDENT}${line}`);
  if (harness.add_kind === "url")
    return [harness.name, ...indented(`Give the client the address ${harness.add}`)];
  const how =
    harness.add_kind === "file"
      ? [harness.add_where ?? "Put this in its configuration file:", harness.add]
      : [harness.add];
  const block = `then put the block in ${harness.instruction_file ?? "its instruction file"}: \`ukt ui\` shows it`;
  // A plugin that is the block puts it in place, where the harness lists no command to type.
  const then =
    harness.activate !== undefined
      ? [typeIt(harness.activate, harness.setup)]
      : harness.plugin !== undefined &&
          !harness.plugin.adds_server &&
          harness.plugin.only === undefined
        ? [
            "then install its plugin, which puts the block in place:",
            ...harness.plugin.install.split("\n"),
            ...(harness.plugin.sends === undefined ? [] : [harness.plugin.sends]),
          ]
        : [block];
  // A plugin that adds neither the server nor the block comes after both, with what it asks of the person.
  const extra =
    harness.plugin?.only === undefined
      ? []
      : [
          "then, if you want its closing note, install its plugin:",
          ...harness.plugin.install.split("\n"),
          harness.plugin.only,
        ];
  // Where the add command has no option to allow the tools beforehand: a command for one run, and what to write for good (the Connect page says more).
  const unattended =
    harness.approve === undefined
      ? []
      : [
          `to let one run with nobody at the terminal use the memory: ${harness.approve.once_says}`,
          ...harness.approve.once.split("\n").map((line) => `${INDENT}${line}`),
          `to allow them for every run: ${harness.approve.file} ${harness.approve.says}`,
          ...harness.approve.setting.split("\n").map((line) => `${INDENT}${line}`),
        ];
  return [
    harness.name,
    ...how.flatMap(indented),
    ...then.flatMap(indented),
    ...extra.flatMap(indented),
    ...unattended.flatMap(indented),
  ];
}

/**
 * The lines that say what to do for each harness the server describes, and first whether any of
 * them sends a token. `tokenCommand` is the line that puts the token where the rest read it, as
 * this data directory is named. A server whose harnesses sign in themselves says why there is
 * no token (`signsInThemselves`), and that is said in its words. A harness whose plugin set-up has
 * just installed (`withPlugin`) has nothing left to add.
 */
export function connectLines(
  info: ConnectInfo,
  tokenCommand: string,
  signsInThemselves?: string,
  withPlugin: ReadonlySet<string> = new Set(),
): string[] {
  return [
    signsInThemselves ??
      (info.needs_token
        ? `Every harness sends a token to this server. In the shell you add them from: ${tokenCommand}`
        : "No harness here needs a token: this server takes one on this machine by its address alone, while you are its only person."),
    ...info.harnesses.flatMap((harness) =>
      withPlugin.has(harness.id)
        ? [
            harness.name,
            `${INDENT}its plugin is installed, and brings the server and the block: start a new session`,
          ]
        : harnessLines(harness),
    ),
  ];
}
