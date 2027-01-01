/**
 * The dashboard's own parts: Base UI for behaviour, Tailwind classes over the tokens in
 * `styles.css` for looks. A status is always drawn by `Mark`: a shape, a colour and a word.
 */
import { Button as BaseButton } from "@base-ui/react/button";
import { Collapsible } from "@base-ui/react/collapsible";
import { Input } from "@base-ui/react/input";
import {
  CITATION_WORD,
  type CitationClass,
  type FlagKind,
  type Status,
  type TaskState,
  type Trust,
} from "@uketsugi/contracts";
import { cva, cx, type VariantProps } from "class-variance-authority";
import { formatDistanceToNowStrict } from "date-fns";
import {
  Check,
  ChevronRight,
  Circle,
  CircleCheck,
  Copy,
  CopyPlus,
  CornerUpRight,
  EyeOff,
  FileDiff,
  Flag,
  Forward,
  Hand,
  LinkIcon,
  Lock,
  MessageSquareQuote,
  Shield,
  ShieldCheck,
  TimerOff,
  TriangleAlert,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { isGone, partsOf } from "./request.ts";
import { dayAndTimeOf } from "./time.ts";

export const buttonClass = cva(
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border font-medium whitespace-nowrap select-none disabled:cursor-default disabled:opacity-60",
  {
    variants: {
      tone: {
        outline: "border-line-strong bg-surface text-ink hover:bg-sunken",
        primary: "border-accent bg-accent text-on-accent hover:opacity-90",
        danger: "border-danger bg-surface text-danger hover:bg-danger-soft",
        destroy: "border-danger bg-danger text-on-danger hover:opacity-90",
        code: "border-code-muted bg-code text-code-ink hover:bg-white/10",
      },
      size: { sm: "h-7 px-2.5 text-xs", md: "h-8 px-3 text-sm" },
    },
    defaultVariants: { tone: "outline", size: "md" },
  },
);

type ButtonProps = Omit<BaseButton.Props, "className"> & VariantProps<typeof buttonClass>;

export function Button({ tone, size, ...props }: ButtonProps) {
  return <BaseButton {...props} className={buttonClass({ tone, size })} />;
}

type Tone = "ok" | "warn" | "neutral" | "info" | "danger";

const TONE: Record<Tone, string> = {
  ok: "bg-ok-soft text-ok-ink",
  warn: "bg-warn-soft text-warn-ink",
  neutral: "bg-neutral-soft text-neutral-ink",
  info: "bg-info-soft text-info-ink",
  danger: "bg-danger-soft text-danger-ink",
};

/** How one status is drawn: its colour and its shape. Its word is the contract's own, a citation's aside. */
export interface Look {
  readonly tone: Tone;
  readonly icon: LucideIcon;
}

export function Mark({ look, children }: { look: Look; children: ReactNode }) {
  const Icon = look.icon;
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE[look.tone],
      )}
    >
      <Icon aria-hidden className="size-3 shrink-0" />
      {children}
    </span>
  );
}

const STATUS: Record<Status, Look> = {
  confirmed: { tone: "ok", icon: CircleCheck },
  unconfirmed: { tone: "neutral", icon: Circle },
  superseded: { tone: "info", icon: CornerUpRight },
};

const REDACTED: Look = { tone: "danger", icon: EyeOff };

const FLAG: Record<FlagKind, Look> = {
  marked_stale: { tone: "warn", icon: Flag },
  possible_contradiction: { tone: "warn", icon: TriangleAlert },
  possible_duplicate: { tone: "warn", icon: CopyPlus },
  source_changed: { tone: "warn", icon: FileDiff },
};

const CITATION: Record<CitationClass, Look> = {
  checkable: { tone: "info", icon: LinkIcon },
  testimony: { tone: "neutral", icon: MessageSquareQuote },
};

const TRUST: Record<Trust, Look> = {
  reviewed: { tone: "ok", icon: ShieldCheck },
  unreviewed: { tone: "neutral", icon: Shield },
};

/** A fact's status in the contract's word, or "redacted" for a fact whose text is gone. */
export function StatusMark({ fact }: { fact: { status: Status; redacted: boolean } }) {
  if (fact.redacted) return <Mark look={REDACTED}>redacted</Mark>;
  return <Mark look={STATUS[fact.status]}>{fact.status}</Mark>;
}

/** A code of the contract as a person reads it: `marked_stale` reads "marked stale". */
export function inWords(code: string): string {
  return code.replaceAll("_", " ");
}

/** A text as it starts a sentence: its first letter in upper case. */
export function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A number of things, in words: "1 task", "3 tasks". */
export function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

/** A number with its thousands marked: 1,200. */
export function thousands(n: number): string {
  return new Intl.NumberFormat("en-US").format(n);
}

const TASK_STATE: Record<TaskState, Look> = {
  open: { tone: "neutral", icon: Circle },
  claimed: { tone: "info", icon: Hand },
  handed_off: { tone: "neutral", icon: Forward },
  done: { tone: "ok", icon: CircleCheck },
};

/** The states a task is shown in, in the order work moves through them. */
export const TASK_STATES = Object.keys(TASK_STATE) as TaskState[];

const LAPSED: Look = { tone: "warn", icon: TimerOff };

/** A task's state in the contract's word. A claimed task whose lease ran out is open again, and says why. */
export function TaskStateMark({ task }: { task: { state: TaskState; lapsed?: boolean } }) {
  if (task.lapsed === true) return <Mark look={LAPSED}>open · lease lapsed</Mark>;
  return <Mark look={TASK_STATE[task.state]}>{inWords(task.state)}</Mark>;
}

/** Who sees a record, as it is drawn: everyone on the server, or its person alone. */
export const SEEN_BY: Record<"private" | "shared", Look> = {
  shared: { tone: "info", icon: Users },
  private: { tone: "neutral", icon: Lock },
};

/** A record's flags, each in the contract's word. */
export function FlagMarks({ flags }: { flags: readonly FlagKind[] }) {
  return flags.map((kind) => (
    <Mark key={kind} look={FLAG[kind]}>
      {inWords(kind)}
    </Mark>
  ));
}

export function TrustMark({ trust }: { trust: Trust }) {
  return <Mark look={TRUST[trust]}>{trust}</Mark>;
}

/**
 * A citation's class in the words a person reads (`CITATION_WORD`), with the reason when it is
 * testimony, drawn in no colour a confirmation has: nothing checked it.
 */
export function CitationMark({ of, reason }: { of: CitationClass; reason?: string }) {
  const word = CITATION_WORD[of];
  return <Mark look={CITATION[of]}>{reason === undefined ? word : `${word} · ${reason}`}</Mark>;
}

/** A link that narrows a list, among its alternatives; the one in force is marked `aria-current`. */
export const FILTER_LINK =
  "inline-flex h-8 items-center rounded-md border border-line-strong bg-surface px-3 font-medium hover:bg-sunken aria-[current]:border-accent aria-[current]:bg-accent-soft aria-[current]:text-accent-ink";

export function Card({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <section aria-label={label} className="rounded-lg border border-line bg-surface">
      {children}
    </section>
  );
}

/** What a form's submit does: no page load, and nothing again while the first is on its way. */
export const submitOnce =
  (busy: boolean, run: () => void) =>
  (event: FormEvent): void => {
    event.preventDefault();
    if (!busy) run();
  };

/** A line of text the person types, at the width the form wants. */
export function TextBox({
  width,
  onText,
  ...rest
}: Omit<ComponentProps<typeof Input>, "onChange"> & {
  width: string;
  onText: (text: string) => void;
}) {
  return (
    <Input
      {...rest}
      onChange={(event) => onText(event.target.value)}
      className={cx("h-8 max-w-full rounded-md border border-line-strong bg-surface px-3", width)}
    />
  );
}

/** A time as "4 minutes ago", with the exact time for whoever asks. */
export function Ago({ at }: { at: string }) {
  return (
    <time dateTime={at} title={dayAndTimeOf(at)}>
      {formatDistanceToNowStrict(new Date(at), { addSuffix: true })}
    </time>
  );
}

/**
 * Copies `text`. Where the browser has no clipboard (it offers one to an https page or a local one
 * only) or refuses the copy, the button says so and selects `shown`, the text on the page, which
 * the person then copies by hand.
 */
export function CopyButton({
  text,
  shown,
  label,
  tone,
}: {
  text: string;
  shown: RefObject<HTMLElement | null>;
  label: string;
  tone?: "code";
}) {
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => {
    if (copied !== true) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const byHand = () => {
    setCopied(false);
    if (shown.current !== null) window.getSelection()?.selectAllChildren(shown.current);
  };
  const copy = () => {
    if (navigator.clipboard === undefined) return byHand();
    navigator.clipboard.writeText(text).then(() => setCopied(true), byHand);
  };
  const Icon = copied === true ? Check : Copy;
  return (
    <>
      <Button size="sm" tone={tone} aria-label={`Copy ${label}`} onClick={copy}>
        <Icon aria-hidden className="size-3" />
        {copied === true ? "Copied" : copied === false ? "Copy by hand" : "Copy"}
      </Button>
      <span role="status" className="sr-only">
        {copied === true
          ? `Copied ${label}`
          : copied === false
            ? `Could not copy ${label}: the text is selected, copy it by hand.`
            : ""}
      </span>
    </>
  );
}

/** How a command or a name is drawn inside a sentence. */
export const INLINE_CODE =
  "rounded-sm bg-neutral-soft px-1 py-0.5 font-mono text-[0.8125rem] [overflow-wrap:anywhere]";

/**
 * A project's key or a path, in code type: it may break after a `/`, a `-`, a `.` or a `_` and
 * nowhere else, unless one piece alone is wider than its line.
 */
export function Key({ text }: { text: string }) {
  const parts = text.split(/(?<=[/\-._])/);
  return (
    <span className="font-mono [overflow-wrap:anywhere]">
      {parts.map((part, at) => (
        <Fragment key={at}>
          {part}
          {at < parts.length - 1 ? <wbr /> : null}
        </Fragment>
      ))}
    </span>
  );
}

/** A sentence the server says, with what it puts in backticks shown as code. */
export function Said({ text }: { text: string }) {
  return text.split("`").map((part, index) =>
    index % 2 === 1 ? (
      <code key={index} className={INLINE_CODE}>
        {part}
      </code>
    ) : (
      part
    ),
  );
}

/** Text a person copies or types: a command, a URL, a configuration. It wraps and never scrolls. */
export function CodeBlock({ text, label }: { text: string; label: string }) {
  const shown = useRef<HTMLElement>(null);
  return (
    <div className="flex items-start gap-3 rounded-md bg-code p-3 text-code-ink [--focus:var(--focus-on-code)]">
      <pre className="min-w-0 flex-1 font-mono text-[0.8125rem] leading-relaxed break-words whitespace-pre-wrap">
        <code ref={shown}>{text}</code>
      </pre>
      <CopyButton text={text} shown={shown} label={label} tone="code" />
    </div>
  );
}

/** A failure in its three parts: what happened, what it means, what to do next. */
export function ErrorPanel({
  error,
  onRetry,
  brief = false,
}: {
  error: unknown;
  onRetry?: () => void;
  /** For what is plainly the person's to mend, such as a name: only what is wrong and what to do. */
  brief?: boolean;
}) {
  const parts = partsOf(error);
  return (
    <div
      role="alert"
      className="flex gap-3 rounded-lg border border-danger bg-danger-soft p-4 text-danger-ink"
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <div className="space-y-1">
        <p className="font-semibold">{parts.what}</p>
        {brief ? null : <p>{parts.meaning}</p>}
        <p>{parts.next}</p>
        {parts.retry && onRetry !== undefined ? (
          <p className="pt-1">
            <Button size="sm" onClick={onRetry}>
              Try again
            </Button>
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** What a page reads of a query to show where it stands. */
interface Queried<T> {
  readonly data: T | undefined;
  readonly isError: boolean;
  readonly error: unknown;
  refetch(): unknown;
}

/**
 * A query's failure, with the button that asks again. `inset` is the padding it takes inside a
 * card.
 */
export function QueryFailed({ query, inset }: { query: Queried<unknown>; inset?: string }) {
  const panel = <ErrorPanel error={query.error} onRetry={() => void query.refetch()} />;
  return inset === undefined ? panel : <div className={inset}>{panel}</div>;
}

/**
 * Where a query stands: "Loading" the `what` until it has its data, its failure with a retry, and
 * once it has the data, what `children` makes of it. A read that fails after the data came leaves
 * the data on screen with the failure beside it, unless the answer is that the thing is gone or
 * not the person's (401, 403, 404): what was shown of it must not stay.
 */
export function QueryState<T>(props: {
  query: Queried<T>;
  what: string;
  inset?: string;
  children: (data: T) => ReactNode;
}) {
  const { query } = props;
  if (query.isError && (query.data === undefined || isGone(query.error))) {
    return <QueryFailed query={query} inset={props.inset} />;
  }
  if (query.data === undefined) return <Loading what={props.what} />;
  return (
    <>
      {query.isError ? <QueryFailed query={query} inset={props.inset} /> : null}
      {props.children(query.data)}
    </>
  );
}

export function Loading({ what }: { what: string }) {
  return (
    <p role="status" className="p-4 text-ink-muted">
      Loading {what}…
    </p>
  );
}

/** An empty page: one sentence and at most one action. */
export function Empty({ sentence, children }: { sentence: ReactNode; children?: ReactNode }) {
  return (
    <div className="space-y-3 p-6 text-center">
      <p className="text-ink-muted">{sentence}</p>
      {children}
    </div>
  );
}

/** An empty page's action when it is something to say to an agent: the words, and a button that copies them. */
export function ToSay({ text, label }: { text: string; label: string }) {
  const shown = useRef<HTMLSpanElement>(null);
  return (
    <p className="flex flex-wrap items-center justify-center gap-2">
      <span>
        “<span ref={shown}>{text}</span>”
      </span>
      <CopyButton text={text} shown={shown} label={label} />
    </p>
  );
}

/** What is kept behind one line the person opens: shut at first, open by keyboard. */
export function Fold({
  title,
  panel,
  children,
}: {
  title: string;
  panel: string;
  children: ReactNode;
}) {
  return (
    <Collapsible.Root className="border-t border-line pt-3">
      <Collapsible.Trigger className="group flex cursor-pointer items-center gap-1 rounded-sm font-medium">
        <ChevronRight aria-hidden className="size-4 group-data-panel-open:rotate-90" />
        {title}
      </Collapsible.Trigger>
      <Collapsible.Panel className={panel}>{children}</Collapsible.Panel>
    </Collapsible.Root>
  );
}
