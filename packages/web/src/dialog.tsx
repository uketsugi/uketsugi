/** The dashboard's dialog that asks before a change: what it says, the two ways out, and where the focus goes. */
import { AlertDialog } from "@base-ui/react/alert-dialog";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { Button, ErrorPanel } from "./ui.tsx";

/** How a dialog that asks before a change is drawn: centred, over a dimmed page. */
const DIALOG = {
  backdrop: "fixed inset-0 bg-black/40",
  popup:
    "fixed top-1/2 left-1/2 flex max-h-[calc(100dvh-2rem)] w-[28rem] max-w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-lg border border-line bg-surface p-5 shadow-xl",
  /** What the change says and why it last failed: it scrolls when it is long, and the title and both buttons stay on screen. */
  body: "min-h-0 space-y-4 overflow-y-auto overscroll-contain [overflow-wrap:anywhere]",
} as const;

export interface ConfirmDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The button that opens the dialog, and what it says. */
  readonly trigger: ReactElement;
  readonly triggerText: ReactNode;
  readonly title: string;
  /** What the change does, said before it is made: short, since a screen reader reads it as the dialog's description. */
  readonly children: ReactNode;
  /** What may be long that the change goes by (a fact's whole text): read in the dialog's region, and not part of its description. */
  readonly detail?: ReactNode;
  /** Why the change last failed, where it did. */
  readonly failure?: ReactNode;
  /** The words of the button that leaves things as they are. */
  readonly keep: string;
  /** The button that makes the change. */
  readonly change: {
    readonly text: string;
    readonly tone: "primary" | "destroy";
    readonly disabled?: boolean;
    readonly onClick: () => void;
  };
  /** Where the focus goes when the dialog closes, where not back to its button. */
  readonly finalFocus?: AlertDialog.Popup.Props["finalFocus"];
}

/**
 * A change a person is asked about before it is made: what it does, and the two ways out. The
 * focus starts on the button that leaves things as they are, where the whole text fits; where it
 * does not, on the region that scrolls, which has a name, so that a keyboard reads it before it
 * decides.
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const { change } = props;
  const region = useRef<HTMLDivElement | null>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const fits = () =>
    region.current === null || region.current.scrollHeight <= region.current.clientHeight;
  // A tab stop only where there is something to scroll: a keyboard cannot reach what is not hidden.
  // Measured once the dialog is drawn and again whenever its size changes (a window turned, a failure added), and not only when it is opened, since it has no size before it is drawn.
  const [scrolls, setScrolls] = useState(false);
  const watching = useRef<ResizeObserver | null>(null);
  const measure = useCallback((node: HTMLDivElement | null) => {
    watching.current?.disconnect();
    region.current = node;
    if (node === null || typeof ResizeObserver === "undefined") return;
    const look = () => setScrolls(node.scrollHeight > node.clientHeight);
    look();
    watching.current = new ResizeObserver(look);
    watching.current.observe(node);
  }, []);
  useLayoutEffect(() => {
    if (region.current !== null) setScrolls(!fits());
  });
  // Where it turned out to scroll after the focus went to the button, the focus goes to it, as it would have.
  useLayoutEffect(() => {
    if (scrolls && document.activeElement === keep.current) region.current?.focus();
  }, [scrolls]);
  return (
    <AlertDialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <AlertDialog.Trigger render={props.trigger}>{props.triggerText}</AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop forceRender className={DIALOG.backdrop} />
        <AlertDialog.Popup
          finalFocus={props.finalFocus}
          initialFocus={() => (fits() ? keep.current : region.current)}
          className={DIALOG.popup}
        >
          <AlertDialog.Title className="shrink-0 text-base font-semibold">
            {props.title}
          </AlertDialog.Title>
          <div
            ref={measure}
            role="region"
            aria-label={`${props.title} Everything it says`}
            className={DIALOG.body}
            tabIndex={scrolls ? 0 : -1}
          >
            <AlertDialog.Description render={<div />}>{props.children}</AlertDialog.Description>
            {props.detail}
            {props.failure}
          </div>
          <div className="flex shrink-0 justify-end gap-2">
            <AlertDialog.Close ref={keep} render={<Button />}>
              {props.keep}
            </AlertDialog.Close>
            <Button tone={change.tone} disabled={change.disabled} onClick={change.onClick}>
              {change.text}
            </Button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** What a change that asks first needs of the mutation that makes it. */
interface Mutation {
  mutate(variables: void, options: { onSuccess: () => void }): void;
  reset(): void;
  readonly isError: boolean;
  readonly isPending: boolean;
  readonly error: unknown;
}

/** What a dialog is asked with, but for what the mutation decides: its text is the question's own. */
interface ChangeDialogProps extends Pick<
  ConfirmDialogProps,
  "trigger" | "triggerText" | "title" | "children" | "detail" | "keep" | "finalFocus"
> {
  readonly mutation: Mutation;
  /** The words of the button that makes the change. */
  readonly text: string;
  /** `destroy` for what cannot be undone, which is the default. */
  readonly tone?: "primary" | "destroy";
}

/**
 * A change that cannot be undone, asked about before it is made: the dialog opens, shows why the
 * last try failed, and closes itself when the mutation succeeds.
 */
export function ChangeDialog({ mutation, text, tone = "destroy", ...rest }: ChangeDialogProps) {
  const [open, setOpen] = useState(false);
  return (
    <ConfirmDialog
      {...rest}
      open={open}
      onOpenChange={(next) => {
        if (next) mutation.reset();
        setOpen(next);
      }}
      failure={mutation.isError ? <ErrorPanel error={mutation.error} /> : null}
      change={{
        text,
        tone,
        disabled: mutation.isPending,
        onClick: () => mutation.mutate(undefined, { onSuccess: () => setOpen(false) }),
      }}
    />
  );
}
