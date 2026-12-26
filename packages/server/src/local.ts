/**
 * The wiring of the server `ukt` runs: its owner, who runs it and may add other people, the system
 * clock, UUIDv7 ids, an identity that checks bearer tokens against the store and takes the owner
 * at their word while they are alone on it, and the store
 * itself: the embedded engine in a data directory, or a PostgreSQL server when it is given one's
 * address.
 */
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  acceptToken,
  createTokenIdentity,
  ensureOwner,
  issueToken,
  type AppPorts,
  type Caller,
  type Clock,
  type CorePorts,
  type DigestReport,
  type Embedder,
  type IdGen,
} from "@uketsugi/core";
import {
  openEmbeddedStore,
  type EmbeddedStoreOptions,
  openServerStore,
  type RecoveryProgress,
  type StoreExtension,
} from "@uketsugi/store";
import { v7 as uuidv7 } from "uuid";
import { composeServer, listenStarting, type StartingListener } from "./compose.ts";
import { createModelRunner, servesOnly, type ModelConfig } from "./model-runner.ts";
import type { Starting } from "./starting.ts";

/** The system's clock, in whole milliseconds. */
const systemClock: Clock = {
  now: () => new Date(),
  timeout: (ms) => AbortSignal.timeout(ms),
};

/** UUIDv7 ids and random bytes from the operating system. */
const systemIds: IdGen = {
  uuid: () => uuidv7(),
  bytes: (length) => new Uint8Array(randomBytes(length)),
};

/** What the server opens its store with; the embedded store's own telling of a wait for the last server's lock is passed on. */
export interface PortsOptions extends Pick<EmbeddedStoreOptions, "onLockWait"> {
  /** The data directory of the embedded store: one process owns it. Left out, the store lives in memory, as a test wants. */
  readonly dataDir?: string;
  /**
   * A PostgreSQL server to keep the store on, in place of the embedded engine:
   * `postgres://user:password@host:port/database`. The database must exist; one server process
   * serves it at a time.
   */
  readonly databaseUrl?: string;
  /** The embedding model, when one is installed. Without it search runs on the lexical passes. */
  readonly embedder?: Embedder | null;
  /** How long a task's lease lasts, in milliseconds. Left out, core's fifteen minutes. */
  readonly taskLeaseMs?: number;
  /** Told how far the recovery of an embedded store that was not shut down cleanly has got. */
  readonly onRecovery?: (progress: RecoveryProgress) => void;
  /**
   * Given the way to close the store as soon as it is open, so that a stop that comes while the
   * rest of the start goes on can close it and leave it clean.
   */
  readonly onStoreOpen?: (close: () => Promise<void>) => void;
  /** Tables an edition keeps in the store's database. Left out, the store is the open one. */
  readonly extension?: StoreExtension;
  /** A PostgreSQL store held by the server running beside this tool: see `ServerStoreOptions.alongside`. */
  readonly alongside?: boolean;
}

/** The store and the ports around it, with nobody in them yet. */
export interface OpenedPorts {
  readonly ports: CorePorts;
  /** A copy of the whole store while it serves, where its host can make one: the embedded store's. */
  readonly snapshot: (() => Promise<Blob>) | null;
  close(): Promise<void>;
}

/**
 * Opens the store and the ports around it, and makes no person: an edition with another identity
 * adds its own and passes the ports to `composeServer`.
 */
export async function openPorts(options: PortsOptions): Promise<OpenedPorts> {
  const { dataDir, databaseUrl, taskLeaseMs } = options;
  const embedded =
    databaseUrl === undefined
      ? await openEmbeddedStore({
          dataDir,
          onRecovery: options.onRecovery,
          onLockWait: options.onLockWait,
          extension: options.extension,
        })
      : null;
  const store =
    embedded ??
    (await openServerStore({
      connectionString: databaseUrl ?? "",
      extension: options.extension,
      alongside: options.alongside,
    }));
  options.onStoreOpen?.(() => store.close());
  const embedder = options.embedder ?? null;
  return {
    ports: { store, clock: systemClock, ids: systemIds, embedder, taskLeaseMs },
    snapshot: embedded === null ? null : () => embedded.snapshot(),
    close: () => store.close(),
  };
}

export interface LocalPortsOptions extends PortsOptions {
  /** Whether every caller must send a token, the owner's own harnesses on this machine included. */
  readonly requireToken?: boolean;
  /**
   * The language model whoever runs the server configured: it reads their sessions once they are
   * over, and nobody else's. Left out, every job runs on rules and nothing a session said is sent
   * anywhere.
   */
  readonly model?: ModelConfig;
}

/** The ports of the server `ukt` runs, and the owner they belong to. */
export interface LocalPorts extends OpenedPorts {
  readonly ports: AppPorts;
  readonly owner: Caller;
}

/** `openPorts`, with the server's owner, the model they configured and the identity that checks stored tokens. */
export async function openLocalPorts(options: LocalPortsOptions): Promise<LocalPorts> {
  const { requireToken, model } = options;
  const opened = await openPorts(options);
  try {
    const base = opened.ports;
    const owner = await ensureOwner(base);
    const runner =
      model === undefined ? {} : { runner: await createModelRunner(model, servesOnly(owner)) };
    const identity = createTokenIdentity(base, { requireToken });
    return { ...opened, ports: { ...base, ...runner, identity }, owner };
  } catch (error) {
    await opened.close();
    throw error;
  }
}

export interface LocalServerOptions extends LocalPortsOptions {
  /** The address to listen on. Left out, this machine alone. */
  readonly host?: string;
  /** 0 takes a free port. */
  readonly port: number;
  /** A token to accept. Without one, a first start issues a token and returns it once. */
  readonly token?: string;
  /**
   * The host's own secret: what administering the server takes. Its host keeps it in the data
   * directory and gives it to no harness. Left out, the server has nobody to administer it.
   */
  readonly hostKey?: string;
  /** The folder of the dashboard's built files. Left out, the `web` package's `dist` beside this one. */
  readonly webDir?: string;
  /**
   * Other hostnames the server may be reached by, besides the loopback names and the address it
   * binds. A server bound to every address answers to the loopback names and to these.
   */
  readonly allowedHosts?: readonly string[];
  /** Told of every session the model step has read. */
  readonly onDigest?: (report: DigestReport) => void;
}

export interface LocalServer {
  /** The base URL; `/mcp` is under it. For a server bound to every address, its loopback URL. */
  readonly url: string;
  readonly port: number;
  /** Whether it can be reached from beyond this machine, so that every caller sends a token. */
  readonly beyond: boolean;
  /** The token issued at this start, if one was; it is shown once and never stored. */
  readonly issuedToken: string | null;
  close(): Promise<void>;
}

/** Where the dashboard's built files are when this package runs from the workspace or a release. */
const DEFAULT_WEB_DIR = fileURLToPath(new URL("../../web/dist", import.meta.url));
/** Where the plugins are: this package's own folder of them, beside its code. */
const PLUGINS_DIR = fileURLToPath(new URL("../plugins", import.meta.url));

/**
 * Starts the whole server on a store, for its owner and whoever they add: what `ukt serve` runs.
 * It listens first and answers what it is doing (`starting.ts`) while the store opens, which for a
 * store that was not shut down cleanly is a recovery that takes as long as the disk takes.
 */
export async function startLocalServer(options: LocalServerOptions): Promise<LocalServer> {
  let state: Starting = { status: "starting" };
  const starting = await listenStarting({
    host: options.host,
    port: options.port,
    allowedHosts: options.allowedHosts,
    hostKey: options.hostKey,
    state: () => state,
  });
  try {
    const local = await openLocalPorts({
      ...options,
      onRecovery: (progress) => {
        state =
          progress.phase === "done"
            ? { status: "starting" }
            : { status: "recovering", ...progress };
        options.onRecovery?.(progress);
      },
    });
    return await serveOn(starting, local, options);
  } catch (error) {
    await starting.close();
    throw error;
  }
}

/** Composes the server on the opened ports and takes over the listener that has answered until now. */
async function serveOn(
  starting: StartingListener,
  local: LocalPorts,
  options: LocalServerOptions,
): Promise<LocalServer> {
  try {
    const { ports, owner } = local;
    let issuedToken: string | null = null;
    if (options.token !== undefined) {
      await acceptToken(ports, owner, options.token, "given at start");
    } else {
      const held = await ports.store.directory.credentials(owner.orgId, owner.principalId);
      if (!held.some((credential) => credential.revokedAt === null)) {
        issuedToken = await issueToken(ports, owner, "issued at first start");
      }
    }
    const server = composeServer({
      ports,
      allowedHosts: options.allowedHosts,
      webDir: options.webDir ?? DEFAULT_WEB_DIR,
      pluginsDir: PLUGINS_DIR,
      operator:
        options.hostKey === undefined
          ? undefined
          : {
              principalId: owner.principalId,
              key: options.hostKey,
              caller: () => ensureOwner(ports),
            },
      snapshot: local.snapshot ?? undefined,
      onDigest: options.onDigest,
    });
    const listening = server.takeOver(starting);
    return {
      url: listening.url,
      port: listening.port,
      beyond: listening.beyond,
      issuedToken,
      async close() {
        await server.close();
        await local.close();
      },
    };
  } catch (error) {
    await local.close();
    throw error;
  }
}
