import { useState, type ReactNode } from "react";
import { ErrorPanel, QueryState } from "./ui.tsx";

/** Where a drawer keeps why a change of its record failed: the button that made it may go with the next answer, and the words stay. */
export interface Refusal {
  readonly hold: (error: unknown) => void;
  readonly clear: () => void;
}

/** A drawer's refusal, and the panel that says it: put the panel where the drawer's body ends, outside what is read again. */
export function useRefusal(): { refusal: Refusal; panel: ReactNode } {
  const [held, hold] = useState<{ error: unknown } | null>(null);
  const refusal = {
    hold: (error: unknown) => hold({ error }),
    clear: () => hold(null),
  };
  // While a dialog is open the page behind it is marked aria-hidden, and a dialog that shows its own failure says it there: this copy is not drawn then.
  const panel =
    held === null ? null : (
      <div className="in-aria-hidden:hidden">
        <ErrorPanel error={held.error} />
      </div>
    );
  return { refusal, panel };
}

/** A drawer's record as its query reads it, with the refusal of any change of it kept outside what is read again. */
export function Record<T>(props: {
  query: Parameters<typeof QueryState<T>>[0]["query"];
  what: string;
  children: (data: T, refusal: Refusal) => ReactNode;
}) {
  const { refusal, panel } = useRefusal();
  return (
    <>
      <QueryState query={props.query} what={props.what}>
        {(data) => props.children(data, refusal)}
      </QueryState>
      {panel}
    </>
  );
}
