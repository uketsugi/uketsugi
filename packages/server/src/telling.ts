/**
 * What the server needs to know of a harness to tell its person something at the end of a turn
 * (`Harness.telling`): how long its hook waits for a reply, and what its `User-Agent` says when no
 * person watches the session.
 */

export interface Telling {
  /** How long the harness waits for a hook's reply: the plugin's timeout, and the server's. */
  readonly hookWaitsSeconds: number;
  /** What its `User-Agent` holds when nobody watches (`claude -p`). Only that is silent: a text that changes is not a reason to stay so. */
  readonly unwatchedUserAgent: string;
}

/** Claude Code's, seen in 2.1.358: `(cli)` ends its terminal's `User-Agent`, `(sdk-cli)` that of `claude -p`; no documentation says so. */
export const CLAUDE_CODE_TELLING: Telling = {
  hookWaitsSeconds: 5,
  unwatchedUserAgent: "(sdk-cli)",
};

/** Whether a person watches a session whose request says `userAgent`, of a harness with this row (none: it is taken to be watched). */
export const isAttended = (telling: Telling | undefined, userAgent: string | null): boolean =>
  telling === undefined || !(userAgent ?? "").includes(telling.unwatchedUserAgent);

/**
 * How long a session's first answer waits for what the edition has to tell, in milliseconds. The
 * answer is the person's own work, and the brief is used up by it, so it never waits long: far
 * below the seconds any client waits for a tool, and short enough that nobody feels it. A hook's
 * patience is what the harness leaves (`CLAUDE_CODE_TELLING`); both are bounds for the one reason,
 * that the person's work is never held for a message.
 */
export const FIRST_ANSWER_PATIENCE_MS = 750;
