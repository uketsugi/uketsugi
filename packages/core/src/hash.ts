import canonicalize from "canonicalize";
import type { Citation, ClassedCitation } from "./domain.ts";
import { normalizeText } from "./text/analyze.ts";

const encoder = new TextEncoder();

/** Bytes as lower-case hex. */
export function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** SHA-256 of a text's UTF-8 bytes, in hex. */
export async function sha256Hex(text: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))));
}

/** The canonical JSON text of a value (RFC 8785): what is hashed, never the stored JSON. */
export function canonicalJson(value: unknown): string {
  return canonicalize(value) ?? "null";
}

/** How a repeated publish of one claim by one author is recognised: the hash of the normalized claim. */
export function claimHashOf(claim: string): Promise<string> {
  return sha256Hex(normalizeText(claim));
}

/** A citation without the person's leave to read its quote: that leave is not what the fact says. */
export function unreleased(citation: Citation): Citation {
  const rest = { ...citation };
  if (rest.kind === "person") delete rest.released;
  return rest;
}

/** The hash of everything a fact says: an event records it before and after a change. */
export function contentHashOf(content: {
  claim: string;
  detail: string | null;
  question: string | null;
  citations: readonly ClassedCitation[];
}): Promise<string> {
  // That the person released a quote is their leave to read it, not what the fact says.
  const citations = content.citations.map(({ citation }) => unreleased(citation));
  return sha256Hex(
    canonicalJson({
      claim: content.claim,
      detail: content.detail,
      question: content.question,
      citations,
    }),
  );
}
