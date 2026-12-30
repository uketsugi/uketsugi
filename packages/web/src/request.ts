/**
 * The transport of the server's `/api`: the cookie, the CSRF header on a change, a limit on how long
 * an answer is waited for, and the two ways a request fails (`ApiFailure`, `NoAnswer`).
 */
import { API_CSRF_HEADER, API_ERROR_STATUS, isApiError, type ApiError } from "@uketsugi/contracts";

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

  constructor(status: number, parts: ApiError["error"]) {
    super(parts.what);
    this.name = "ApiFailure";
    this.status = status;
    this.parts = parts;
  }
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
function initOf(change: Change | undefined, signal: AbortSignal): RequestInit {
  const headers: Record<string, string> = { accept: "application/json" };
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

/** One request. What gets no answer in time, or none at all, is a `NoAnswer`. */
export async function request<T>(path: string, params: Params = {}, change?: Change): Promise<T> {
  const asked = new AbortController();
  const limit = change === undefined ? READ_LIMIT_MS : CHANGE_LIMIT_MS;
  const timer = setTimeout(() => asked.abort(), limit);
  try {
    const response = await fetch(addressOf(path, params), initOf(change, asked.signal));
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
  if (error instanceof ApiFailure) return error.parts;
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
