/**
 * The verbs of whoever runs a server that several people use: `people` (who is on it, and each
 * credential's kind, label, when it was made and when it was last used), `invite` (a person with
 * a token for their harness and a key for themselves, or one more of either) and `revoke` (end
 * one credential). Each asks the running server with the host's own secret, which is kept in the
 * data directory and given to no harness; a person's token, the operator's own included, is not
 * enough for any of them.
 */
import { minute, plain, TOKEN_ENV, type ApiPerson, type Invitation } from "@uketsugi/contracts";
import { resolveHome } from "./home.ts";
import type { Program } from "./program.ts";
import { CliFailure, confirmPlan, plural, type Io, type Report } from "./report.ts";
import { connectAsHost, invite, people, removePerson, revoke } from "./server-client.ts";

interface PeopleOptions {
  readonly dataDir?: string;
  readonly json?: boolean;
}

/** An instant to the minute, in UTC; `never` for one that has not come. */
const when = (at: string | null): string => (at === null ? "never" : minute(at));

/** What each kind of credential is called where a person reads it. */
const KIND = { agent: "harness token", person: "dashboard key" } as const;

function personLines(person: ApiPerson): string[] {
  const tokens = person.tokens.map((token) => {
    const state =
      token.revoked_at === null
        ? `last used ${when(token.last_used_at)}`
        : `revoked ${when(token.revoked_at)}`;
    return `  ${token.id}  ${KIND[token.kind]}  "${plain(token.label)}"  made ${when(token.created_at)}  ${state}`;
  });
  return [plain(person.name), ...(tokens.length === 0 ? ["  no credential"] : tokens)];
}

/** `ukt people`: everyone on the server, each with their credentials. No secret is shown, only what names it. */
export async function listPeople(options: PeopleOptions, env: NodeJS.ProcessEnv): Promise<Report> {
  const listed = await people(await connectAsHost(resolveHome(options.dataDir, env)));
  const alone = listed.people.length === 1;
  return {
    data: { ...listed },
    lines: [
      ...listed.people.flatMap(personLines),
      // The first invitation also names whoever runs the server, as the others will see them.
      ...(alone
        ? [
            "Nobody else is on this server. Add a person with: ukt invite <name> --operator-name <your name>",
          ]
        : []),
    ],
  };
}

export interface InviteOptions extends PeopleOptions {
  /** What the credential is for, for example the machine it goes on. */
  readonly label?: string;
  /** The operator's own name, as others will see it: needed before the first person is added. */
  readonly operatorName?: string;
  /** For a person who is already there: one more harness token. */
  readonly token?: boolean;
  /** For a person who is already there: one more dashboard key. */
  readonly key?: boolean;
}

/** What to do with each secret, said where it is printed: the two are easy to mix up and must not be. */
function secretLines({ kind, id, secret }: Invitation["issued"][number]): string[] {
  const what =
    kind === "agent"
      ? `Harness token: it goes in their harness as its bearer token (${TOKEN_ENV}).`
      : "Dashboard key: theirs alone. It signs them in to the dashboard and must not go in a harness.";
  return [what, `  ${secret}`, `  its id is ${id}: \`ukt revoke ${id}\` ends it`];
}

/** `ukt invite <name>`: adds a person, or with `--token` or `--key` gives a person who is there one more credential. */
export async function invitePerson(
  name: string,
  options: InviteOptions,
  env: NodeJS.ProcessEnv,
): Promise<Report> {
  if (options.token === true && options.key === true)
    throw new CliFailure({
      what: "--token and --key were both given.",
      meaning: "Nothing was issued: one command issues one more credential.",
      next: "Run the command once with --token and once with --key.",
    });
  const another = options.token === true ? "agent" : options.key === true ? "person" : undefined;
  const server = await connectAsHost(resolveHome(options.dataDir, env));
  const invited = await invite(server, {
    name,
    ...(another === undefined ? {} : { another }),
    ...(options.label === undefined ? {} : { label: options.label }),
    ...(options.operatorName === undefined ? {} : { operator_name: options.operatorName }),
  });
  const { person } = invited;
  // The first person added ends the time a harness on the server's own machine needed no token.
  const first = invited.added && (await people(server)).people.length === 2;
  const nowTokens = [
    "",
    "Every harness now sends a token, yours included. If you added one by the server's address",
    "alone, it is refused until you add it again with your token: `ukt token` prints it.",
  ];
  const howTo = [
    "",
    `Give ${person} both, and this server's address. They:`,
    "  1. sign in to the dashboard at the server's address with the dashboard key;",
    "  2. connect their harness with the harness token: the Connect page there shows the lines to run;",
    "  3. choose, on Projects, which projects to share. Until they do, each is private to them.",
  ];
  return {
    data: { ...invited },
    lines: [
      invited.added ? `Added ${person}.` : `Issued to ${person}, who was here already.`,
      "Each secret is shown this once.",
      ...invited.issued.flatMap(secretLines),
      ...(invited.added ? howTo : []),
      ...(first ? nowTokens : []),
    ],
  };
}

/** `ukt revoke <id>`: ends one credential. Every other one, of that person and of anyone else, goes on working. */
export async function revokeToken(
  tokenId: string,
  options: PeopleOptions,
  env: NodeJS.ProcessEnv,
): Promise<Report> {
  const done = await revoke(await connectAsHost(resolveHome(options.dataDir, env)), tokenId);
  return {
    data: { ...done },
    lines: [
      done.revoked
        ? `${done.id} no longer works. Nothing else was touched.`
        : `${done.id} was revoked already.`,
    ],
  };
}

export interface RemoveOptions extends PeopleOptions {
  readonly yes?: boolean;
}

/** `ukt remove <name>`: takes a person off the server and ends every credential of theirs. */
export async function removeOne(
  io: Io,
  name: string,
  options: RemoveOptions,
  env: NodeJS.ProcessEnv,
): Promise<Report> {
  const server = await connectAsHost(resolveHome(options.dataDir, env));
  const listed = (await people(server)).people;
  const person = listed.find(
    (each) => each.name.trim().toLowerCase() === name.trim().toLowerCase(),
  );
  if (person === undefined)
    throw new CliFailure({
      what: `Nobody called ${name} is on this server.`,
      meaning: "Nothing was changed.",
      next: "Run `ukt people` and pass a name as it is listed there.",
    });
  // Whoever runs the server is refused with the server's own words, before any plan is shown.
  if (person.operator) await removePerson(server, person.id);
  const live = person.tokens.filter((token) => token.revoked_at === null).length;
  await confirmPlan(
    io,
    [
      `This removes ${plain(person.name)} from this server and ends their ${plural(live, "live credential")}.`,
      "What they shared stays, under their name. What was private to them stays and nobody can reach it.",
      listed.length === 2
        ? "You are then the only person here, and the harnesses on this machine need no token again."
        : `${listed.length - 1} people are then left, so every harness still sends a token.`,
    ],
    options,
  );
  const done = await removePerson(server, person.id);
  return {
    data: { ...done },
    lines: [
      `Removed ${plain(done.name)}. ${plural(done.credentials_ended, "credential")} ended.`,
      listed.length === 2
        ? "Nobody else is on this server: a harness on this machine needs no token again."
        : `${listed.length - 1} people are on this server: every harness still sends a token.`,
    ],
  };
}

/** Adds `people`, `invite`, `remove` and `revoke` to the program. */
export function peopleVerbs({ io, env, verb, run }: Program): void {
  verb("people", "list everyone on this server and their credentials").action(
    (options: PeopleOptions) => run("people", options, () => listPeople(options, env)),
  );
  verb("invite", "add a person: a token for their harness and a key for their dashboard")
    .argument("<name>", "the person's name, as others see it beside what they share")
    .option("--token", "for a person who is already here: one more harness token")
    .option("--key", "for a person who is already here: one more dashboard key")
    .option("--label <label>", "what the credential is for, for example the machine it goes on")
    .option(
      "--operator-name <name>",
      "your own name, as others will see it; needed before the first person is added",
    )
    .action((name: string, options: InviteOptions) =>
      run("invite", options, () => invitePerson(name, options, env)),
    );
  verb("remove", "take a person off this server and end every credential of theirs")
    .argument("<name>", "the person's name, as `ukt people` lists it")
    .option("--yes", "do not ask before removing")
    .action((name: string, options: RemoveOptions) =>
      run("remove", options, () => removeOne(io, name, options, env)),
    );
  verb("revoke", "end one credential; every other one goes on working")
    .argument("<id>", "a credential's id, as `ukt people` lists it")
    .action((tokenId: string, options: PeopleOptions) =>
      run("revoke", options, () => revokeToken(tokenId, options, env)),
    );
}
