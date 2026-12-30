import { API_CSRF_HEADER, type DashboardSession } from "@uketsugi/contracts";

/** A request to a server, as a test makes it: by path, from wherever the server is reached. */
export type Ask = (path: string, init?: RequestInit) => Response | Promise<Response>;

const JSON_BODY = { "content-type": "application/json" };

/** The cookie a response sets, as a browser sends it back: the first, or `at` another (-1 is the last, which a browser keeps). */
export function cookieOf(response: Response, at = 0): string {
  return response.headers.getSetCookie().at(at)?.split(";")[0] ?? "";
}

/**
 * A browser that a response signed in to the dashboard (its status is kept, for a sign-in that
 * may be refused): what it reads, and what only a signed-in person may do, which sends the
 * session's CSRF value. `origin` is what a browser says on a DELETE; `ask` may say it already.
 */
export async function browserOn(sendTo: Ask, signedIn: Response, origin?: string) {
  const ask = async (path: string, init?: RequestInit) => sendTo(path, init);
  const cookie = cookieOf(signedIn);
  const get = (path: string) => ask(path, { headers: { cookie } });
  const session = (await (await get("/api/session")).json()) as DashboardSession;
  const csrf = session.csrf;
  const post = (path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
    ask(path, {
      method: "POST",
      headers: { cookie, ...JSON_BODY, [API_CSRF_HEADER]: csrf, ...headers },
      body: JSON.stringify(body),
    });
  const del = (path: string, body?: unknown) =>
    ask(path, {
      method: "DELETE",
      headers: {
        cookie,
        ...JSON_BODY,
        [API_CSRF_HEADER]: csrf,
        ...(origin === undefined ? {} : { origin }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { status: signedIn.status, cookie, csrf, session, get, post, del };
}
