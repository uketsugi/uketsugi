/**
 * What is said of a session's closing note, in one set of words. The Connect page, the Activity
 * page, the Your data page (through `RETENTION`) and the documents in `docs/` say these words and
 * no others, and a test holds each to them. What is said holds for the code: the length is the
 * contract's limit, and the waits are held to the model step's own constants.
 */
import document from "./contract.schema.json" with { type: "json" };

/** What a person is told where they are: what a closing note is, and that it stays until they remove it. */
export const NOTE_SHORT =
  "A session's closing note is its agent's last message, kept until you remove it. The next session in the project is shown it. You can read it, and so can whoever runs this server and the company behind the agent you use next.";

/** The rest, said once, on Your data: how much is kept, who can read it, and how it is removed. */
export const NOTE_WORDS = `A session's closing note is the last message its agent wrote, the first ${document.limits.closing_note_chars.toLocaleString("en-US")} characters of it, kept until you remove it: no timer deletes it. You can read it, and so can whoever runs the server. The next session in the project is shown it in its brief, which goes to the vendor of that session's agent, who may not be the one that wrote it. You remove one note, or all of them, on the Activity page.`;

/** How long a turn waits for the language model, where the server has one. */
export const WAIT_WORDS =
  "Where the server has a language model, it reads a session's note once the session is over, which sends the note to the model's provider. If the provider fails, the reading is tried again every 30 minutes and given up after twelve hours. If the day's token budget is spent, it waits for room with no limit of time, and the note stays until it is read or you remove it. A turn that was never answered is dropped after twelve hours.";

/** What is sent of every turn, and where: said once, as set-up, the Activity page and the documents say it. */
export const TURN_SENT =
  "Where the Claude Code, Codex or Grok plugin sends them, the model is also sent what you type and the agent's final answer of every turn; the text is deleted once read, and a password you type into a prompt goes too.";

/** How a person sends none of it: the plugin's one switch for each harness. */
export const TURN_OFF =
  "To send none of it, set the Claude Code plugin's capture option to false, or start Codex or Grok with UKT_TURNS=false in its environment; a server with no model is sent none of it.";
