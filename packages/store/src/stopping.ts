/**
 * What a store does when it is told to close while calls are using it: the calls that began are let
 * finish, the ones that come after are refused with `ServerStopping`, and the database is closed
 * once none is left, or once `STOP_WAIT_MS` has passed. A call that is cut then is told of in the log.
 * It sits under the statements, at the connection every one of them takes, so that nothing that
 * uses the store can reach one that has been closed, whoever began it and whether or not the
 * connection that asked for it is still there.
 */
import { ServerStopping } from "@uketsugi/core";
import type { DatabaseConnection, Dialect, Driver, TransactionSettings } from "kysely";

/** How long a closing store waits for what is using it, in ms: within the half of the hosted machine's 20 s that is left to the close after the connections' bound. */
export const STOP_WAIT_MS = 5000;

/** Where a store told to close gives account of what it cut. */
export type Cut = (held: number) => void;

const tellCut: Cut = (held) =>
  console.error(
    `uketsugi was stopped while ${held} use${held === 1 ? "" : "s"} of its store had not finished after ${STOP_WAIT_MS / 1000} s: ${held === 1 ? "it was" : "they were"} cut off and will be refused.`,
  );

export interface Gate {
  /**
   * Refuses new uses, waits for those that began , and then closes the
   * driver. Kysely's own `destroy` is not used, since it answers a later use with its own error
   * and not with the server's stopping.
   */
  close(): Promise<void>;
}

class GatedDriver implements Driver {
  stopping = false;
  held = 0;
  idle: (() => void) | null = null;

  readonly inner: Driver;
  readonly wait: number;

  constructor(inner: Driver, wait: number) {
    this.inner = inner;
    this.wait = wait;
  }

  init(): Promise<void> {
    return this.inner.init();
  }

  async acquireConnection(): Promise<DatabaseConnection> {
    if (this.stopping) throw new ServerStopping();
    this.held += 1;
    try {
      return await this.inner.acquireConnection();
    } catch (error) {
      this.release();
      throw error;
    }
  }

  beginTransaction(connection: DatabaseConnection, settings: TransactionSettings): Promise<void> {
    return this.inner.beginTransaction(connection, settings);
  }

  commitTransaction(connection: DatabaseConnection): Promise<void> {
    return this.inner.commitTransaction(connection);
  }

  rollbackTransaction(connection: DatabaseConnection): Promise<void> {
    return this.inner.rollbackTransaction(connection);
  }

  async releaseConnection(connection: DatabaseConnection): Promise<void> {
    try {
      await this.inner.releaseConnection(connection);
    } finally {
      this.release();
    }
  }

  destroy(): Promise<void> {
    return this.inner.destroy();
  }

  release(): void {
    this.held -= 1;
    if (this.held === 0) this.idle?.();
  }

  async stop(onCut: Cut): Promise<void> {
    this.stopping = true;
    if (this.held === 0) return;
    let timer: NodeJS.Timeout | undefined;
    const done = new Promise<boolean>((resolve) => {
      this.idle = () => resolve(true);
      timer = setTimeout(() => resolve(false), this.wait);
    });
    const finished = await done;
    clearTimeout(timer);
    if (!finished) onCut(this.held);
  }
}

/** The dialect with its connections counted, and the gate that closes them. */
export function gated(
  dialect: Dialect,
  onCut: Cut = tellCut,
  wait = STOP_WAIT_MS,
): { dialect: Dialect; gate: Gate } {
  let driver: GatedDriver | undefined;
  return {
    dialect: {
      createAdapter: () => dialect.createAdapter(),
      createDriver: () => (driver = new GatedDriver(dialect.createDriver(), wait)),
      createIntrospector: (db) => dialect.createIntrospector(db),
      createQueryCompiler: () => dialect.createQueryCompiler(),
    },
    gate: {
      async close() {
        if (driver === undefined) return;
        await driver.stop(onCut);
        await driver.destroy();
      },
    },
  };
}
