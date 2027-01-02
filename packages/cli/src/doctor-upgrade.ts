/** The checks of `ukt doctor` about change: the last upgrade, why a server will not start, and whether a harness is in use. */
import { stat } from "node:fs/promises";
import { minute } from "@uketsugi/contracts";
import type { Finding } from "./doctor.ts";
import { postgresNameOf } from "./host-store.ts";
import { readStartFailure, readUpgrade, type Home } from "./home.ts";
import { plural, size } from "./report.ts";
import { snapshotOf } from "./upgrade.ts";
import {
  activity,
  connect,
  connectAsHost,
  healthAsHost,
  type HostHealth,
} from "./server-client.ts";

/** How far back "lately" is, in days. */
const LATELY_DAYS = 7;

/** How long ago an instant was, in the largest whole step of time. */
function ago(at: string, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - Date.parse(at)) / 60_000));
  if (minutes < 60) return `${plural(minutes, "minute")} ago`;
  return minutes < 2880
    ? `${Math.round(minutes / 60)} hours ago`
    : `${Math.round(minutes / 1440)} days ago`;
}

/**
 * Why the last start of the server failed, as it kept it, as a finding that replaces "not
 * running" and its fix of starting again: the reason's own way out. Null where none was kept.
 */
export async function startFailureFinding(home: Home, detail: string): Promise<Finding | null> {
  const failure = await readStartFailure(home);
  if (failure === null) return null;
  const lines = failure.text.split("\n");
  const way = lines.find((line) => line.startsWith("Next: "))?.slice("Next: ".length);
  return {
    check: "server",
    state: "fail",
    detail: `${detail}. The last start failed (${minute(failure.at.toISOString())}): ${lines[0] ?? ""}`,
    fix: way ?? "read the reason below, then start the server again",
    notes: lines.slice(1).filter((line) => !line.startsWith("Next: ")),
  };
}

/** What the last upgrade did, where one is on record: the copy of the store it made, and where it can be undone. */
export async function checkUpgrade(home: Home): Promise<Finding[]> {
  const check = "upgrade";
  const record = await readUpgrade(home);
  if (record === null) return [];
  const about = `${record.from} to ${record.to}, ${minute(record.at)}`;
  if (record.failed !== undefined)
    return [
      {
        check,
        state: "warn",
        detail: `${about}: the new release did not start and the earlier one was put back`,
        fix: "the reason is below; install the new release again once it is put right",
        notes: record.failed
          .split("\n")
          .filter((line) => line.trim() !== "")
          .slice(0, 6),
      },
    ];
  // A database on a PostgreSQL server is migrated with no copy: what is not found is not known to be absent.
  if ((await postgresNameOf(home)) !== null)
    return [
      {
        check,
        state: "ok",
        detail: `${about}; no copy of the PostgreSQL database was made, and \`ukt rollback\` does not apply to it: if this release changed the database, going back needs the copy you took with pg_dump, put back with pg_restore`,
      },
    ];
  const snapshot = await snapshotOf(home, record);
  const copy = snapshot === null ? null : await stat(snapshot).catch(() => null);
  const store =
    snapshot === null
      ? "no migration has changed the store since"
      : copy === null
        ? `the copy of the store from before it, ${snapshot}, is gone`
        : `the store from before it: ${snapshot} (${size(copy.size)})`;
  const back = record.previous === null ? "" : `; \`ukt rollback\` returns to ${record.from}`;
  return [{ check, state: "ok", detail: `${about}; ${store}${back}` }];
}

/**
 * What to do about a refused agent, by what it sent. The server answered it, so the server is not
 * what is off: a token this server does not know is the agent's token wrong (replaced, revoked, or
 * another server's), and no token at all is an agent added by the address alone.
 */
const ADD_AGAIN =
  "add the server to it again with the line `ukt doctor` prints for it (the Connect page, `ukt ui`, shows the same)";
const WRONG_TOKEN = `one that sent a token this server does not know has a wrong one (it was replaced, or is another server's): set UKT_TOKEN to the one \`ukt token\` prints, then ${ADD_AGAIN}`;
const NO_TOKEN = `one that sent no token was added by the address alone, which this server does not take from it: set UKT_TOKEN to the one \`ukt token\` prints, then ${ADD_AGAIN}`;

/** The step for the refusals that stand, each kind said once. */
function againFor(stands: readonly { sent: string }[]): string {
  const steps = [
    ...(stands.some((each) => each.sent !== "no token") ? [WRONG_TOKEN] : []),
    ...(stands.some((each) => each.sent === "no token") ? [NO_TOKEN] : []),
  ];
  return `if that is one of your agents: ${steps.join("; ")}`;
}

/** The most refused callers a line names, and how long a refusal is still told of. */
const MOST_NAMED = 3;
const TOLD_FOR_MS = 24 * 60 * 60_000;

type Refusal = HostHealth["refused"][number];

/** A caller set up by somebody (it sent a token) before one that sent none, then the newest first. */
function byConcern(refused: readonly Refusal[]): Refusal[] {
  const weight = (each: Refusal): number => (each.sent === "no token" ? 1 : 0);
  return [...refused].sort(
    (a, b) => weight(a) - weight(b) || Date.parse(b.last_at) - Date.parse(a.last_at),
  );
}

/** At most three named, newest and most concerning first, and how many more. */
function named(refused: readonly Refusal[], line: (each: Refusal) => string): string {
  const shown = byConcern(refused).slice(0, MOST_NAMED).map(line);
  const more = refused.length - shown.length;
  return `${shown.join("; ")}${more > 0 ? `; and ${more} more` : ""}`;
}

/** The refusals that stand: no request of the name was accepted after the last one (a tie is a refusal). */
export function standing(refused: readonly Refusal[]): Refusal[] {
  return refused.filter((each) => each.through_at === null || each.through_at <= each.last_at);
}

/**
 * The newest use of each agent, from the sessions Activity lists (`recent`, newest first). That list
 * holds older sessions whose reading waits or failed too: only a call of the last days is use.
 */
export function lastUse(
  recent: readonly { client: string; last_call_at: string }[],
  now: Date,
): Map<string, string> {
  const since = now.getTime() - LATELY_DAYS * 24 * 60 * 60_000;
  const last = new Map<string, string>();
  for (const { client, last_call_at: at } of recent)
    if (!last.has(client) && Date.parse(at) >= since) last.set(client, at);
  return last;
}

/** When the memory was last used and by which agent: the activity record's own words. */
function usedLine(last: ReadonlyMap<string, string>, now: Date): string {
  if (last.size === 0) return `the memory has not been used in the last ${LATELY_DAYS} days`;
  const by = [...last].map(([client, at]) => `${client} ${ago(at, now)}`);
  return `the memory was last used by ${by.join(", ")}`;
}

/** The step for an agent at an old address, said only while the server has accepted nothing at all since it started. */
function silentStep(health: HostHealth, agents: readonly string[], now: Date): string | undefined {
  if (health.accepted_at !== null || agents.length === 0) return undefined;
  return `this server has accepted nothing at /mcp since it started ${ago(health.started_at, now)}: if you have used ${agents.join(", ")} since, it is not getting through, most often because it is still at the address the server had before. Add the server to it again with the line \`ukt doctor\` prints for it`;
}

/**
 * What doctor says of the agents. Getting through is a request the server accepted at `/mcp`, a
 * connection included, and the server's record since it started is the one source of it: a refusal
 * of the last day is a warning while no request of that name was accepted after it, and plain fact
 * once one was (mended, or another person's agent of the same kind). The step for an agent at an
 * old address stands only while the server has accepted nothing at all since it started, because
 * which name is which agent cannot be known here. When the memory was last used, and by which
 * agent, is the activity record's, and is said in its own words.
 */
export async function checkCalls(home: Home, now = new Date()): Promise<Finding[]> {
  const check = "calls";
  try {
    const report = await activity(await connect(home), LATELY_DAYS);
    const health = await healthAsHost(await connectAsHost(home));
    const told = health.refused.filter(
      (each) => now.getTime() - Date.parse(each.last_at) < TOLD_FOR_MS,
    );
    const stands = standing(told);
    const mended = told.filter((each) => !stands.includes(each));
    const last = lastUse(report.recent, now);
    if (last.size === 0 && told.length === 0)
      return [
        {
          check,
          // Not a fault: a server just installed has had no call yet. It says what "installed" does not.
          state: "ok",
          detail: `no harness has called this server in the last ${LATELY_DAYS} days: it is installed, not yet in use`,
          fix: "start a session in a connected harness; for one that is not connected, `ukt setup` or the Connect page shows how",
        },
      ];
    const used = usedLine(last, now);
    const refusal = (each: Refusal): string =>
      `${each.agent} sent ${each.sent}, ${plural(each.count, "time")}, the last ${ago(each.last_at, now)}`;
    const notes = [
      ...(stands.length > 0 ? [used] : []),
      ...(mended.length > 0
        ? [
            `refused earlier, and a request of that name was accepted since (mended, or another person's or machine's agent of the same kind): ${named(mended, refusal)}`,
          ]
        : []),
    ];
    const silent = silentStep(health, [...last.keys()], now);
    const fix = stands.length > 0 ? againFor(stands) : silent;
    return [
      {
        check,
        state: stands.length > 0 ? "warn" : "ok",
        detail:
          stands.length > 0
            ? `calls to /mcp were refused and no request of that name was accepted since: ${named(stands, refusal)}`
            : used,
        ...(fix === undefined ? {} : { fix }),
        ...(notes.length > 0 ? { notes } : {}),
      },
    ];
  } catch {
    // Why the server cannot be asked is the server's or the token's finding.
    return [];
  }
}
