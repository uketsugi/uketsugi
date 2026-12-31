/**
 * The transport of the server's `/api`: the cookie, the CSRF header on a change, a limit on how long
 * an answer is waited for, and the two ways a request fails (`ApiFailure`, `NoAnswer`).
 */
import {
  API_CSRF_HEADER,
  API_ERROR_STATUS,
  API_PERSON_HEADER,
  isApiError,
  type ApiError,
} from "@uketsugi/contracts";

export type Params = Readonly<Record<string, string | number | undefined>>;

export interface Change {
  readonly method: "POST" | "DELETE";
  /** The value `GET /api/session` returned; absent only for the request that signs in. */
  readonly csrf?: string;
  /** What the request sends, as JSON. */
  readonly body?: unknown;
}

/** A request the server refused, with the three parts every error carries. */
export class ApiFailure extends Error {
  readonly status: number;
  readonly parts: ApiError["error"];
  /** Whether it refused a change of a signed-in page (`useChange`), whose words are said where it was pressed. */
  readonly change: boolean;

  constructor(status: number, parts: ApiError["error"], change = false) {
    super(parts.what);
    this.name = "ApiFailure";
    this.status = status;
    this.parts = parts;
    this.change = change;
  }
}

/** What a press on a held page is told, beside itself; the page says the rest in one place (`HeldNote`). */
const STANDS_STILL: ApiError["error"] = {
  code: "forbidden",
  retry: false,
  what: "Nothing was changed.",
  meaning: "Somebody else is signed in in this browser, so this page stands still.",
  next: "Reload the page to go on as them, or sign in again as yourself in another tab.",
};

/** The refusal of a change on a held page. */
export function standsStill(): ApiFailure {
  return new ApiFailure(API_ERROR_STATUS.conflict, STANDS_STILL, true);
}

/** The id of the person this page was opened for: every request but the session's says it, so that the server refuses one whose sign-in is another's. */
let pageFor: string | null = null;

/** The page is for this person, if it was for nobody yet; `null` makes it for nobody again (a new sign-in). */
export function pageIs(id: string | null): void {
  pageFor = id === null ? null : (pageFor ?? id);
}

/** The person this page was opened for. */
export function pageId(): string | null {
  return pageFor;
}

let whenOther: ((name: string | null) => Promise<void>) | null = null;

/** What is done when the server says another person is signed in: it holds the page and resolves when the first person is back. */
export function onOtherPerson(handler: (name: string | null) => Promise<void>): void {
  whenOther = handler;
}

/** Who is signed in in the browser now, when the failure is the server's refusal of a request for another person; undefined for any other. */
function otherPersonOf(error: unknown): string | null | undefined {
  const details = error instanceof ApiFailure ? error.parts.details : undefined;
  if (details?.["other_person"] !== true) return undefined;
  return typeof details["name"] === "string" ? details["name"] : null;
}

/** A request that got no answer: the server was not reached, or took too long. */
export class NoAnswer extends Error {
  /** Whether it was a change, which may or may not have been made. */
  readonly change: boolean;

  constructor(change: boolean) {
    super("The server could not be reached.");
    this.name = "NoAnswer";
    this.change = change;
  }
}

/**
 * What a person is told of a request that got no answer. A read changed nothing. A change may have
 * gone through before the answer was lost or the wait ended, so it is never said not to have been
 * made: the person is told it may or may not have been, and how to see which.
 */
const CHANGE_UNKNOWN = {
  meaning: "The change may or may not have been made.",
  next: "Reload the page to see whether it was, and make it again only if it was not.",
} as const;

/** The parts of a failure whose body is not the server's error shape: a proxy's page, or no answer. */
function unreadable(status: number, change: boolean): ApiError["error"] {
  return {
    code: "unavailable",
    what: `The server answered ${status} with no explanation.`,
    ...(change
      ? CHANGE_UNKNOWN
      : {
          meaning: "This page could not be loaded.",
          next: "Check that the server is running, then reload the page.",
        }),
    // Asking again of a change that may have been made could make it twice.
    retry: !change,
  };
}

async function failure(response: Response, change: boolean): Promise<ApiFailure> {
  const body: unknown = await response.json().catch(() => undefined);
  return new ApiFailure(
    response.status,
    isApiError(body) ? body.error : unreadable(response.status, change),
  );
}

/**
 * How long a request may wait for its answer before the page says the server could not be reached.
 * A change gets longer than a read: a purchase asks the payment provider, which waits 20 seconds
 * and tries up to two more times.
 */
const READ_LIMIT_MS = 30_000;
const CHANGE_LIMIT_MS = 120_000;

/** The address of a request, made absolute so that it reads the same in a browser and a test. */
function addressOf(path: string, params: Params): URL {
  const url = new URL(path, window.location.origin);
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(name, String(value));
  }
  return url;
}

/** What a request sends besides its address: the cookie, the CSRF value of a change, and its body. */
function initOf(path: string, change: Change | undefined, signal: AbortSignal): RequestInit {
  const headers: Record<string, string> = { accept: "application/json" };
  if (pageFor !== null && path !== "/api/session") headers[API_PERSON_HEADER] = pageFor;
  if (change?.csrf !== undefined) headers[API_CSRF_HEADER] = change.csrf;
  if (change?.body === undefined) {
    return { method: change?.method ?? "GET", credentials: "same-origin", headers, signal };
  }
  headers["content-type"] = "application/json";
  return {
    method: change.method,
    credentials: "same-origin",
    headers,
    signal,
    body: JSON.stringify(change.body),
  };
}

/**
 * One request. What gets no answer in time, or none at all, is a `NoAnswer`. Refused for another
 * person's sign-in, the page is held: a change is refused beside itself, and a read waits for the
 * first person to be back and is asked again, so that what is on the screen stays.
 */
export async function request<T>(path: string, params: Params = {}, change?: Change): Promise<T> {
  try {
    return await send<T>(path, params, change);
  } catch (error) {
    const name = otherPersonOf(error);
    if (name === undefined || whenOther === null) throw error;
    const back = whenOther(name);
    if (change !== undefined) throw standsStill();
    await back;
    return request<T>(path, params);
  }
}

async function send<T>(path: string, params: Params, change?: Change): Promise<T> {
  const asked = new AbortController();
  const limit = change === undefined ? READ_LIMIT_MS : CHANGE_LIMIT_MS;
  const timer = setTimeout(() => asked.abort(), limit);
  try {
    const response = await fetch(addressOf(path, params), initOf(path, change, asked.signal));
    if (!response.ok) throw await failure(response, change !== undefined);
    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  } catch (error) {
    throw error instanceof ApiFailure ? error : new NoAnswer(change !== undefined);
  } finally {
    clearTimeout(timer);
  }
}

/** The three parts of any failure: the server's own, or what a request with no answer means. */
export function partsOf(error: unknown): ApiError["error"] {
  if (error instanceof ApiFailure) return endedOnChange(error) ?? error.parts;
  const changed = error instanceof NoAnswer && error.change;
  return {
    code: "unavailable",
    what: "The server could not be reached.",
    ...(changed
      ? CHANGE_UNKNOWN
      : {
          meaning: "What this page shows may be out of date.",
          next: "Check that the server is running, then try again.",
        }),
    retry: !changed,
  };
}

/**
 * What a change refused for want of a sign-in says where it was pressed: the page stays as it is,
 * with what was typed in it, and the same press works once the person has signed in elsewhere.
 * The way to sign in is the server's own words.
 */
function endedOnChange(error: ApiFailure): ApiError["error"] | undefined {
  if (error.status !== API_ERROR_STATUS.unauthorized || !error.change) return undefined;
  return {
    code: error.parts.code,
    retry: false,
    what: "Your sign-in has ended, so this change was not made.",
    meaning:
      "Nothing was changed, and what you typed is still here. A restart of the server ends every browser’s sign-in.",
    next: `${error.parts.next} Do that in another tab, then press the button here again: this page can stay open.`,
  };
}

/** Whether a failure means nobody is signed in. */
export function isSignedOut(error: unknown): boolean {
  return error instanceof ApiFailure && error.status === API_ERROR_STATUS.unauthorized;
}

/** Whether a failure means the thing is gone or is not the person's: what was shown of it must not stay. */
export function isGone(error: unknown): boolean {
  return (
    error instanceof ApiFailure &&
    [
      API_ERROR_STATUS.unauthorized,
      API_ERROR_STATUS.forbidden,
      API_ERROR_STATUS.not_found,
    ].includes(error.status)
  );
}
