/**
 * What the dashboard says to a person about how to get in and where the token is. The server says
 * it once, in the capability descriptor, and the pages show it: an edition with another way in
 * gives its own, and no page holds a copy. The open edition's words are here, so that the server
 * and the pages' tests have the same ones.
 */
import { TOKEN_ENV, tokenCommand } from "./api.ts";
import type { CapabilityDescriptor } from "./generated.ts";

/** What the dashboard says of getting in and of the token: the words of one of two kinds of edition. */
export type DashboardWords = CapabilityDescriptor["dashboard"];
/** The words of an edition whose harnesses sign in themselves: it gives no token, so it says none of the token's. */
export type SignInWords = Extract<DashboardWords, { no_token: string }>;
export type TokenWords = Exclude<DashboardWords, SignInWords>;

/**
 * Whether the harnesses of the edition that said these words sign in themselves, with no token and
 * no key to paste. The one place it is asked, by the server, the dashboard and the command line;
 * `no_token` is the word an older command line reads it by, and stays.
 */
export function harnessesSignIn(words: DashboardWords): words is SignInWords {
  return "no_token" in words;
}

/** The open edition's: a person runs `ukt ui` on the server's host, or pastes the dashboard key they were given. */
export const OPEN_DASHBOARD_WORDS: TokenWords = {
  add_person: "To add someone, run `ukt invite <name>` on the computer the server runs on.",
  sign_in: [
    "On the computer the server runs on, run `ukt ui` in a terminal: it opens the dashboard signed in, or prints a link that does.",
    "From any other computer, paste the dashboard key you were given.",
  ],
  key_form: true,
  token_command: tokenCommand(),
  token_row: `read from the environment variable \`${TOKEN_ENV}\`; this page never shows the token itself. On the server's host, \`ukt token\` prints yours.`,
  shell_intro: `Run these in one terminal on the server's host. The first line puts your token in \`${TOKEN_ENV}\`, where the rest read it:`,
  shell_elsewhere: `On another machine, set \`${TOKEN_ENV}\` to the token you were given in place of the first line.`,
  token_change:
    "To give {harness} another token, after `ukt token --rotate` for one, first remove the server with `{remove}`, then run the lines above again.",
};
