// @vitest-environment jsdom
import { API_CSRF_HEADER } from "@uketsugi/contracts";
import { screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { capabilities, session } from "./fixtures.ts";
import { administered } from "./group-fixtures.ts";
import { answer, api, mockApi, open } from "./support.ts";

describe("The name box on the Groups page", () => {
  mockApi();

  it("is there on a server where nobody signs in at a provider, and sends the name with the session's CSRF value", async () => {
    const sent: { body: unknown; csrf: string | null }[] = [];
    api.use(
      answer("/api/capabilities", capabilities),
      answer("/api/groups", administered),
      answer("/api/session", { ...session, person: null }),
      http.post("*/api/name", async ({ request }) => {
        sent.push({ body: await request.json(), csrf: request.headers.get(API_CSRF_HEADER) });
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = open("/groups");
    await user.type(await screen.findByLabelText("What name should your teammates see?"), "Ann");
    await user.click(screen.getByRole("button", { name: "Save the name" }));
    await waitFor(() => expect(sent).toEqual([{ body: { name: "Ann" }, csrf: session.csrf }]));
    expect(screen.queryByRole("button", { name: "Make an invitation link" })).toBeNull();
  });
});
