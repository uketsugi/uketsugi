// @vitest-environment jsdom
import type { FactDetail, TaskDetail } from "@uketsugi/contracts";
import { screen, waitFor } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { handedOff, handedOffDetail, retries, retriesDetail } from "./fixtures.ts";
import { answer, api, mockApi, open } from "./support.ts";

const WHAT = "That is no longer yours to change.";
const REFUSAL = {
  error: { code: "forbidden", what: WHAT, meaning: "Nothing was changed.", next: "Reload." },
};
const SHOWING = {
  state: "offer" as const,
  kind: "fact" as const,
  group: "everyone",
  token: "t1",
  said: { claim: "c", detail: null, question: null, citations: [] },
  merged: [],
  released: [],
  words: "none" as const,
};
const factWith = (fact: Partial<FactDetail["fact"]>, showing?: FactDetail["showing"]) => ({
  ...retriesDetail,
  fact: { ...retries, ...fact },
  ...(showing === undefined ? {} : { showing }),
});

/** A button of a drawer, the press that is refused, and the answer that no longer offers it. */
interface Case {
  readonly button: string;
  readonly at: string;
  readonly route: string;
  readonly before: FactDetail | TaskDetail;
  readonly after: FactDetail | TaskDetail;
  readonly press: (user: UserEvent) => Promise<void>;
}
const click = (name: string) => async (user: UserEvent) =>
  user.click(await screen.findByRole("button", { name }));
const twice = (first: string, second: string) => async (user: UserEvent) => {
  await click(first)(user);
  await click(second)(user);
};
const FACT = `/api/facts/${retries.id}`;
const TASK = `/api/tasks/${handedOff.id}`;
const CASES: readonly Case[] = [
  {
    button: "I have checked this fact",
    at: `/facts?fact=${retries.id}`,
    route: `${FACT}/confirm`,
    before: factWith({ status: "unconfirmed", can_confirm: true }),
    after: factWith({ status: "unconfirmed", can_confirm: false }),
    press: click("I have checked this fact"),
  },
  {
    button: "Correct…",
    at: `/facts?fact=${retries.id}`,
    route: `${FACT}/correct`,
    before: factWith({ can_correct: true }),
    after: factWith({ can_correct: false }),
    press: twice("Correct…", "Save the correction"),
  },
  {
    button: "Redact…",
    at: `/facts?fact=${retries.id}`,
    route: `${FACT}/redact`,
    before: factWith({ own: true }),
    after: factWith({ own: false }),
    press: twice("Redact…", "Redact the fact"),
  },
  {
    button: "Show this fact to everyone…",
    at: `/facts?fact=${retries.id}`,
    route: `${FACT}/show`,
    before: factWith({ audience: "private" }, SHOWING),
    after: factWith({ audience: "private" }),
    press: twice("Show this fact to everyone…", "Show it"),
  },
  {
    button: "Take it back…",
    at: `/facts?fact=${retries.id}`,
    route: `${FACT}/take-back`,
    before: factWith({}, { ...SHOWING, state: "shown" }),
    after: factWith({}),
    press: twice("Take it back…", "Take it back"),
  },
  {
    button: "Close task…",
    at: `/tasks?task=${handedOff.id}`,
    route: `${TASK}/close`,
    before: handedOffDetail,
    after: { ...handedOffDetail, task: { ...handedOff, can_close: false } },
    press: twice("Close task…", "Close the task"),
  },
];

/** How many alerts with the words a reader can reach: what is aria-hidden behind an open dialog is left out. */
const words = () =>
  screen.queryAllByRole("alert").filter((alert) => alert.textContent?.includes(WHAT)).length;

/** jsdom applies no stylesheet, so what is held is that the drawer's copy carries the class that hides it behind a dialog. */
const hidesBehindDialog = (node: HTMLElement) =>
  node.closest('[class~="in-aria-hidden:hidden"]') !== null;

/** The button's drawer, its press refused, and the next answer either still offering the button or not. */
async function refused(one: Case, goes: boolean) {
  const read = one.route.replace(/\/[a-z-]+$/, "");
  api.use(
    answer(read, one.before),
    http.post(`*${one.route}`, () => {
      api.use(answer(read, goes ? one.after : one.before));
      return HttpResponse.json(REFUSAL, { status: 403 });
    }),
  );
  const user = open(one.at);
  await one.press(user);
  return user;
}

describe("the words of a refused press", () => {
  mockApi();

  it.each(CASES)("$button: they stay on the drawer when the button goes", async (one) => {
    await refused(one, true);
    await waitFor(() => expect(screen.queryByRole("button", { name: one.button })).toBeNull(), {
      timeout: 2000,
    });
    expect(hidesBehindDialog(await screen.findByText(WHAT, undefined, { timeout: 2000 }))).toBe(
      true,
    );
    expect(words()).toBe(1);
  });

  it.each(CASES)(
    "$button: they are said once, with its dialog open and after it closes",
    async (one) => {
      const user = await refused(one, false);
      await screen.findAllByText(WHAT, undefined, { timeout: 2000 });
      expect(words()).toBe(1);
      if (screen.queryByRole("alertdialog") !== null) {
        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull(), {
          timeout: 2000,
        });
        expect(await screen.findAllByText(WHAT, undefined, { timeout: 2000 })).toHaveLength(1);
        expect(words()).toBe(1);
      }
    },
  );
});
