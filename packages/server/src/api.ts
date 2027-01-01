/**
 * `/api`: the dashboard's routes, the ones the host's command line calls and the one a harness's
 * hooks call (`hooks.ts`). The shapes are the contract's; every query and body is checked against
 * its schema by core, and every decision is a use case of core's. A request is a person's by its
 * bearer token, by the dashboard's cookie session, or as `/mcp` takes one that carries neither.
 *
 * Two kinds of route are narrower than that. What reaches every person's data or administers
 * the server (a snapshot of the store, people and their credentials, a sign-in code for the
 * operator) answers only a caller on this machine that sends the host's own secret, which no
 * harness is given. What only a person may do (choose how a project is treated, redact, correct or confirm a
 * fact, close a task, remove a session's note, delete or join a project, undo a merge, make a named
 * project) takes a signed-in browser, never a token.
 */
import { harnessesWithRoom } from "./harnesses.ts";
import { getConnInfo } from "@hono/node-server/conninfo";
import {
  harnessesSignIn,
  SIGN_IN_PATH,
  type HostProof,
  type SignInCode,
  type TokenReplaced,
} from "@uketsugi/contracts";
import {
  accountContents,
  activityReport,
  listNotes,
  checkModel,
  chooseTreatment,
  closeTask,
  addToGroup,
  handOver,
  leaveGroup,
  createNamedProject,
  deleteAccount,
  deleteProject,
  exportMine,
  renderMine,
  joinProjects,
  exportMarkdown,
  factDetail,
  invitePerson,
  listFacts,
  listGroups,
  listPeople,
  listProjects,
  listRulings,
  listWishes,
  listTasks,
  makeGroup,
  namePerson,
  projectContents,
  removeFromGroup,
  removeAllNotes,
  removeNote,
  removePerson,
  replaceTokens,
  revertRuling,
  revokeToken,
  taskDetail,
  type App,
  type AppPorts,
} from "@uketsugi/core";
import { factRoutes } from "./fact-routes.ts";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { every, some } from "hono/combine";
import { ipRestriction } from "hono/ip-restriction";
import {
  hostAuth,
  hostProof,
  takesNoToken,
  tokenAuth,
  type AuthEnv,
  type Operator,
  type SignIn,
} from "./auth.ts";
import type { Edition } from "./compose.ts";
import { onBody, onQuery, onRecord, query, body } from "./request.ts";
import { teamRoutes } from "./team-routes.ts";
import { blockOf, connectInfo, withoutToken } from "./connect.ts";
import { signInRoutes } from "./session-routes.ts";
import { wordsOf } from "./dashboard-words.ts";
import { errorHandler, failed, noSnapshot, notFound, personOnly, tooLarge } from "./errors.ts";
import { LOOPBACK_ADDRESSES } from "./guard.ts";
import { answerHookRequest, markReading } from "./hooks.ts";
import { originOf, pluginsFrom } from "./plugins.ts";
import { MAX_BODY_BYTES } from "./body-read.ts";
import { counted } from "./counted.ts";
import type { ToolUses } from "./tool-uses.ts";

export interface ApiDeps {
  readonly app: App;
  readonly ports: AppPorts;
  /** The edition: its name and the dashboard's words, for the capability descriptor, and what it says to a request nobody signed. */
  readonly edition: Edition;
  readonly signIn: SignIn;
  readonly onError: (error: unknown) => void;
  /** Whoever runs this server. Left out, nobody does, and its routes for them do not exist. */
  readonly operator?: Operator;
  /** Which conversation a harness's hook says a tool call belongs to. */
  readonly toolUses: ToolUses;
  /** The folder of plugins this server ships, as it stands on this machine; null where it has none. */
  readonly plugins: string | null;
  /** A copy of the whole store while it serves, where the store's host can make one. */
  readonly snapshot?: () => Promise<Blob>;
  /** Whether a request can only have come from the server's own machine: one that may carry no token. */
  readonly alone: (c: Context) => boolean;
}

/** A caller on this machine, by the address the connection comes from. */
const onThisMachine = ipRestriction(getConnInfo, { allowList: [...LOOPBACK_ADDRESSES] });

/** What the routes of a person's own are given: the app, its ports and edition, and the session check. */
type PersonRouteArgs = [
  api: Hono<AuthEnv>,
  deps: Pick<ApiDeps, "ports" | "edition" | "signIn">,
  inPerson: MiddlewareHandler<AuthEnv>,
];

/** The groups of an organization: made, filled and emptied by its administrator, and its invitation link where the edition has one. */
function groupRoutes(...[api, { ports, edition, signIn }, inPerson]: PersonRouteArgs): void {
  const { joinLink, joining, metering } = edition;
  if (joinLink !== undefined)
    teamRoutes(api, { ports, signIn, joinLink, joining, metering }, inPerson);
  api.post(
    "/groups",
    inPerson,
    ...onBody("GroupNamed", (caller, _id, said) => makeGroup(ports, caller, said), 201),
  );
  api.post(
    "/groups/:name/members",
    inPerson,
    ...onBody("GroupMember", (caller, id, said) => addToGroup(ports, caller, id, said)),
  );
  api.post(
    "/groups/:name/leave",
    inPerson,
    onRecord((caller, name) => leaveGroup(ports, caller, name)),
  );
  api.post(
    "/administrator",
    inPerson,
    ...onBody("AdministratorHandover", (caller, _id, said) => handOver(ports, caller, said)),
  );
  const moves = joinLink !== undefined;
  api.post("/groups/:name/members/:person/remove", inPerson, async (c) =>
    c.json(
      await removeFromGroup(
        ports,
        c.get("caller"),
        c.req.param("name"),
        c.req.param("person"),
        moves,
      ),
    ),
  );
}

/** What only a person may do and only some editions offer: deleting the account, and buying plans. */
function editionPersonRoutes(...[api, { ports, edition }, inPerson]: PersonRouteArgs): void {
  if (edition.billing !== undefined) api.route("/billing", edition.billing({ inPerson, body }));
  if (edition.personalData !== undefined) {
    api.delete(
      "/account",
      inPerson,
      ...onBody("AccountDeletion", (caller, _id, said) => deleteAccount(ports, caller, said)),
    );
  }
}

/**
 * What only a person may do: each takes the session of a signed-in browser, whatever token the
 * request also carries. A browser is signed in by something no harness holds, so no agent does
 * any of these for its person.
 */
function inPersonRoutes(api: Hono<AuthEnv>, { ports, signIn, edition }: ApiDeps): void {
  // A request that carries a token is told that a token is not enough. One with none is a page whose
  // session ended (a restart ends every one): it is answered as signed out, which the page says.
  const signedIn: MiddlewareHandler<AuthEnv> = (c, next) =>
    signIn.loginOf(c) === null && c.req.header("authorization") !== undefined
      ? Promise.resolve(failed(c, personOnly()))
      : next();
  const inPerson = every(signedIn, signIn.cookieAuth, counted(edition.metering));
  api.post(
    "/projects/choice",
    inPerson,
    ...onBody("ProjectChoiceRequest", (caller, _id, said) =>
      chooseTreatment(ports, caller, said, wordsOf(edition).add_person),
    ),
  );
  groupRoutes(api, { ports, edition, signIn }, inPerson);
  // Only the person at the dashboard says whether a model reads them: a token cannot.
  const { reading } = edition;
  if (reading !== undefined) {
    api.post("/reading", inPerson, body("ReadingSet"), async (c) =>
      c.json(await reading.set(c.get("caller"), c.req.valid("json").on)),
    );
  }
  api.post("/name", inPerson, body("PersonName"), (c) =>
    namePerson(ports, c.get("caller"), c.req.valid("json").name).then(() => c.body(null, 204)),
  );
  api.post(
    "/projects/join",
    inPerson,
    ...onBody("ProjectJoin", (caller, _id, said) => joinProjects(ports, caller, said)),
  );
  api.post(
    "/projects",
    inPerson,
    ...onBody(
      "NewProjectRequest",
      (caller, _id, said) => createNamedProject(ports, caller, said),
      201,
    ),
  );
  factRoutes(api, ports, inPerson);
  api.post(
    "/tasks/:id/close",
    inPerson,
    onRecord((caller, id) => closeTask(ports, caller, id)),
  );
  api.delete(
    "/notes",
    inPerson,
    onRecord((caller) => removeAllNotes(ports, caller)),
  );
  api.delete(
    "/sessions/:id/note",
    inPerson,
    onRecord((caller, id) => removeNote(ports, caller, id)),
  );
  api.delete(
    "/projects",
    inPerson,
    ...onBody("ProjectNamed", (caller, _id, said) => deleteProject(ports, caller, said)),
  );
  editionPersonRoutes(api, { ports, edition, signIn }, inPerson);
  api.post(
    "/rulings/:id/revert",
    inPerson,
    onRecord((caller, id) => revertRuling(ports, caller, id)),
  );
}

/**
 * `/host-proof`, asked before the secret is sent, so by nobody yet: the answer shows the secret
 * to no one. The server answers it from the moment it listens, before its store is open.
 */
export function hostProofRoute(api: Hono<AuthEnv>, key: string): void {
  api.get("/host-proof", onThisMachine, query("HostProofParams"), (c) => {
    const proof: HostProof = { proof: hostProof(key, c.req.valid("query").challenge) };
    return c.json(proof);
  });
}

/**
 * The routes of whoever runs the server: what reaches every person's data, who may sign in,
 * whether the language model they configured answers, and a sign-in code for the operator
 * themselves. Each needs the host's own secret, from this
 * machine: a person's token is not it, the operator's own harness token included. A server with
 * no operator has none of these.
 */
function operatorRoutes(api: Hono<AuthEnv>, deps: ApiDeps): void {
  const { ports, operator, signIn, snapshot } = deps;
  if (operator === undefined || operator.key === "") return;
  hostProofRoute(api, operator.key);
  const fromOperator = every(onThisMachine, hostAuth(operator));
  api.post("/sign-in-codes", fromOperator, (c) => {
    const { code, expiresAt } = signIn.mint(c.get("caller"));
    const link = new URL(SIGN_IN_PATH, c.req.url);
    link.searchParams.set("code", code);
    const minted: SignInCode = { code, url: link.href, expires_at: expiresAt.toISOString() };
    return c.json(minted);
  });
  api.post("/token/rotate", fromOperator, async (c) => {
    const replaced: TokenReplaced = await replaceTokens(ports, c.get("caller"));
    return c.json(replaced);
  });
  api.get("/backup", fromOperator, async (c) => {
    if (snapshot === undefined) return failed(c, noSnapshot());
    c.header("Content-Type", "application/gzip");
    return c.body((await snapshot()).stream());
  });
  // Asks the provider one small question, which costs its operator a few tokens: theirs to ask.
  api.post("/model-check", fromOperator, async (c) => c.json(await checkModel(ports)));
  api.post("/people/:id/remove", fromOperator, async (c) => {
    const gone = await removePerson(ports, c.get("caller"), c.req.param("id"));
    return c.json(gone);
  });
  api.get("/people", fromOperator, async (c) => c.json(await listPeople(ports, c.get("caller"))));
  api.post("/people", fromOperator, body("InviteRequest"), async (c) =>
    c.json(await invitePerson(ports, c.get("caller"), c.req.valid("json")), 201),
  );
  api.post("/tokens/:id/revoke", fromOperator, async (c) =>
    c.json(await revokeToken(ports, c.get("caller"), c.req.param("id"))),
  );
}

/** `/connect`: the lines that add the server, by where the request came from. */
function connectRoute(api: Hono<AuthEnv>, deps: ApiDeps): void {
  api.get("/connect", async (c) => {
    // A plugin's start hook asks this, and reads from the answer whether a model reads its person's sessions.
    await markReading(deps, c);
    // The lines depend on whether a harness added from where this request came needs a token.
    const words = deps.edition.dashboard;
    const signedIn = words !== undefined && harnessesSignIn(words);
    const tokenless = signedIn || (await takesNoToken(deps.app, deps.alone(c)));
    const info = connectInfo(
      originOf(c, deps.edition.publicUrl),
      pluginsFrom(c, deps.plugins, deps.edition.publicUrl),
      !tokenless,
      blockOf(deps.edition),
    );
    if (words === undefined) return c.json(info);
    // An edition whose harnesses sign in has no token to name; any other says its own command.
    if (harnessesSignIn(words)) return c.json(withoutToken(info));
    return c.json({ ...info, token_command: words.token_command });
  });
}

/**
 * What the dashboard and an agent's token both reach, as whoever the request acts as: every read,
 * and what a harness's hooks send of its own session.
 */
function personRoutes(api: Hono<AuthEnv>, deps: ApiDeps): void {
  const { ports } = deps;
  connectRoute(api, deps);
  api.get(
    "/facts",
    ...onQuery("FactListParams", (caller, _id, said) => listFacts(ports, caller, said)),
  );
  api.get(
    "/facts/:id",
    onRecord((caller, id) => factDetail(ports, caller, id)),
  );
  api.get(
    "/tasks",
    ...onQuery("TaskListParams", (caller, _id, said) => listTasks(ports, caller, said)),
  );
  api.get(
    "/tasks/:id",
    onRecord((caller, id) => taskDetail(ports, caller, id)),
  );
  api.get("/wishes", async (c) =>
    c.json(await listWishes(ports, c.get("caller"), harnessesWithRoom())),
  );
  api.get("/rulings", async (c) => c.json(await listRulings(ports, c.get("caller"))));
  api.get(
    "/activity",
    ...onQuery("ActivityParams", (caller, _id, said) => activityReport(ports, caller, said)),
  );
  api.get(
    "/notes",
    ...onQuery("NoteListParams", (caller, _id, said) => listNotes(ports, caller, said)),
  );
  api.get("/projects", async (c) => c.json(await listProjects(ports, c.get("caller"))));
  api.get("/groups", async (c) => c.json(await listGroups(ports, c.get("caller"))));
  const { usage, messages } = deps.edition;
  api.get("/messages", async (c) => {
    try {
      return c.json((await messages?.shown(c.get("caller"))) ?? []);
    } catch (error) {
      // A page is never failed by a message that cannot be read.
      deps.onError(error);
      return c.json([]);
    }
  });
  if (usage !== undefined) api.get("/usage", async (c) => c.json(await usage(c.get("caller"))));
  const { reading } = deps.edition;
  if (reading !== undefined) {
    api.get("/reading", async (c) => c.json(await reading.shown(c.get("caller"))));
  }
  api.get(
    "/projects/contents",
    ...onQuery("ProjectNamed", (caller, _id, said) => projectContents(ports, caller, said)),
  );
  api.get(
    "/account/contents",
    onRecord((caller) => accountContents(ports, caller)),
  );
  api.get("/export/mine", query("ExportMineParams"), async (c) => {
    const mine = await exportMine(ports, c.get("caller"));
    const { format } = c.req.valid("query");
    c.header(
      "Content-Disposition",
      `attachment; filename="uketsugi-export.${format === "markdown" ? "md" : "json"}"`,
    );
    if (format === "markdown") {
      c.header("Content-Type", "text/markdown; charset=utf-8");
      return c.body(renderMine(mine));
    }
    return c.json(mine);
  });
  api.get("/export", query("ExportParams"), async (c) => {
    const files = await exportMarkdown(ports, c.get("caller"), c.req.valid("query").project);
    c.header("Content-Type", "text/markdown; charset=utf-8");
    c.header("Content-Disposition", 'attachment; filename="uketsugi-export.md"');
    return c.body(files.map((file) => file.content).join("\n"));
  });
  api.post("/hooks/claude-code", body("ClaudeCodeHook"), async (c) =>
    c.json(await answerHookRequest(deps, c, c.req.valid("json"))),
  );
}

/** The whole of `/api`, to be mounted under that path. */
export function apiRoutes(deps: ApiDeps): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>();
  api.onError(errorHandler(deps.onError));
  api.use(
    "*",
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => failed(c, tooLarge(MAX_BODY_BYTES), 413),
    }),
  );
  api.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });
  signInRoutes(api, deps);
  inPersonRoutes(api, deps);
  operatorRoutes(api, deps);
  api.use("*", some(tokenAuth(deps.app, deps.alone), deps.signIn.cookieAuth));
  api.use("*", counted(deps.edition.metering));
  personRoutes(api, deps);
  api.all("*", notFound);
  return api;
}
