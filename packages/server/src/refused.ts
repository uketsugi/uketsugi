/**
 * The refusals of `/mcp`, as the server tells whoever runs it (`/healthz`): an
 * agent whose token was replaced or never sent reaches here and is turned away, and nothing else
 * on this server shows it. A caller is told apart from another only by what every caller sends, its
 * user agent, so a call of the same name that gets through afterwards says so (`through_at`) and
 * does not take the refusal away: it may be another person's agent. Held in memory. What a stranger
 * sends is shown as printable text, short, and only the newest callers are kept, those that sent
 * a token first, so that junk cannot hide the agent someone is looking for.
 */
import { UKT_USER_AGENT } from "@uketsugi/contracts";
import type { Context, MiddlewareHandler } from "hono";

/** The most callers kept, and the most characters of a name. */
export const MOST_CALLERS = 16;
export const LONGEST_NAME = 60;

/** What a caller of a name that was refused sent, as the server can tell. */
export interface Standing {
  readonly agent: string;
  /** A token this server does not know, if any of its refused calls sent one: somebody set that agent up. */
  readonly sent: "no token" | "a token this server does not know";
  readonly count: number;
  readonly last_at: string;
  /** When a request of this name was last accepted after a refusal, or null: it may be another person's agent of the same kind, or this one mended. */
  readonly through_at: string | null;
}

export interface RefusedCalls {
  /** Notes every answer of 401 the route it guards gives, and, for a name that was refused, every answer that is not one. */
  readonly watch: MiddlewareHandler;
  /**
   * What `/healthz` tells the host of it: when the server started, when it last served any request
   * at `/mcp` to a client of the protocol (a connection included, `ukt`'s own question and a failed one not; null if none since), and the names refused, newest first.
   */
  readonly told: () => {
    readonly started_at: string;
    readonly accepted_at: string | null;
    readonly refused: Standing[];
  };
}

/** A name as printable text: what is not a plain printable character is a question mark. */
export function printable(name: string): string {
  const text = name
    .replace(/[^\x20-\x7e]/g, "?")
    .trim()
    .slice(0, LONGEST_NAME);
  return text === "" ? "(no name)" : text;
}

export function refusedCalls(now: () => Date): RefusedCalls {
  const startedAt = now().toISOString();
  // Insertion order is the order of the latest refusal: a name refused again goes last.
  const names = new Map<string, Standing>();
  let acceptedAt: string | null = null;
  /** Makes room: what sent no token goes first, since nobody set that agent up, then the oldest. */
  const trim = () => {
    while (names.size > MOST_CALLERS) {
      const tokenless = [...names.values()].find((each) => each.sent === "no token");
      names.delete(tokenless?.agent ?? (names.keys().next().value as string));
    }
  };
  return {
    async watch(c: Context, next) {
      await next();
      const agent = printable(c.req.header("user-agent") ?? "");
      const before = names.get(agent);
      if (c.res.status !== 401) {
        // Accepted is served as a client of the protocol: a success, and not `ukt`'s own question.
        if (!c.res.ok || agent === UKT_USER_AGENT) return;
        acceptedAt = now().toISOString();
        if (before !== undefined) names.set(agent, { ...before, through_at: acceptedAt });
        return;
      }
      const tokenless = /^\s*(Bearer\s*)?$/i.test(c.req.header("authorization") ?? "");
      names.delete(agent);
      names.set(agent, {
        agent,
        sent:
          tokenless && before?.sent !== "a token this server does not know"
            ? "no token"
            : "a token this server does not know",
        count: (before?.count ?? 0) + 1,
        last_at: now().toISOString(),
        through_at: before?.through_at ?? null,
      });
      trim();
    },
    told: () => ({
      started_at: startedAt,
      accepted_at: acceptedAt,
      refused: [...names.values()].reverse(),
    }),
  };
}
