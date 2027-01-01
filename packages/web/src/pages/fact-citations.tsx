import type { Citation } from "@uketsugi/contracts";
import type { ReactNode } from "react";
import { Section } from "../drawer.tsx";
import { CitationMark } from "../ui.tsx";

/** A reference a browser can open. Anything else is shown as text, never as a link. */
function isWebAddress(ref: string): boolean {
  return /^https?:\/\//.test(ref);
}

/** What the person who said the words did with them before they were shown to the group, in words. */
const CUT = {
  left_out: "The person who said these words left them out.",
  shortened: "The person who said these words shortened them: this is all that was shown.",
} as const;

/**
 * Where a fact comes from. `quoteOf` draws a person's words in place of the quote itself, where the
 * person is deciding what to show of them.
 */
export function Citations({
  citations,
  quoteOf,
  title = "Citations",
  plain = false,
}: {
  /** Leaves out what the code calls each citation, for a page of people who do not read it. */
  plain?: boolean;
  citations: Citation[];
  /** What the heading says: a page for people who do not read code names it in its own words. */
  title?: string;
  quoteOf?: (citation: Citation, index: number) => ReactNode;
}) {
  return (
    <Section title={title}>
      <ul className="space-y-2">
        {citations.map((citation, index) => (
          <li
            key={`${index} ${citation.ref}`}
            className="space-y-1.5 rounded-md border border-line p-3"
          >
            <p className="font-mono text-[0.8125rem] break-all">
              {isWebAddress(citation.ref) ? (
                <a href={citation.ref} rel="noreferrer" className="rounded-sm underline">
                  {citation.ref}
                </a>
              ) : (
                citation.ref
              )}
            </p>
            {quoteOf?.(citation, index) ??
              (citation.quote === undefined ? null : (
                <blockquote className="border-l-2 border-line-strong pl-3 whitespace-pre-wrap">
                  “{citation.quote}”
                </blockquote>
              ))}
            {citation.quote_cut === undefined ? null : (
              <p className="text-ink-muted">{CUT[citation.quote_cut]}</p>
            )}
            {plain ? null : (
              <p className="flex flex-wrap items-center gap-2 text-ink-muted">
                {citation.kind}
                <CitationMark of={citation.class} reason={citation.reason} />
              </p>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}
