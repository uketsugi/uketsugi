import { ToolFailure } from "./failure.ts";
import { hasContact, scanText } from "./scan/scanner.ts";

/**
 * The one line a group's project says of itself, `name` or `about`: what a shared text goes
 * through. It is one line; a secret in it is refused, and so is a phone number or an e-mail
 * address unless the form said that everybody in the group sees the line, which is then meant.
 */
export function groupLine(
  field: "name" | "about",
  text: string | undefined,
  contactsMeant: boolean,
) {
  const line = text?.trim() ?? "";
  if (line === "") return null;
  const label = field === "name" ? "The display name" : "The line on what the work is";
  if (/[\r\n]/.test(line)) {
    throw notCreated(`${label} must be one line.`, "Write it on one line.");
  }
  const [found] = scanText(line, { keepContacts: true }).rules;
  if (found !== undefined) {
    throw notCreated(
      `${label} holds what looks like a secret or private data (${found}), which everybody in the group would read.`,
      "Take it out and make the project again.",
    );
  }
  if (!contactsMeant && hasContact(line)) {
    throw notCreated(
      `${label} holds a phone number or an e-mail address, which everybody in the group would read.`,
      "Take it out, or tick the box that says everybody in the group sees this name and line.",
    );
  }
  return line;
}

/** A refusal of the form that makes a project, in the person's words: nothing was made. */
export const notCreated = (what: string, next: string) =>
  new ToolFailure("invalid_input", { what, meaning: "Nothing was created.", next });
