/**
 * What a person sees who is not signed in: the sign-in page, in the edition's own words, and the
 * plain frame the gate draws a first answer in.
 */
import { Input } from "@base-ui/react/input";
import { harnessesSignIn } from "@uketsugi/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useState, type FormEvent, type ReactNode } from "react";
import {
  accountDeletedQuery,
  capabilitiesQuery,
  signedOutQuery,
  signIn,
  somebodyElse,
} from "./api.ts";
import { Button, ErrorPanel, Loading, QueryFailed, Said } from "./ui.tsx";

/** The page's frame where there is no navigation to draw yet: a narrow column. */
export function Alone(props: { children: ReactNode }) {
  const column = "mx-auto max-w-xl space-y-3 px-6 py-16";
  return <main className={column}>{props.children}</main>;
}

/**
 * Signs in with the person's dashboard key: how a person on another machine than the server's
 * reaches the dashboard. It is theirs alone; the token a harness sends does not sign in. A key
 * the server does not know is answered here, in the server's words.
 */
function KeySignIn() {
  const client = useQueryClient();
  const [key, setKey] = useState("");
  const [state, setState] = useState<{ pending: boolean; failure?: unknown }>({ pending: false });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setState({ pending: true });
    signIn(key).then(
      () => {
        // Somebody is signed in again: what was said of the account that was deleted is over.
        client.setQueryData(accountDeletedQuery.queryKey, false);
        client.setQueryData(signedOutQuery.queryKey, false);
        return somebodyElse(client);
      },
      (failure: unknown) => setState({ pending: false, failure }),
    );
  };
  return (
    <form onSubmit={submit} className="space-y-3 pt-3">
      <label htmlFor="key" className="block font-medium">
        Your dashboard key
      </label>
      <Input
        id="key"
        placeholder="The whole key from your invitation"
        type="password"
        autoComplete="off"
        required
        value={key}
        onChange={(event) => setKey(event.target.value)}
        className="h-8 w-full rounded-md border border-line-strong bg-surface px-3 font-mono"
      />
      <Button type="submit" tone="primary" disabled={state.pending}>
        Sign in
      </Button>
      {state.failure === undefined ? null : <ErrorPanel error={state.failure} />}
    </form>
  );
}

/** One click to the edition's own sign-in, which ends on the page the person was on. */
function SignInAgain({ login }: { login: string }) {
  const here = useLocation({ select: (location) => `${location.pathname}${location.searchStr}` });
  const to = here === "/" ? login : `${login}?next=${encodeURIComponent(here)}`;
  return (
    <p>
      <a
        href={to}
        className="inline-flex h-8 items-center rounded-md border border-accent bg-accent px-3 font-medium text-on-accent hover:opacity-90"
      >
        Sign in
      </a>
    </p>
  );
}

/**
 * The sign-in page: the two ways in, in the page's own words. Sessions are held in memory, so a
 * restart of an open server ends them all and a reload lands here: the page says so beside the way
 * back. (Kept across a restart they would need a table and its clean-up in both stores, to save one
 * command.) The server refuses a browser without a session as it refuses any request, and that
 * answer is no failure to a person who has not signed in yet, so it is not shown. `ended` says
 * someone was signed in on this page and no longer is, which is said first.
 */
export function SignIn({ ended }: { ended: boolean }) {
  const capabilities = useQuery(capabilitiesQuery);
  const deleted = useQuery(accountDeletedQuery).data;
  const leftByChoice = useQuery(signedOutQuery).data;
  if (capabilities.isPending)
    return (
      <Alone>
        <Loading what="the way in" />
      </Alone>
    );
  if (capabilities.isError) {
    return (
      <Alone>
        <QueryFailed query={capabilities} />
      </Alone>
    );
  }
  const { sign_in } = capabilities.data.dashboard;
  const keyForm = !harnessesSignIn(capabilities.data.dashboard);
  const { login_path: login } = capabilities.data;
  return (
    <Alone>
      <title>Sign in · Uketsugi</title>
      <h1 className="text-xl font-semibold">
        {deleted ? "Your account is deleted" : ended ? "You are signed out" : "Sign in to Uketsugi"}
      </h1>
      {deleted ? (
        <p>
          Your account and what it held are deleted, and it cannot be opened again. Your agents can
          no longer reach it.
        </p>
      ) : leftByChoice ? (
        <p>You signed out of this browser. Sign in again to carry on.</p>
      ) : ended ? (
        <p>
          This browser’s session has ended. Sign in again to carry on.
          {login === undefined
            ? null
            : " Nothing you stored is lost: a new release of the service ends every session."}
        </p>
      ) : null}
      {login === undefined && !deleted && !leftByChoice ? (
        <p>A restart of the server ends every browser’s sign-in. Nothing stored is lost.</p>
      ) : null}
      {login === undefined ? (
        sign_in.map((way) => (
          <p key={way}>
            <Said text={way} />
          </p>
        ))
      ) : (
        <SignInAgain login={login} />
      )}
      {keyForm ? <KeySignIn /> : null}
    </Alone>
  );
}
