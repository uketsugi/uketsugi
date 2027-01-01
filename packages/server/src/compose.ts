/**
 * The HTTP server and its one composition function. `composeServer` builds the whole app from
 * its ports; an edition with another identity passes its own port and reassembles nothing. This
 * package holds no business rule: every decision is core's.
 *
 * In order, a request meets: the guard (Host, Origin and fetch metadata, on every route) and the
 * response headers; then `/healthz`, `/mcp` behind a bearer token (which one person on their own
 * machine need not send, see `auth.ts`), `/sign-in` (a one-time code,
 * or the person's dashboard key), `/api`, the plugins a harness fetches (`/plugins`), and last the
 * dashboard's built files, with `index.html` for a deep link.
 */
import { existsSync } from "node:fs";
import type { Server as NodeServer } from "node:http";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { localhostAllowedHostnames } from "@modelcontextprotocol/server";
import {
  CONTRACT_VERSION,
  harnessesSignIn,
  SIGN_IN_PATH,
  type MessageList,
  type Reading,
  type Usage,
} from "@uketsugi/contracts";
import {
  createApp,
  createWorker,
  ModelError,
  type AppPorts,
  type Caller,
  type ClaimedJob,
  type JoinTerms,
  type DigestReport,
  type ToolFailure,
} from "@uketsugi/core";
import { Hono, type Context, type Handler as RouteHandler, type MiddlewareHandler } from "hono";
import { getPath } from "hono/utils/url";
import { bodyLimit } from "hono/body-limit";
import { watchConnections } from "./draining.ts";
import { checkEmbedder } from "./embedding.ts";
import { apiRoutes } from "./api.ts";
import { body } from "./request.ts";
import { refusedCalls, type RefusedCalls } from "./refused.ts";
import { createSignIn, sentByHost, tokenAuth, type AuthEnv, type Operator } from "./auth.ts";
import { errorHandler, failed, HARNESS_REFUSALS, type HarnessRefusals } from "./errors.ts";
import {
  DEFAULT_HOST,
  fromThisMachine,
  LOOPBACK_ADDRESSES,
  loopbackOfEvery,
  requestGuard,
  responseHeaders,
} from "./guard.ts";
import { createMcpEndpoint, type McpEndpoint } from "./mcp.ts";
import { counted } from "./counted.ts";
import { mcpBody } from "./mcp-body.ts";
import type { Metering } from "./metering.ts";
import { wordsOf, type DashboardWords } from "./dashboard-words.ts";
import { createPending, type Pending, type PendingOptions } from "./pending.ts";
import { blockOf, PLUGINS_PATH } from "./connect.ts";
import { connectAnswer, type ConnectDeps } from "./connect-answer.ts";
import { pluginRoutes, pluginsFolder, signedInPluginRoutes } from "./plugins.ts";
import { startingApp, type Starting } from "./starting.ts";
import { createToolUses } from "./tool-uses.ts";

/** What the server gives an edition's routes: what it cannot do without the server's own state. */
export interface EditionHost {
  /**
   * Signs the browser that sent this request in to the dashboard as a person the edition has
   * verified, and sets the session's cookie on the response the route then answers with.
   */
  openSession(c: Context, caller: Caller): void;
  /** A store for what the edition holds while a login is in progress, with the bound the server keeps it to. */
  pending<V>(options: PendingOptions): Pending<V>;
}

/** What the server gives an edition's routes of a signed-in person, mounted under `/api`. */
export interface PersonApi {
  /** Lets through only the dashboard's session, with its CSRF value on a change; no harness's token does. */
  readonly inPerson: MiddlewareHandler<AuthEnv>;
  /** Checks a JSON body against the contract's request of that name. */
  readonly body: typeof body;
}

/** What differs between editions of the server: its name, its words for what it refuses, and its own routes. */
export interface Edition {
  /** The edition's name in the capability descriptor. */
  readonly name: string;
  /**
   * The address people reach the server by, with no path. Where it is given it is the address of
   * the plugins and the Connect page's lines, as a proxy that ends TLS may hide it from the
   * request; left out, the address a request came by.
   */
  readonly publicUrl?: string;
  /** Where a browser begins to sign in, where the edition does it itself; the sign-in page's button goes there. */
  readonly loginPath?: string;
  /** Where a person writes to the people who run the server, shown on every page of the dashboard. Left out, there is no such line. */
  readonly contact?: string;
  readonly refusals: HarnessRefusals;
  /**
   * The block every harness is given (`blockWith`), where the edition's server is not its person's
   * to repair and item 4 says what is so instead of `ukt doctor`. Left out, the open edition's.
   */
  readonly block?: string;
  /** What a dashboard key no person owns is told. Left out, the open edition's words. */
  readonly unknownKey?: () => ToolFailure;
  /** What a request nobody signed is told, the sign-in page's first answer included. Left out, the open edition's words. */
  readonly signedOut?: () => ToolFailure;
  /** What a sign-in link (`GET /sign-in?code=`) that was used or has expired is told, as text. Left out, the open edition's words. */
  readonly staleCode?: string;
  /**
   * What the dashboard tells a person of getting in and of the token. Left out, the open edition's
   * words. The set it is given says which kind of way in the edition has: the token words, or the
   * sign-in words of an edition whose harnesses sign in themselves and are given no token.
   */
  readonly dashboard?: DashboardWords;
  /**
   * The edition's own routes, built once the server's sign-in exists. They are served on the
   * server's listener behind its request guard, with its response headers, and ahead of its own
   * routes. A route that does not answer lets the request fall through to them.
   */
  readonly routes?: (host: EditionHost) => Hono;
  /**
   * Where a person joins the organization of whoever invited them: the address that carries an
   * invitation's secret. An edition that signs people in itself has it, and its dashboard offers the
   * administrator the link (`POST /api/join-links`); left out, there is no such route.
   */
  readonly joinLink?: (secret: string) => string;
  /**
   * What the edition asks of a join, beside who may invite (`JoinTerms`): whether the person who
   * made an invitation still counts (the operator cutting somebody off ends it; a link of one who
   * does not count is a link that does not work), whether the team has a seat, and what joining
   * ends for the person. The press asks them under the locks of the move, inside the join's
   * transaction, and each is given the store's handle on it as its last argument and must read
   * through it, with no lock: another connection would hold a second one of the pool for every
   * join at once, and wait on rows the join holds. Left out, everybody counts and everybody fits.
   */
  readonly joining?: JoinTerms;
  /**
   * Where a person may delete their own account (`DELETE /api/account`), what the edition says of
   * its backups beside it. Left out, the edition has no such route: the person who runs the
   * server holds the data and ends it.
   */
  readonly personalData?: {
    readonly backups: string;
    /** What only this edition keeps of a person, each kind and how long, said beside what every server says. */
    readonly kept?: readonly { readonly what: string; readonly kept: string }[];
  };
  /**
   * The routes under `/api/billing`, where the edition sells plans: what a person is on and what
   * they may buy, and the way to the payment provider's pages. Left out, the edition sells none,
   * the capability descriptor says so, and the dashboard has no Plan page.
   */
  readonly billing?: (api: PersonApi) => Hono<AuthEnv>;
  /** What counts and limits use at each tool call (`metering.ts`). Left out, no call is counted or refused. */
  readonly metering?: Metering;
  /**
   * What a person has used of the day's limits and when they free (`GET /api/usage`), for an
   * edition that has limits, whether or not it sells plans. Left out, the dashboard shows none.
   */
  readonly usage?: (caller: Caller) => Promise<Usage>;
  /**
   * Whether the edition's model reads this person's sessions, and the person's way to say no for
   * themselves (`/api/reading`). The edition makes its model not serve a person who said no;
   * `set` deletes the turns that waited for it. Left out, the dashboard shows no switch.
   */
  readonly reading?: {
    shown(caller: Caller): Promise<Reading>;
    set(caller: Caller, on: boolean): Promise<Reading>;
  };
  /**
   * What the edition has to say to a person on every page of the dashboard (`GET /api/messages`).
   * One that cannot be read is logged and left out: it never fails a page. Left out, the route
   * answers an empty list.
   */
  readonly messages?: {
    shown(caller: Caller): Promise<MessageList>;
    /**
     * What to tell the person now, by their coding agent: under the agent's answer for a harness
     * whose plugin has a hook at the end of a turn (`you`), else with the session's first answer,
     * said to the agent about its person (`they`). Null where there is nothing, or where it was
     * said on its day. Asked at the end of every turn of every session, so it must cost nothing
     * where there is nothing to say. It marks the person told only if `to.gone()` is still false
     * when it is done, so that a reply nobody read uses nothing up.
     */
    readonly tell?: (
      caller: Caller,
      to: Listener,
    ) => Promise<{ readonly you: string; readonly they: string } | null>;
  };
}

/** Who would hear what a reply says: `attended` is false where no person watches the session; `gone` says whether the harness has stopped waiting for the reply. */
export interface Listener {
  readonly attended: boolean;
  readonly gone: () => boolean;
}

/** The open edition. */
const COMMUNITY: Edition = { name: "community", refusals: HARNESS_REFUSALS };

export interface ComposeOptions {
  /** Every port the server runs on. The caller opened them and closes them. */
  readonly ports: AppPorts;
  /** Told of every error no caller could act on, a failed job among them. Defaults to standard error. */
  readonly onError?: (error: unknown) => void;
  /**
   * Other hostnames the server is reached by, without ports. It always answers to the loopback
   * names and to each address it listens on; a request under any other name is refused.
   */
  readonly allowedHosts?: readonly string[];
  /** The folder of the dashboard's built files. Left out or missing, no page is served. */
  readonly webDir?: string;
  /** The folder of the plugins harnesses install. Left out or missing, none is offered or served. */
  readonly pluginsDir?: string;
  /**
   * Whoever runs this server: the person its routes over every person's data act as (a snapshot,
   * people and their credentials, a sign-in code), and the secret those routes need. Left out,
   * nobody is.
   */
  readonly operator?: Operator;
  /** A copy of the whole store while it serves, for the operator's backup. Left out, the server offers none. */
  readonly snapshot?: () => Promise<Blob>;
  /** Told of every session the model step has read, with what the reading did and cost: counts, never text. */
  readonly onDigest?: (report: DigestReport) => void;
  /** The edition this server is. Left out, the open one. */
  readonly edition?: Edition;
}

export interface Listening {
  readonly port: number;
  /**
   * The base URL, for example `http://127.0.0.1:7410`. An IPv6 address is in brackets, and a
   * listener on every address gives its loopback URL.
   */
  readonly url: string;
  /**
   * Whether the server can now be reached from beyond its own machine: it listens on an address
   * that is not a loopback one, or answers to a name of its own. Every caller then sends a token.
   */
  readonly beyond: boolean;
  close(): Promise<void>;
}

export interface UketsugiServer {
  /** Serves one request: the whole app as a web-standard handler. */
  fetch(request: Request): Response | Promise<Response>;
  /** What the server answers, by method and path, for a test that walks them all. */
  readonly routes: readonly { readonly method: string; readonly path: string }[];
  /** Listens on a host and port; port 0 takes a free one. */
  listen(options: { host?: string; port: number }): Promise<Listening>;
  /** Serves from a listener that has answered until now (`listenStarting`) and is the server's from here on. */
  takeOver(listener: StartingListener): Listening;
  /** Starts the job worker, which a listener handed over starts too. Calling it again changes nothing. */
  start(): void;
  /** Stops every listener, the worker and the MCP handler. It does not close the ports. */
  close(): Promise<void>;
}

/** An address as a URL and a Host header spell it: an IPv6 address goes in brackets. */
function hostnameOf(address: string): string {
  return address.includes(":") ? `[${address}]` : address;
}

/**
 * The base URL of a server listening on `host` and `port`, as someone on this machine opens it:
 * never a wildcard address, which names no host. `ukt setup` prints it before a server runs.
 */
export function localUrl(host: string, port: number): string {
  return `http://${hostnameOf(loopbackOfEvery(host) ?? host)}:${port}`;
}

/** Answers a request; `env` is what the node server hands on of the connection it came on. */
type Handler = (request: Request, env: unknown) => Response | Promise<Response>;

/** A listener of the server's address that serves what it is given, and can be given another handler. */
interface Bound {
  readonly port: number;
  readonly url: string;
  /** The host it was asked to listen on, without brackets. */
  readonly host: string;
  /** The address it took. */
  readonly address: string;
  readonly close: () => Promise<void>;
  /** From now on this serves requests. */
  readonly serveWith: (handler: Handler) => void;
}

/** Adds the address a server listens on to the names it answers to, unless it is a loopback one. */
function nameAddress(names: Set<string>, address: string): void {
  if (loopbackOfEvery(address) === null) names.add(hostnameOf(address));
}

/**
 * How long a connection may wait for its next call, in ms (Node adds a second of its own). A call
 * sent while the server is closing the connection is lost, so the client has to be the one that
 * closes it. Go's clients do so after 90 s, Antigravity's among them, and Caddy in front of a
 * server after 2 min (`keepalive` of its `reverse_proxy`); this is above both. With Node's 5 s, 6
 * of 21 Antigravity sessions lost a call. A client that never closes an idle connection, such as
 * Python's http.client, can still lose one here, after three minutes instead of six seconds.
 */
const IDLE_CONNECTION_MS = 180_000;

/** Listens on `host` and serves `first`. */
function listen(first: Handler, host: string, port: number): Promise<Bound> {
  let handler = first;
  let closing = false;
  return new Promise((resolve, reject) => {
    // Once a stop has begun, each answer ends its connection, so that the client's next call
    // opens a new one (which is refused) and the stop is not kept waiting by a busy keep-alive.
    const fetch: Handler = async (request, env) => {
      const response = await handler(request, env);
      if (!closing) return response;
      const ending = new Response(response.body, response);
      ending.headers.set("connection", "close");
      return ending;
    };
    const server = serve({ fetch, port, hostname: host }, (info: AddressInfo) => {
      resolve({
        port: info.port,
        url: localUrl(host, info.port),
        host,
        address: info.address,
        close: () => {
          closing = true;
          return watching.close();
        },
        serveWith: (next) => {
          handler = next;
        },
      });
    });
    (server as NodeServer).keepAliveTimeout = IDLE_CONNECTION_MS;
    server.once("error", reject);
    const watching = watchConnections(server as NodeServer);
  });
}

/** The address a server listens on, without the brackets of an IPv6 one. */
const bareAddress = (host: string): string => host.replace(/^\[|\]$/g, "");

/** A listener that answers while the server's store is not open, and the way to hand it to the server that opens it. */
export type StartingListener = Bound;

export interface StartingOptions {
  /** The address to listen on. Left out, this machine alone. */
  readonly host?: string;
  /** 0 takes a free port. */
  readonly port: number;
  /** Other hostnames the server is reached by, as for `composeServer`. */
  readonly allowedHosts?: readonly string[];
  /** The host's own secret, for the proof that this is its server. */
  readonly hostKey?: string;
  /** What the server is doing, read on every request. */
  readonly state: () => Starting;
  readonly onError?: (error: unknown) => void;
}

/**
 * Listens and answers every request with what the server is doing until `takeOver` hands the
 * listener to the server that has opened its store. The one listener stays: nobody is refused
 * a connection at any point of the start.
 */
export async function listenStarting(options: StartingOptions): Promise<StartingListener> {
  const names = new Set([...localhostAllowedHostnames(), ...(options.allowedHosts ?? [])]);
  const onError = options.onError ?? ((error: unknown) => console.error(error));
  const app = startingApp({ names, hostKey: options.hostKey, state: options.state, onError });
  const bound = await listen(app.fetch, bareAddress(options.host ?? DEFAULT_HOST), options.port);
  nameAddress(names, bound.host);
  return bound;
}

/** Whether a request is a browser's navigation to a page, as the dashboard is opened. */
export function navigates(accept: string | undefined): boolean {
  return accept?.includes("text/html") === true;
}

/**
 * Serves the dashboard's built files. A browser's navigation to a path that is no file gets
 * `index.html`, so a deep link opens the dashboard at that page; a missing script or image stays
 * a 404. Built assets carry a hash in their names and are kept by the browser; the page itself is
 * always asked for again.
 */
function serveDashboard(http: Hono<AuthEnv>, webDir: string): void {
  http.use(
    "*",
    serveStatic({
      root: webDir,
      onFound: (path, c) => {
        const hashed = path.includes("/assets/");
        c.header("Cache-Control", hashed ? "public, max-age=31536000, immutable" : "no-cache");
      },
    }),
  );
  const page = serveStatic({
    root: webDir,
    path: "index.html",
    onFound: (_path, c) => c.header("Cache-Control", "no-cache"),
  });
  http.get("*", (c, next) => (navigates(c.req.header("accept")) ? page(c, next) : next()));
}

/**
 * A job's failure as the log holds it: which job, on which attempt, whether it will run again, and
 * the handler's own error as its cause. A job carries ids, so no text of a fact is in it.
 */
function jobFailure(job: ClaimedJob, error: unknown, dead: boolean): Error {
  const next = dead ? "it will not be tried again" : "it will be tried again";
  const what = `The ${job.kind} job about ${job.subject} failed on attempt ${job.attempts}; ${next}`;
  // A model that answers badly is told in the reason it gave, which names no text of a session.
  return error instanceof ModelError
    ? new Error(`${what}: ${error.message}.`, { cause: error })
    : new Error(`${what}.`, { cause: error });
}

/** What the server's terminal gets of an error: a model's fault in its one line, anything else with its trace. */
function printed(error: unknown): unknown {
  return error instanceof Error && error.cause instanceof ModelError ? error.message : error;
}

/** The largest body the sign-in page may send: one key. */
const SIGN_IN_BODY_BYTES = 4096;

/**
 * Anyone may ask whether the server is up. How much work waits, when it started and which agents
 * it turned away are every person's taken together, so only whoever runs the server is told.
 */
function healthz(
  ports: Pick<ComposeOptions["ports"], "store" | "clock">,
  operator: Operator | undefined,
  refused: RefusedCalls,
): RouteHandler<AuthEnv> {
  return async (c) => {
    const up = { status: "ok", name: "uketsugi", contractVersion: CONTRACT_VERSION };
    if (!sentByHost(c, operator)) return c.json(up);
    return c.json({
      ...up,
      ...refused.told(),
      jobs: await ports.store.jobs.counts(ports.clock.now()),
    });
  };
}

/** `/mcp`: the request goes to the endpoint with the caller and the JSON-RPC method the body says, which is the one thing `initialize` is told apart by. */
function mcpRoute(mcp: McpEndpoint, deps: ConnectDeps): (c: Context<AuthEnv>) => Promise<Response> {
  return (c) => {
    const method = c.get("said")?.method;
    return mcp.fetch(
      c.req.raw,
      c.get("caller"),
      c.get("refused"),
      typeof method === "string" ? method : undefined,
      () => connectAnswer(deps, c),
    );
  };
}

/** Builds the server from its ports. */
export function composeServer(options: ComposeOptions): UketsugiServer {
  const { webDir, snapshot, operator, edition = COMMUNITY } = options;
  const onError = options.onError ?? ((error: unknown) => console.error(printed(error)));
  // The outbox worker runs in this process. Its store wakes it when a unit leaves a job.
  const worker = createWorker(options.ports, {
    onFailure: (job, error, dead) => onError(jobFailure(job, error, dead)),
    onDigest: options.onDigest,
  });
  const ports = { ...options.ports, store: worker.store };
  // Asked now, so that the first question about the model is answered by what it did.
  checkEmbedder(ports.embedder);
  const app = createApp(ports, { onError });
  const toolUses = createToolUses(ports);
  const mcp = createMcpEndpoint(app, ports, toolUses, onError, edition);
  const plugins = pluginsFolder(options.pluginsDir);
  const signIn = createSignIn(ports, app, edition);
  // An address given with a slash at its end is served as without: `//mcp` is read as `/mcp`.
  const http = new Hono<AuthEnv>({
    getPath: (request) => getPath(request).replace(/\/{2,}/g, "/"),
  });
  const listeners: Listening[] = [];
  const refused = refusedCalls(() => ports.clock.now());

  http.onError(errorHandler(onError));
  const hostnames = new Set([...localhostAllowedHostnames(), ...(options.allowedHosts ?? [])]);
  http.use("*", requestGuard(hostnames));
  http.use("*", responseHeaders());

  http.get("/healthz", healthz(ports, operator, refused));

  if (edition.routes !== undefined) {
    const nowMs = (): number => ports.clock.now().getTime();
    http.route(
      "/",
      edition.routes({
        openSession: (c, caller) => signIn.open(c, caller),
        pending: (pendingOptions) => createPending(nowMs, pendingOptions),
      }),
    );
  }

  // A request with no token is its identity's to answer only where nothing but this machine can
  // have sent it: every listener is on a loopback address, the server answers to no name but the
  // loopback ones, and the request came straight from a local program.
  let reachable = (options.allowedHosts ?? []).length > 0;
  const alone = (c: Context): boolean => !reachable && fromThisMachine(c);

  http.use(
    "/mcp",
    refused.watch,
    tokenAuth(app, alone, edition.refusals),
    mcpBody(),
    counted(edition.metering),
  );
  http.all("/mcp", mcpRoute(mcp, { app, edition, plugins, alone }));
  // A harness with no token asks here to sign in with OAuth: it is told what the server takes.
  http.all("/register", (c) => failed(c, edition.refusals.register()));

  http.get(SIGN_IN_PATH, (c) => signIn.exchange(c));
  http.post(SIGN_IN_PATH, bodyLimit({ maxSize: SIGN_IN_BODY_BYTES }), body("SignInRequest"), (c) =>
    signIn.withKey(c, c.req.valid("json").key),
  );
  const api = { app, ports, edition, signIn, onError, operator, snapshot, toolUses };
  http.route("/api", apiRoutes({ ...api, plugins, alone }));
  // Where harnesses sign in themselves, their plugins are made here for the server's address; else the folder's.
  if (harnessesSignIn(wordsOf(edition)))
    http.route(PLUGINS_PATH, signedInPluginRoutes(edition.publicUrl, blockOf(edition)));
  else if (plugins !== null) http.route(PLUGINS_PATH, pluginRoutes(plugins, edition.publicUrl));
  if (webDir !== undefined && existsSync(webDir)) serveDashboard(http, webDir);

  const takeOver = (bound: StartingListener): Listening => {
    worker.start();
    nameAddress(hostnames, bound.host);
    if (!LOOPBACK_ADDRESSES.includes(bound.address)) reachable = true;
    bound.serveWith(http.fetch);
    const { port, url, close } = bound;
    const listening = { port, url, close, beyond: reachable };
    listeners.push(listening);
    return listening;
  };
  return {
    fetch: (request) => http.fetch(request),
    routes: http.routes,
    takeOver,
    start: () => worker.start(),
    async listen({ host = DEFAULT_HOST, port }) {
      return takeOver(await listen(http.fetch, bareAddress(host), port));
    },
    async close() {
      await Promise.all(listeners.splice(0).map((listening) => listening.close()));
      await worker.stop();
      await mcp.close();
    },
  };
}
