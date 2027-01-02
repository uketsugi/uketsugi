// @vitest-environment jsdom
import { PLUGIN_WORDS, READING_SWITCH_WORDS, type ConnectInfo } from "@uketsugi/contracts";
import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { connect, hostedCapabilities } from "./fixtures.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";

const offer = {
  about: PLUGIN_WORDS,
  list: "claude plugin list",
  listed_as: "uketsugi@uketsugi",
};
/** What a server says whose rows offer Claude Code's plugin, as the open edition's do. */
const offered: ConnectInfo = {
  ...connect,
  harnesses: connect.harnesses.map((harness) =>
    harness.id === "claude-code" && harness.plugin !== undefined
      ? { ...harness, plugin: { ...harness.plugin, offer } }
      : harness,
  ),
};

describe("a plugin the person is asked about", () => {
  mockApi();

  it("is told of before the line that installs it, in the server's words, and the page says set-up asks", async () => {
    api.use(answer("/api/connect", offered));
    const user = open("/connect");
    const panel = within(await screen.findByRole("tabpanel"));
    expect(panel.getByText(/then tells you of the plugin and asks/)).toBeTruthy();
    await user.click(panel.getByRole("button", { name: "With the plugin as well" }));
    const about = panel.getByText(PLUGIN_WORDS);
    const line = panel.getByText(/^claude plugin install uketsugi/);
    expect(about.compareDocumentPosition(line)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(panel.getByText(/or beside them if you have done them/)).toBeTruthy();
    expect(await violations()).toEqual([]);
  });

  it("says once, where the server's own plugin is the way in, what it sends and where the person turns the reading off", async () => {
    const signedIn: ConnectInfo = {
      ...offered,
      harnesses: offered.harnesses.map((harness) =>
        harness.plugin === undefined
          ? harness
          : {
              ...harness,
              plugin: { ...harness.plugin, adds_server: true, install: "claude plugin install x" },
            },
      ),
    };
    api.use(
      answer("/api/connect", signedIn),
      answer("/api/capabilities", {
        ...hostedCapabilities,
        features: { ...hostedCapabilities.features, reading: true },
      }),
    );
    open("/connect");
    const panel = within(await screen.findByRole("tabpanel"));
    expect(panel.getAllByText(`${PLUGIN_WORDS} ${READING_SWITCH_WORDS}`)).toHaveLength(1);
  });
});
