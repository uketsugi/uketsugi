import type { Citation } from "@uketsugi/contracts";
import { Section } from "../drawer.tsx";
import { CitationMark } from "../ui.tsx";

/** A reference a browser can open. Anything else is shown as text, never as a link. */
function isWebAddress(ref: string): boolean {
  return /^https?:\/\//.test(ref);
}

export function Citations({ citations }: { citations: Citation[] }) {
  return (
    <Section title="Citations">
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
            {citation.quote === undefined ? null : (
              <blockquote className="border-l-2 border-line-strong pl-3 whitespace-pre-wrap">
                “{citation.quote}”
              </blockquote>
            )}
            <p className="flex flex-wrap items-center gap-2 text-ink-muted">
              {citation.kind}
              <CitationMark of={citation.class} reason={citation.reason} />
            </p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
