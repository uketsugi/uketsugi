// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiFailure, NoAnswer, partsOf, request } from "../src/request.ts";

afterEach(() => vi.unstubAllGlobals());

describe("what a person is offered after a failure", () => {
  it("is a second try of a read that got no answer, and never of a change that may have been made", () => {
    expect(partsOf(new NoAnswer(false)).retry).toBe(true);
    expect(partsOf(new NoAnswer(true)).retry).toBe(false);
  });

  it("is no second try of a change a proxy answered for, since the server may have made it", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response("<html>bad gateway</html>", { status: 502 })),
    );
    const change = await request("/api/x", {}, { method: "POST", csrf: "c" }).catch(
      (e: unknown) => e,
    );
    const read = await request("/api/x").catch((e: unknown) => e);
    expect(change).toBeInstanceOf(ApiFailure);
    expect(partsOf(change).retry).toBe(false);
    expect(partsOf(read).retry).toBe(true);
  });
});
