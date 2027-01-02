/**
 * What is said of a session's closing note, and of the plugin that leaves it, in one set of words.
 * The Connect page, the Activity page, the Your data page (through `RETENTION`) and the documents
 * in `docs/` say these words and no others, and a test holds each to them. What is said holds for
 * the code: the length is the contract's limit, and the waits are held to the model step's own
 * constants.
 */
import document from "./contract.schema.json" with { type: "json" };

/** What a person is told where they are: what a closing note is, and that it stays until they remove it. */
export const NOTE_SHORT =
  "A session's closing note is its agent's last message, kept until you remove it. The next session in the project is shown it. You can read it, and so can whoever runs this server and the company behind the agent you use next.";

/** The rest, said once, on Your data: how much is kept, who can read it, and how it is removed. */
export const NOTE_WORDS = `A session's closing note is the last message its agent wrote, the first ${document.limits.closing_note_chars.toLocaleString("en-US")} characters of it, kept until you remove it: no timer deletes it. You can read it, and so can whoever runs the server. The next session in the project is shown it in its brief, which goes to the vendor of that session's agent, who may not be the one that wrote it. You remove one note, or all of them, on the Activity page.`;

/** How long a turn waits for the language model, where the server has one. */
export const WAIT_WORDS =
  "Where the server has a language model, it reads a session's note once the session is over, which sends the note to the model's provider. If the provider fails, or is unreachable or was given a wrong address, the reading is tried again every 30 minutes and given up after twelve hours, when the text is deleted unread. If the model's answer cannot be read, it is asked for again twice, and then the reading is given up at once and the text deleted unread. If the day's token budget is spent, it waits for room with no limit of time, and the note stays until it is read or you remove it. A turn that was never answered is dropped after twelve hours.";

/** What is sent of every turn: said once, and said of a plugin by name where a row is about one alone. */
const SENT_WHAT =
  "what you type and the agent's final answers; the server deletes them once read. A password you type goes too.";
const CLOSING_NOTE_STAYS =
  "The agent's last message can still be sent, and the latest is kept as the session's closing note until you remove it.";
const KEEP_TO_YOURSELF = "To keep what you type to yourself,";

/** What a harness's own plugin sends and how its person keeps it back, for the row of that harness, naming no other. */
const turnsOf = (name: string, off: string) =>
  `Where a language model reads your sessions, the ${name} plugin also sends ${SENT_WHAT} ${KEEP_TO_YOURSELF} ${off} ${CLOSING_NOTE_STAYS}`;
const CLAUDE_OFF = "turn off the Claude Code plugin's capture option.";
/** For a plugin that has no option: the environment variable it reads. */
export const turnsOfPlugin = (name: string) =>
  turnsOf(name, `start ${name} with UKT_TURNS=false in its environment.`);

/** The same for a place that speaks of no harness in particular (set-up, the Activity page, the documents): each plugin that sends says so in its own row. */
export const TURN_SENT = `Where a language model reads your sessions, your agent's plugin also sends ${SENT_WHAT}`;
export const TURN_OFF = `${KEEP_TO_YOURSELF} turn off the plugin's capture option in Claude Code, or start any other agent with UKT_TURNS=false in its environment. ${CLOSING_NOTE_STAYS}`;

/** What Antigravity's plugin does for a server its person signed in to with `/mcp`, whose sign-in a hook cannot use. */
export const ANTIGRAVITY_SIGNED_IN =
  "Antigravity's plugin cannot use that sign-in, so what you type and the agent's answers are not sent to a server you signed in to: searching and publishing work as before.";

/** Where an edition that lets each person turn the model's reading off says so beside what the plugin sends. */
export const READING_SWITCH_WORDS =
  "The Activity page has a switch that turns the reading off for you alone.";

/**
 * What the Claude Code plugin does and what it sends, said before a person is asked whether to
 * install it: by set-up at the terminal, by the agent that ran the `setup` command, and on the
 * Connect page.
 */
const PLUGIN_LEAD = `With the plugin, a session starts with its project's brief in front of the agent: what is open, how the last session there ended and what the memory holds. At the end of each turn it sends your uketsugi server the agent's last message, so that a session you quit still tells the next one where it stopped; a language model, where the server has one, reads the latest once the session is over. It also sends the origin remote of the folder you work in, without any password in it, or, where the remote is not a plain owner/name one, this machine's name and the folder as well. `;
export const PLUGIN_WORDS = `${PLUGIN_LEAD}${turnsOf("Claude Code", CLAUDE_OFF)}`;
