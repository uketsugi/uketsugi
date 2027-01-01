// @vitest-environment jsdom
import {
  BLOCK_START,
  type CapabilityDescriptor,
  type ConnectInfo,
  type TokenWords,
} from "@uketsugi/contracts";
import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { capabilities, connect, connectWithToken, signInWords } from "./fixtures.ts";
import { activity } from "./activity-fixtures.ts";
import { answer, api, mockApi, open, violations } from "./support.ts";

/** An edition that gives a token and says so in its own words. */
const otherWords: TokenWords = {
  add_person: "To add someone, ask the people who run the server.",
  sign_in: ["Paste the key you were given."],
  key_form: true,
  token_command: "other-sign-in",
  token_row: "given to your harness when it signs in; there is nothing to copy.",
  shell_intro: "Run these in a terminal, then sign in from the harness:",
  shell_elsewhere: "Run them on any machine you use.",
  token_change: "{harness} signs in again when it is told to: run `{remove}`, then the lines.",
};

const signInCapabilities: CapabilityDescriptor = {
  ...capabilities,
  edition: "hosted",
  dashboard: signInWords,
};

/** What an edition whose harnesses sign in themselves describes: no token, and no word of one. */
const CLAUDE_SIGN_IN =
  "In Claude Code, type `/mcp`, choose uketsugi, then choose Authenticate. Your browser opens so that you can sign in.";
const NOT_TRIED = "We have not tried signing in from this harness yet.";
const connectSignIn: ConnectInfo = {
  ...connect,
  token_env: undefined,
  token_command: undefined,
  // What the server says of each harness: how to sign in where that is known, and no run of the
  // address added with no sign-in as how the row is known.
  harnesses: connect.harnesses.map((harness) => ({
    ...harness,
    // The plugin of the open edition's folder is not given: where there is one it is the server's own (`connectSignInPlugin`).
    plugin: undefined,
    known:
      harness.id === "claude-code"
        ? "run here: Claude Code 2.1.326 signed in with `claude mcp login`"
        : undefined,
    sign_in: harness.id === "claude-code" ? CLAUDE_SIGN_IN : NOT_TRIED,
  })),
};

/** What such an edition describes at an address the harnesses fetch a plugin from. */
const OLD = "claude plugin marketplace remove uketsugi";
const connectSignInPlugin: ConnectInfo = {
  ...connectSignIn,
  harnesses: connectSignIn.harnesses.map((harness) => ({
    ...harness,
    plugin:
      harness.id === "claude-code"
        ? {
            install:
              "claude plugin install uketsugi --marketplace https://memory.example.com/plugins/marketplace.json && claude mcp login plugin:uketsugi:uketsugi",
            update: "claude plugin update uketsugi@uketsugi",
            remove:
              "claude mcp logout plugin:uketsugi:uketsugi; claude plugin marketplace remove uketsugi",
            replaces:
              "Do you already have uketsugi in Claude Code? Then take it out first with this line.",
            take_out: `claude mcp remove uketsugi; ${OLD}`,
            if_stuck:
              'If Claude Code answered `Cannot add marketplace "uketsugi"`, run the take-out line, then this one again.',
            adds_server: true,
          }
        : harness.id === "antigravity"
          ? {
              install: "d=$(mktemp -d) && agy plugin install $d/uketsugi",
              update: "d=$(mktemp -d) && agy plugin install $d/uketsugi",
              remove: "agy plugin uninstall uketsugi",
              replaces:
                "Do you already have uketsugi in Antigravity? Then take it out first with this line.",
              take_out: "agy mcp remove uketsugi; agy plugin uninstall uketsugi",
              if_stuck: "If `/mcp` lists two, run the take-out line, then this one again.",
              adds_server: true,
            }
          : undefined,
  })),
};

describe("Connect", () => {
  mockApi();
  afterEach(() => vi.useRealTimers());

  /** The code block that holds exactly this text. */
  const codeOf = (text: string) => (_: string, shown: Element | null) =>
    shown?.tagName === "CODE" && shown.textContent === text;

  it("connects a harness on a server that needs no token by its address alone, then the activate command", async () => {
    open("/connect");
    expect(await screen.findByRole("tab", { name: "Claude Code", selected: true })).toBeTruthy();
    const panel = within(screen.getByRole("tabpanel"));
    const [claude] = connect.harnesses;
    expect(panel.getByRole("heading", { name: "Add the server to Claude Code" })).toBeTruthy();
    expect(panel.getByText(connect.mcp_url)).toBeTruthy();
    // No token is asked for, so the line is given as it is: nothing sets a variable first.
    expect(panel.getByText(codeOf(claude?.add ?? "missing"))).toBeTruthy();
    expect(panel.getByText(/none: this server takes a harness on this machine/)).toBeTruthy();
    expect(panel.queryByText(connect.token_command ?? "missing", { exact: false })).toBeNull();
    expect(
      panel.getByRole("heading", { name: "Type the activate command in a session" }),
    ).toBeTruthy();
    expect(panel.getByText(codeOf("/uketsugi:activate"))).toBeTruthy();
    expect(panel.getByText(/How this is known: run here: Claude Code 2\.1\.325/)).toBeTruthy();
    expect(await violations()).toEqual([]);
  });

  it("gives the lines that read a token from a variable where the server needs one", async () => {
    api.use(answer("/api/connect", connectWithToken));
    open("/connect");
    const panel = within(await screen.findByRole("tabpanel"));
    const [claude] = connectWithToken.harnesses;
    expect(panel.getByText(codeOf(`${connect.token_command ?? ""}\n${claude?.add}`))).toBeTruthy();
    expect(panel.getAllByText(connect.token_env ?? "missing").length).toBeGreaterThan(0);
    expect(panel.getByText("ukt token")).toBeTruthy();
    expect(panel.getByText(claude?.remove ?? "missing")).toBeTruthy();
    expect(await violations()).toEqual([]);
  });

  it("says another edition's words about the token, and none of the open edition's", async () => {
    api.use(
      answer("/api/connect", {
        ...connectWithToken,
        token_command: otherWords.token_command,
      }),
      answer("/api/capabilities", { ...capabilities, dashboard: otherWords }),
    );
    open("/connect");
    const panel = within(await screen.findByRole("tabpanel"));
    const words = otherWords;
    expect(panel.getByText(words.token_row, { exact: false })).toBeTruthy();
    expect(panel.getByText(words.shell_intro)).toBeTruthy();
    expect(panel.getByText(words.shell_elsewhere)).toBeTruthy();
    expect(panel.getByText(/signs in again when it is told to/)).toBeTruthy();
    expect(
      panel.getByText(codeOf(`${words.token_command}\n${connectWithToken.harnesses[0]?.add}`)),
    ).toBeTruthy();
    expect(panel.queryByText(/ukt token/)).toBeNull();
    expect(await violations()).toEqual([]);
  });

  it("makes signing in a step of its own where harnesses sign in themselves, with no row called Token", async () => {
    api.use(answer("/api/connect", connectSignIn), answer("/api/capabilities", signInCapabilities));
    const user = open("/connect");
    for (const { name, known } of connectSignIn.harnesses) {
      await user.click(await screen.findByRole("tab", { name }));
      const panel = within(screen.getByRole("tabpanel"));
      const steps = panel.getAllByRole("heading", { level: 2 }).map((step) => step.textContent);
      expect(steps.slice(0, 2)).toEqual([`Add the server to ${name}`, `Sign in from ${name}`]);
      expect(panel.queryByText("Token")).toBeNull();
      expect(panel.queryByText(signInWords.no_token)).toBeNull();
      expect(panel.queryByText(/takes a harness on this machine/)).toBeNull();
      expect(panel.queryByText(/token|Bearer|UKT_TOKEN/i, { selector: "code, pre" })).toBe(null);
      // The row cites no run against a server that asked for no sign-in.
      expect(panel.queryByText(/How this is known/) === null).toBe(known === undefined);
    }
    expect(await violations()).toEqual([]);
  });

  it("tells Claude Code's person where to authenticate, and says of a harness nobody has tried that it is untried", async () => {
    api.use(answer("/api/connect", connectSignIn), answer("/api/capabilities", signInCapabilities));
    const user = open("/connect");
    const claude = within(await screen.findByRole("tabpanel"));
    expect(claude.getByText(/In Claude Code, type/).textContent).toBe(
      "In Claude Code, type /mcp, choose uketsugi, then choose Authenticate. Your browser opens so that you can sign in.",
    );
    // What the server puts in backticks is drawn as code, with no backtick left in the line.
    const known = claude.getByText(/How this is known/);
    expect(known.textContent).not.toContain("`");
    expect(known.querySelector("code")).not.toBeNull();
    await user.click(screen.getByRole("tab", { name: "Antigravity" }));
    const other = within(screen.getByRole("tabpanel"));
    expect(other.getByText(NOT_TRIED)).toBeTruthy();
    expect(other.queryByText(/How this is known/)).toBeNull();
  });

  it("gives, where the server's own plugin is the way in, one line and the sign-in, what it replaces before the line, and how to update and remove it", async () => {
    api.use(
      answer("/api/connect", connectSignInPlugin),
      answer("/api/capabilities", signInCapabilities),
    );
    const user = open("/connect");
    for (const harness of connectSignInPlugin.harnesses) {
      if (harness.plugin === undefined) continue;
      await user.click(await screen.findByRole("tab", { name: harness.name }));
      const panel = within(screen.getByRole("tabpanel"));
      const steps = panel.getAllByRole("heading", { level: 2 }).map((step) => step.textContent);
      expect(steps).toEqual([
        `Install the plugin in ${harness.name}`,
        `Sign in from ${harness.name}`,
      ]);
      const [line] = panel.getAllByText(codeOf(harness.plugin.install));
      // Whether one has uketsugi already is asked before the line, in view and not in a folded part,
      // with the line that takes it out; the way out of a failed paste is said after it.
      const before = (earlier: Node, later: Node) =>
        earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING;
      const asked = panel.getByText(/Do you already have uketsugi/);
      const [takeOut] = panel.getAllByText(codeOf(harness.plugin.take_out ?? "missing"));
      const stuck = panel.getByText(/run the take-out line, then/);
      expect(before(asked, takeOut ?? asked)).toBeTruthy();
      expect(before(takeOut ?? asked, line ?? asked)).toBeTruthy();
      expect(before(line ?? asked, stuck)).toBeTruthy();
      expect(asked.closest("[hidden]")).toBeNull();
      expect(panel.getByText(codeOf(harness.plugin.remove))).toBeTruthy();
      expect(panel.getAllByText(codeOf(harness.plugin.update ?? "missing")).length).toBeGreaterThan(
        0,
      );
      expect(panel.queryByRole("button", { name: "With the plugin as well" })).toBeNull();
      expect(panel.queryByText(codeOf(harness.add))).toBeNull();
    }
    // A harness with no plugin keeps today's steps.
    await user.click(screen.getByRole("tab", { name: "Cursor" }));
    const cursor = within(screen.getByRole("tabpanel"));
    expect(cursor.getByRole("heading", { name: "Add the server to Cursor" })).toBeTruthy();
    expect(await violations()).toEqual([]);
  });

  it("keeps the steps of a server that is signed in to for a harness whose plugin adds no server, and offers that plugin as an extra", async () => {
    const closingNote = {
      install:
        "codex plugin marketplace add uketsugi/uketsugi && codex plugin add uketsugi@uketsugi",
      update: "codex plugin marketplace upgrade uketsugi && codex plugin add uketsugi@uketsugi",
      remove: "codex plugin remove uketsugi@uketsugi",
      adds_server: false,
      only: "It leaves a closing note and does no more.",
    };
    const info: ConnectInfo = {
      ...connectSignIn,
      harnesses: connectSignIn.harnesses.map((harness) =>
        harness.id === "codex"
          ? { ...harness, sign_in: "Run `codex mcp login uketsugi`.", plugin: closingNote }
          : harness,
      ),
    };
    api.use(answer("/api/connect", info), answer("/api/capabilities", signInCapabilities));
    const user = open("/connect");
    await user.click(await screen.findByRole("tab", { name: "Codex" }));
    const panel = within(screen.getByRole("tabpanel"));
    expect(panel.getByRole("heading", { name: "Add the server to Codex" })).toBeTruthy();
    expect(panel.getByRole("heading", { name: "Sign in from Codex" })).toBeTruthy();
    expect(panel.queryByRole("heading", { name: "Install the plugin in Codex" })).toBeNull();
    await user.click(panel.getByRole("button", { name: "With the plugin as well" }));
    expect(panel.getByText(codeOf(closingNote.install))).toBeTruthy();
    expect(panel.getByText(closingNote.only)).toBeTruthy();
    expect(panel.getByText(codeOf(closingNote.update))).toBeTruthy();
  });

  it("offers the plugin as an extra, behind a disclosure, with the way to type set-up for every session", async () => {
    const user = open("/connect");
    const [claude] = connect.harnesses;
    const panel = within(await screen.findByRole("tabpanel"));
    // The file is not in one place on every machine: the page gives the usual place and the
    // command the agent finds it with, and promises no path the agent may not write to.
    expect(panel.getByRole("heading", { name: /type the set-up command/ })).toBeTruthy();
    expect(panel.getByText(codeOf("/uketsugi:setup"))).toBeTruthy();
    expect(panel.getByText("~/.claude/CLAUDE.md")).toBeTruthy();
    expect(panel.getByText(claude?.instruction_file_command ?? "missing")).toBeTruthy();
    expect(
      panel.getByText(/unless your harness keeps its configuration somewhere else/),
    ).toBeTruthy();
    const disclosure = panel.getByRole("button", { name: "With the plugin as well" });
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");
    await user.click(disclosure);
    expect(panel.getByText(codeOf(claude?.plugin?.install ?? "missing"))).toBeTruthy();
    expect(panel.getByText(claude?.plugin?.remove ?? "missing")).toBeTruthy();
    expect(panel.getByText(/brings the server and the block itself/)).toBeTruthy();
    expect(await violations()).toEqual([]);
  });

  it("has one tab for each harness the server describes, changed from the keyboard", async () => {
    const user = open("/connect");
    (await screen.findByRole("tab", { name: "Claude Code" })).focus();
    await user.keyboard("{ArrowRight}{Enter}");
    const tabs = screen.getAllByRole("tab").map((tab) => tab.textContent);
    expect(tabs).toEqual(connect.harnesses.map((harness) => harness.name));
    expect(screen.getByRole("tab", { name: "Antigravity", selected: true })).toBeTruthy();
    const antigravity = within(screen.getByRole("tabpanel"));
    const added = connect.harnesses[1];
    expect(antigravity.getByText(codeOf(added?.add ?? "missing"))).toBeTruthy();
    // It offers no command, so the block is put in its file by hand; the plugin is an extra.
    expect(antigravity.queryByRole("heading", { name: /activate command/ })).toBeNull();
    expect(
      antigravity.getByRole("heading", { name: "Put the block in the instruction file" }),
    ).toBeTruthy();
    expect(antigravity.getByText(/Antigravity does not offer a server's commands/)).toBeTruthy();
    expect(antigravity.getByText("~/.gemini/GEMINI.md")).toBeTruthy();
    expect(antigravity.getByText(codeOf(connect.block))).toBeTruthy();
    await user.click(antigravity.getByRole("button", { name: "Copy the block" }));
    expect(await navigator.clipboard.readText()).toBe(connect.block);
    // The block is not shown a second time for reference.
    expect(antigravity.queryByRole("button", { name: "The block set-up writes" })).toBeNull();
    await user.click(antigravity.getByRole("button", { name: "With the plugin as well" }));
    expect(antigravity.getByText(codeOf(added?.plugin?.install ?? "missing"))).toBeTruthy();
    expect(antigravity.getByText(/nobody places it in a file/)).toBeTruthy();
    expect(await violations()).toEqual([]);
  });

  it("says of a plugin that adds neither the server nor the block what it does, and does not say it gives the block", async () => {
    const plugin = {
      install:
        "codex plugin marketplace add /opt/uketsugi/plugins && codex plugin add uketsugi@uketsugi",
      remove: "codex plugin remove uketsugi@uketsugi",
      adds_server: false,
      only: "It leaves a closing note and does no more: add the server and the block first.",
    };
    const harnesses = connect.harnesses.map((one) =>
      one.id === "codex" ? { ...one, plugin } : one,
    );
    api.use(answer("/api/connect", { ...connect, harnesses }));
    const user = open("/connect?harness=codex");
    const panel = within(await screen.findByRole("tabpanel"));
    await user.click(panel.getByRole("button", { name: "With the plugin as well" }));
    expect(panel.getByText(plugin.only)).toBeTruthy();
    expect(panel.getByText(codeOf(plugin.install))).toBeTruthy();
    expect(panel.queryByText(/nobody places it in a file/)).toBeNull();
  });

  it("tells Cursor's person which file to edit and what to put in it", async () => {
    open("/connect?harness=cursor");
    const panel = within(await screen.findByRole("tabpanel"));
    expect(panel.getByText(/In ~\/\.cursor\/mcp\.json, under "mcpServers", add:/)).toBeTruthy();
    expect(panel.getByText(codeOf(`"uketsugi": {"url": "${connect.mcp_url}"}`))).toBeTruthy();
  });

  it("keeps what a person has to do in sight, and puts what most people never need behind More about", async () => {
    const user = open("/connect?harness=cursor");
    const cursor = within(await screen.findByRole("tabpanel"));
    expect(
      cursor.getByText("Its agent asks you to approve the server before it uses it."),
    ).toBeTruthy();
    expect(cursor.queryByRole("button", { name: "More about Cursor" })).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Claude Code" }));
    const claude = within(await screen.findByRole("tabpanel"));
    const more = claude.getByRole("button", { name: "More about Claude Code" });
    expect(claude.queryByText(/refuses every call until its tools are allowed/)).toBeNull();
    await user.click(more);
    expect(await claude.findByText(/refuses every call until its tools are allowed/)).toBeTruthy();
  });

  it("says what a harness's allowing line allows, beside the line to paste and copy", async () => {
    const user = open("/connect?harness=codex");
    const codex = within(await screen.findByRole("tabpanel"));
    expect(codex.queryByText("echo approve-once")).toBeNull();
    await user.click(codex.getByRole("button", { name: "Allow the tools beforehand in Codex" }));
    expect(await codex.findByText(/and nothing else/)).toBeTruthy();
    expect(codex.getByText("echo approve-once")).toBeTruthy();
    expect(codex.getByText("approve-setting")).toBeTruthy();
    expect(codex.getByText(/with your own editor/)).toBeTruthy();
    expect(codex.getByText(/for that run only/)).toBeTruthy();
    await user.click(screen.getByRole("tab", { name: "Cursor" }));
    expect(
      within(await screen.findByRole("tabpanel")).queryByRole("button", {
        name: /Allow the tools beforehand/,
      }),
    ).toBeNull();
  });

  it("gives a client that is neither its URL, and the block to place", async () => {
    open("/connect?harness=other");
    const panel = within(await screen.findByRole("tabpanel"));
    expect(panel.getByText("Give the client this URL:")).toBeTruthy();
    // The URL is said once and given once to copy.
    expect(panel.getAllByText(codeOf(connect.mcp_url))).toHaveLength(2);
    expect(panel.queryByRole("button", { name: "With the plugin as well" })).toBeNull();
    expect(
      panel.getByRole("heading", { name: "Put the block in the instruction file" }),
    ).toBeTruthy();
  });

  it("says how a directory with no origin remote is named, and where to make a name of your own", async () => {
    open("/connect");
    const panel = within(await screen.findByRole("tabpanel"));
    expect(
      panel.getByText(
        /for a directory with no origin remote, by this machine.s name and the directory/,
      ),
    ).toBeTruthy();
    expect(panel.getByRole("link", { name: "Projects" }).getAttribute("href")).toBe("/projects");
  });

  it("shows the block for reference only: behind a disclosure, with nothing that copies it", async () => {
    const user = open("/connect");
    const disclosure = await screen.findByRole("button", { name: "The block set-up writes" });
    expect(disclosure.getAttribute("aria-expanded")).toBe("false");
    disclosure.focus();
    await user.keyboard("{Enter}");
    expect(disclosure.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText(BLOCK_START, { exact: false }).textContent).toBe(connect.block);
    expect(screen.queryByRole("button", { name: /copy.*block/i })).toBeNull();
    expect(await violations()).toEqual([]);
  });

  it("copies the activate command and says so", async () => {
    const user = open("/connect");
    await user.click(await screen.findByRole("button", { name: "Copy the activate command" }));
    expect(await navigator.clipboard.readText()).toBe("/uketsugi:activate");
    expect(await screen.findByText("Copied the activate command")).toBeTruthy();
  });

  it("waits for the first session and shows it when it arrives, with what it did", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.use(answer("/api/activity", { ...activity, recent: [], recent_total: 0 }));
    open("/connect");
    expect(await screen.findByText(/Waiting for the first session/)).toBeTruthy();

    api.use(answer("/api/activity", activity));
    await vi.advanceTimersByTimeAsync(5000);
    const sessions = within(await screen.findByRole("region", { name: "Recent sessions" }));
    expect(await sessions.findByText("s-7f2c")).toBeTruthy();
    expect(sessions.getByText("searched").querySelector("svg")).not.toBeNull();
    expect(sessions.getByText("2 refused for a missing project")).toBeTruthy();
    expect(sessions.queryByText("published")).toBeNull();
    expect(sessions.getByRole("status").textContent).toBe("1 recent sessions");
    expect(sessions.getByText(/Waiting for the next session/)).toBeTruthy();
  });
});
