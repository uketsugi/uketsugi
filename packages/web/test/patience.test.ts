// @vitest-environment jsdom
import { configure, getConfig, screen } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TASK, tasks } from "./fixtures.ts";
import { QUIET_MS } from "./patience.ts";
import { api, mockApi, open } from "./support.ts";

describe("how a page test waits", () => {
  mockApi();
  const window = 400;
  let set = 0;
  beforeEach(() => {
    set = getConfig().asyncUtilTimeout;
    configure({ asyncUtilTimeout: window });
  });
  afterEach(() => configure({ asyncUtilTimeout: set }));

  it("gives a window of a few seconds to a text that never comes, then ends with a message that names it", async () => {
    expect(set).toBe(QUIET_MS);
    open("/tasks");
    await screen.findByText(TASK);
    const began = Date.now();
    await expect(screen.findByText("A sentence the page never says")).rejects.toThrow(
      /A sentence the page never says/,
    );
    expect(Date.now() - began).toBeLessThan(window * 5);
  });

  it("goes on past its window while the page has a request unanswered, and finds the text when it comes", async () => {
    api.use(
      http.get("*/api/tasks", async () => {
        await delay(window * 3);
        return HttpResponse.json(tasks);
      }),
    );
    open("/tasks");
    expect(await screen.findByText(TASK)).toBeTruthy();
  });
});
