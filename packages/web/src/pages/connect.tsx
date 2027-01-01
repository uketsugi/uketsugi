/**
 * Connect: for each harness the server describes, what the person runs to connect it: the
 * address added to the harness, then the command typed in a session. The lines are those this
 * server needs, with a token or without. A harness's plugin is an extra, behind a disclosure, except
 * where the server's harnesses sign in themselves and it makes the plugin: that is the way in.
 * Where the harness offers no command, the block goes in its instruction file by hand.
 */
import { Collapsible } from "@base-ui/react/collapsible";
import { Tabs } from "@base-ui/react/tabs";
import {
  harnessesSignIn,
  type CapabilityDescriptor,
  type ConnectHarness,
  type ConnectInfo,
} from "@uketsugi/contracts";
import { useQuery } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { createContext, use, useRef, type ReactNode } from "react";
import { capabilitiesQuery, connectQuery } from "../api.ts";
import { RecentSessions } from "./recent-sessions.tsx";
import { Page } from "../shell.tsx";
import { Card, CodeBlock, CopyButton, Fold, INLINE_CODE, QueryState, Said } from "../ui.tsx";

const route = getRouteApi("/connect");

type Words = CapabilityDescriptor["dashboard"];

/** What this edition's server says of the token, for every step below. */
const WordsContext = createContext<Words | null>(null);

function useWords(): Words {
  const words = use(WordsContext);
  if (words === null) throw new Error("the Connect page was rendered without the server's words");
  return words;
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="space-y-2 pl-1">
      <h2 className="font-semibold">{title}</h2>
      {children}
    </li>
  );
}

/** Where the server is and what it asks of a harness: what every way of connecting starts from. */
function ServerAndToken({ info }: { info: ConnectInfo }) {
  const words = useWords();
  const url = useRef<HTMLElement>(null);
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-1.5">
      <dt className="text-ink-muted">Server URL</dt>
      <dd className="flex flex-wrap items-center gap-2">
        <code ref={url} className={INLINE_CODE}>
          {info.mcp_url}
        </code>
        <CopyButton text={info.mcp_url} shown={url} label="the server URL" />
      </dd>
      {harnessesSignIn(words) ? null : (
        <>
          <dt className="text-ink-muted">Token</dt>
          <dd>
            {info.needs_token ? (
              <Said text={words.token_row} />
            ) : (
              "none: this server takes a harness on this machine by its address alone, while you are its only person."
            )}
          </dd>
        </>
      )}
    </dl>
  );
}

/**
 * Lines a person runs in a shell, which read the token from a variable of that shell where this
 * server needs one: the line that sets it comes first, since with it unset the harness is given
 * no token and the server refuses it. Where it needs none the lines are shown as they are.
 */
function ShellLines({ lines, label, info }: { lines: string; label: string; info: ConnectInfo }) {
  const words = useWords();
  if (!info.needs_token || !("token_command" in words))
    return <CodeBlock text={lines} label={label} />;
  return (
    <>
      <p>
        <Said text={words.shell_intro} />
      </p>
      <CodeBlock text={`${words.token_command}\n${lines}`} label={label} />
      <p className="text-ink-muted">
        <Said text={words.shell_elsewhere} />
      </p>
    </>
  );
}

/** How the server is added to a harness by its URL: a command to run, or the URL to give the client. */
function AddServer({ harness, info }: { harness: ConnectHarness; info: ConnectInfo }) {
  const words = useWords();
  const typed = harness.add_kind === "command";
  const filed = harness.add_kind === "file";
  return (
    <Step title={`Add the server to ${harness.name}`}>
      <ServerAndToken info={info} />
      {typed ? (
        <>
          <ShellLines
            lines={harness.add}
            label={`what adds the server to ${harness.name}`}
            info={info}
          />
          {harness.remove === undefined ||
          !info.needs_token ||
          !("token_change" in words) ? null : (
            <p className="text-ink-muted">
              <Said
                text={words.token_change
                  .replaceAll("{harness}", harness.name)
                  .replaceAll("{remove}", harness.remove)}
              />
            </p>
          )}
        </>
      ) : (
        <>
          <p>{filed ? harness.add_where : "Give the client this URL:"}</p>
          <CodeBlock text={harness.add} label={`what adds the server to ${harness.name}`} />
        </>
      )}
    </Step>
  );
}

/** Where harnesses sign in themselves, a step of its own: what to do in the harness once the server is added. */
function SignInStep({ harness }: { harness: ConnectHarness }) {
  if (harness.sign_in === undefined) return null;
  return (
    <Step title={`Sign in from ${harness.name}`}>
      <p>
        <Said text={harness.sign_in} />
      </p>
    </Step>
  );
}

/**
 * The next step: the command that uses memory in one session and writes nothing, where the
 * harness offers it. Where it does not, the block goes in its instruction file by hand.
 */
function UseIt({ harness, info }: { harness: ConnectHarness; info: ConnectInfo }) {
  if (harness.activate === undefined) return <WriteBlock harness={harness} info={info} />;
  return (
    <Step title="Type the activate command in a session">
      <CodeBlock text={harness.activate} label="the activate command" />
      <p className="text-ink-muted">
        {info.commands.activate.description} It writes nothing: type it again in the next session.
      </p>
    </Step>
  );
}

/**
 * The step that puts the block in the instruction file, for every session. Where the harness
 * offers the server's commands the person types one and the agent writes the block. Where it
 * does not, the person pastes the block, so it is given here to copy, with the file it goes in
 * where the server knows it.
 */
function WriteBlock({ harness, info }: { harness: ConnectHarness; info: ConnectInfo }) {
  const file =
    harness.instruction_file === undefined ? (
      "its user-level instruction file"
    ) : (
      <code className={INLINE_CODE}>{harness.instruction_file}</code>
    );
  if (harness.setup !== undefined)
    return (
      <Step title="Or have every session use it: type the set-up command">
        <CodeBlock text={harness.setup} label="the set-up command" />
        {harness.instruction_file_command === undefined ? (
          <p className="text-ink-muted">
            {info.commands.setup.description} The agent writes the block first in {file}, once. Your
            harness may ask you to approve the edit. Every later session then uses memory with
            nothing typed.
          </p>
        ) : (
          // The file is not in the same place on every machine, so the agent is not left to
          // guess it: it runs the command the server gives it and writes where that says.
          <p className="text-ink-muted">
            {info.commands.setup.description} The agent writes the block first in that file, once.
            The file is {file} unless your harness keeps its configuration somewhere else, so the
            agent finds it by running{" "}
            <code className={INLINE_CODE}>{harness.instruction_file_command}</code>. Your harness
            may ask you to approve that command and the edit. Every later session then uses memory
            with nothing typed.
          </p>
        )}
      </Step>
    );
  return (
    <Step title="Put the block in the instruction file">
      <p>
        {harness.instruction_file === undefined
          ? "Where the client lists a server's prompts as commands, type its set-up command and the agent does this. Where it does not, put"
          : `${harness.name} does not offer a server's commands, so nothing writes the block for you. Put`}{" "}
        this block at the very top of {file}, making the file if it is not there and keeping what it
        already holds below the block:
      </p>
      <CodeBlock text={info.block} label="the block" />
      <p className="text-ink-muted">Every later session then uses memory with nothing typed.</p>
    </Step>
  );
}

/**
 * An extra, never needed: the harness's plugin. Where it also adds the server it is instead of
 * the steps above; where it does not, it comes after them.
 */
function WithPlugin({ harness, info }: { harness: ConnectHarness; info: ConnectInfo }) {
  const { plugin } = harness;
  if (plugin === undefined) return null;
  const label = `what installs the plugin for ${harness.name}`;
  return (
    <Fold title="With the plugin as well" panel="space-y-3 pt-3">
      {plugin.adds_server ? (
        <>
          <p>
            The plugin adds the server itself: install it instead of adding the server above. Every
            session then starts with its project&apos;s brief in front of the agent and uses memory
            with nothing typed, and where a session stopped is kept as a note for the next one. It
            tells the server the repository&apos;s origin remote and the last message of each turn.
          </p>
          <ShellLines lines={plugin.install} label={label} info={info} />
        </>
      ) : (
        <>
          <p>
            {plugin.only ??
              "The plugin gives every session the block as a standing rule, so nobody places it in a file. Install it after adding the server."}
          </p>
          <CodeBlock text={plugin.install} label={label} />
        </>
      )}
      <p className="text-ink-muted">
        To take it out again: <code className={INLINE_CODE}>{plugin.remove}</code>.
      </p>
    </Fold>
  );
}

/**
 * Where the server's plugin is the way in (its harnesses sign in themselves, and the server makes
 * the plugin for its own address): the one line and the sign-in, with what it replaces said before
 * the line is pasted, and then how it is updated and taken out.
 */
function PluginSteps({
  harness,
  plugin,
}: {
  harness: ConnectHarness;
  plugin: NonNullable<ConnectHarness["plugin"]>;
}) {
  return (
    <>
      <ol className="list-decimal space-y-5 pl-5 marker:font-semibold">
        <Step title={`Install the plugin in ${harness.name}`}>
          {plugin.replaces === undefined || plugin.take_out === undefined ? null : (
            <div className="space-y-2 rounded-md border border-line bg-sunken p-3 text-ink-muted">
              <p>
                <Said text={plugin.replaces} />
              </p>
              <CodeBlock
                text={plugin.take_out}
                label={`what takes out an earlier uketsugi from ${harness.name}`}
              />
            </div>
          )}
          <CodeBlock text={plugin.install} label={`what installs the plugin for ${harness.name}`} />
          <p className="text-ink-muted">
            It adds the server and gives every session the block as a standing rule, so nothing is
            typed in a session. Nothing here asks for a token.
          </p>
          {plugin.if_stuck === undefined ? null : (
            <p className="text-ink-muted">
              <Said text={plugin.if_stuck} />
            </p>
          )}
        </Step>
        <SignInStep harness={harness} />
      </ol>
      <div className="space-y-2 border-t border-line pt-3">
        <p>
          <span className="font-medium">To update it</span> (an installed plugin does not update
          itself):
        </p>
        {plugin.update === undefined ? null : (
          <CodeBlock text={plugin.update} label={`what updates the plugin for ${harness.name}`} />
        )}
        <p>
          <span className="font-medium">To remove it</span>, signing out as well:
        </p>
        <CodeBlock text={plugin.remove} label={`what removes the plugin for ${harness.name}`} />
      </div>
    </>
  );
}

/** What allows the server's tools beforehand, where the harness's add command has no option for it: what it allows, a command for one run, and the setting to write for good. */
function Approve({ harness }: { harness: ConnectHarness }) {
  const { approve } = harness;
  if (approve === undefined) return null;
  return (
    <Fold title={`Allow the tools beforehand in ${harness.name}`} panel="space-y-3 pt-3">
      <p className="font-medium">For one run with nobody at the terminal, paste this:</p>
      <CodeBlock
        text={approve.once}
        label={`what allows the server's tools for one run of ${harness.name}`}
      />
      <p>
        <Said text={approve.once_says} />
      </p>
      <p className="font-medium">To keep it for every run:</p>
      <p>
        <Said text={approve.file} /> <Said text={approve.says} />
      </p>
      <CodeBlock
        text={approve.setting}
        label={`what to write to allow the server's tools in ${harness.name}`}
      />
    </Fold>
  );
}

function Steps({ harness, info }: { harness: ConnectHarness; info: ConnectInfo }) {
  const signedInPlugin = harnessesSignIn(useWords()) ? harness.plugin : undefined;
  return (
    <div className="space-y-5 p-5">
      {signedInPlugin === undefined ? (
        <>
          <ol className="list-decimal space-y-5 pl-5 marker:font-semibold">
            <AddServer harness={harness} info={info} />
            <SignInStep harness={harness} />
            <UseIt harness={harness} info={info} />
            {harness.activate !== undefined && harness.setup !== undefined ? (
              <WriteBlock harness={harness} info={info} />
            ) : null}
          </ol>
          <WithPlugin harness={harness} info={info} />
        </>
      ) : (
        <PluginSteps harness={harness} plugin={signedInPlugin} />
      )}
      <Approve harness={harness} />
      {harness.note === undefined ? null : (
        <p className="text-ink-muted">
          <Said text={harness.note} />
        </p>
      )}
      {harness.more === undefined ? null : (
        <Fold title={`More about ${harness.name}`} panel="pt-3 text-ink-muted">
          <Said text={harness.more} />
        </Fold>
      )}
      <p className="border-t border-line pt-4 text-ink-muted">
        An agent names its project by the repository&apos;s origin remote, or, for a directory with
        no origin remote, by this machine&apos;s name and the directory, as the block says; that
        project appears on Projects once an agent writes there. To keep such work under a name of
        your own, make a project name on{" "}
        <Link to="/projects" className="font-medium underline">
          Projects
        </Link>
        .
      </p>
      {harness.known === undefined ? null : (
        <p className="text-xs text-ink-muted">
          How this is known: <Said text={harness.known} />.
        </p>
      )}
    </div>
  );
}

function BlockReference({ block }: { block: string }) {
  return (
    <Collapsible.Root className="border-t border-line px-5 py-3">
      <Collapsible.Trigger className="group flex cursor-pointer items-center gap-1 rounded-sm font-medium">
        <ChevronRight aria-hidden className="size-4 group-data-panel-open:rotate-90" />
        The block set-up writes
      </Collapsible.Trigger>
      <Collapsible.Panel className="space-y-2 pt-2">
        <p className="text-ink-muted">
          For reference. Where a client offers the set-up command, the agent writes this block and
          nobody pastes it.
        </p>
        <pre className="rounded-md bg-sunken p-3 font-mono text-[0.8125rem] break-words whitespace-pre-wrap">
          {block}
        </pre>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
}

const TAB =
  "h-8 cursor-pointer rounded-md border border-line-strong bg-surface px-3 font-medium hover:bg-sunken data-active:border-accent data-active:bg-accent-soft data-active:text-accent-ink";

/** One tab for each harness the server describes, in the server's order. */
function Harnesses({ info }: { info: ConnectInfo }) {
  const { harness } = route.useSearch();
  const navigate = route.useNavigate();
  const selected = info.harnesses.find((each) => each.id === harness) ?? info.harnesses[0];
  return (
    <Tabs.Root
      value={selected?.id ?? null}
      onValueChange={(id) => void navigate({ search: { harness: String(id) }, replace: true })}
      className="space-y-4"
    >
      <Tabs.List aria-label="Where you work" className="flex flex-wrap gap-2">
        {info.harnesses.map((each) => (
          <Tabs.Tab key={each.id} value={each.id} className={TAB}>
            {each.name}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {info.harnesses.map((each) => (
        <Tabs.Panel key={each.id} value={each.id}>
          <Card>
            <Steps harness={each} info={info} />
            {each.setup === undefined ? null : <BlockReference block={info.block} />}
          </Card>
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  );
}

export function ConnectPage() {
  const connect = useQuery(connectQuery);
  const capabilities = useQuery(capabilitiesQuery);
  return (
    <Page title="Connect an agent" lead="Pick where you work, then run what it shows.">
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <QueryState query={capabilities} what="the set-up">
          {({ dashboard }) => (
            <QueryState query={connect} what="the set-up">
              {(data) => (
                <WordsContext value={dashboard}>
                  <Harnesses info={data} />
                </WordsContext>
              )}
            </QueryState>
          )}
        </QueryState>
        <RecentSessions />
      </div>
    </Page>
  );
}
