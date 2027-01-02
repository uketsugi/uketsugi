# Your data

| Folder                    | What it holds                                                           |
| ------------------------- | ----------------------------------------------------------------------- |
| `~/.local/share/uketsugi` | the memory, your token, the settings, the search model and `backups/`   |
| `~/.local/lib/uketsugi`   | the program; the release before it is beside it, in `uketsugi.previous` |
| `~/.config/systemd/user`  | `uketsugi.service`, the service that set-up installed                   |
| `~/Library/LaunchAgents`  | on a Mac, `io.github.uketsugi.plist`, the service that set-up installed |

`ukt setup --data-dir <folder>` keeps the first one somewhere else.

**What leaves your machine.** The server sends nothing anywhere, unless you give it
[a language model](language-model.md). Your agents read from the memory, and what an agent reads goes
to its own vendor, as what you tell it does.

**Contacts.** Phone numbers and e-mail addresses are kept in a fact's claim, its detail and the words it
quotes, so that "Call the plumber on ..." is stored as written. In a project nobody else sees, nothing
more happens. In a project you [share](sharing.md) with a group, a fact that holds one is yours alone
until you show it from its page on the dashboard, and stays so if the project is shared after the fact
was written. A phone number is known when it is written with its country code (`+45 20 12 34 56`) or in the way the
larger countries write theirs. One of eight digits, as in Denmark, Norway, Singapore and Hong Kong, is known only
beside a word that says telephone ("tlf 20 12 34 56", "tlf 20123456", "call me on 2012 3456"), not in an ordinary
sentence ("reached on 20 12 34 56"). An e-mail address is always known. A phone number or an address in the web address, path or repository a fact cites holds it back the same way, whether it is written plainly or percent-encoded. What you show, the group reads as written; you can take it back. An address on a
documentation domain such as `example.com` is not a contact.

Contacts are still taken out of everything else: tasks, the closing notes of sessions, a fact's question,
and every text a [language model](language-model.md) is given, whatever that text is made of. They
are replaced as secrets are.

**Secrets.** Before anything is stored, it is searched for passwords and keys of a known shape, such as
a GitHub token or `password=...`, for card numbers and for social security numbers, and those are
replaced everywhere, in every text and every project. A secret with no such shape is stored as it
is. If one gets in, redact the fact on the dashboard and change the secret: a copy can stay in the
database's files, in its own log and in backups. The log is overwritten by newer writes, not by the
clock, so in a memory that is written to little a copy can stay in it for a long time; a PostgreSQL
server of your own keeps its log as that server is set to, and longer where it is archived or copied.

**What a finding rests on.** When an agent works something out from files, it stores their names with the
fact, and the commit in a repository, or how many there were and the time in a folder. Nothing of what is in
the files is stored, and no fingerprint of it. A dated name or a single note is kept as all files of
its kind in the folder (`2026-*.md` as `*.md`), so that the next one added shows; in a folder that is no
repository the agent is asked to name them so itself. Your next session gets a
command that asks your own file system or git whether any of them has changed; if none has, your agent
answers from the fact and does not do the work again. That a session ran such a command is kept with the
session, not what it printed. A session's closing note and a task are kept as they
were written, and may repeat an older answer. The names are shown to you alone, also in a project you share: a colleague's agent is
given the fact without them and without the command. A fact that rests on a web page or on what somebody
said has no such command, and neither do files on another machine or in a copy of the folder; there your
agent looks for itself, as it also does on a system whose `find` has no `-newerct`, such as Alpine.

**Backing up.** `ukt backup` writes everything to one file while the server runs, and
`ukt restore <file>` puts it back. The file holds all of the memory, so keep it as you would the
memory itself. A backup still holds what you have deleted since.

**Taking it with you.** `ukt export --markdown <folder>` writes the facts as Markdown, one file for
each project. The dashboard's Your data page has a download of everything you wrote, as JSON or
Markdown.

**How long it is kept.** Facts and tasks stay until you delete them, or their project on the Projects
page. The Your data page says how long each other kind of record is kept.

**Closing notes.** A session's closing note is the last message its agent wrote, the first 4,000 characters of it, kept until you remove it: no timer deletes it. You can read it, and so can whoever runs the server. The next session in the project is shown it in its brief, which goes to the vendor of that session's agent, who may not be the one that wrote it. You remove one note, or all of them, on the Activity page.

Where the server has a language model, it reads a session's note once the session is over, which sends the note to the model's provider. If the provider fails, or is unreachable or was given a wrong address, the reading is tried again every 30 minutes and given up after twelve hours, when the text is deleted unread. If the model's answer cannot be read, it is asked for again twice, and then the reading is given up at once and the text deleted unread. If the day's token budget is spent, it waits for room with no limit of time, and the note stays until it is read or you remove it. A turn that was never answered is dropped after twelve hours.

Nothing is turned on for this: where a server has a model it is sent the turns, and what is given up by the limits above is deleted unread. Where a language model reads your sessions, your agent's plugin also sends what you type and the agent's final answers; the server deletes them once read. A password you type goes too. To keep what you type to yourself, turn off the plugin's capture option in Claude Code, or start any other agent with UKT_TURNS=false in its environment. The agent's last message can still be sent, and the latest is kept as the session's closing note until you remove it. [What is sent.](language-model.md#reading-whole-conversations)

**Having everything of yours deleted.** This server has no "delete my account"; only the hosted
edition has one.

- _Alone on your server:_ follow [Removing it](server.md#removing-it), which lists everything there is
  to delete, the memory, its backups and each agent's entry included. To keep the server and delete only
  some of it, use Delete on the Projects page.
- _One of several:_ on the Projects page, press Delete beside each project. That deletes your facts,
  tasks and sessions in it, shared or private; what other people wrote stays. Do this first. Then ask
  whoever runs the server to run `ukt remove <your name>`, which ends your credentials. What you shared
  and had not deleted stays under your name, and what was private to you stays where nobody reaches it.
  Backups the person who runs the server made still hold what you deleted. The name and the line you
  typed for a group's project stay with the group, since everybody in it read them as the group's.

**Merged notes.** Notes of yours that say the same thing in the same words become one: one of them
stays and takes the others' sources. Two that differ in a symbol, such as `<` and `>`, stay two. The
dashboard's Activity page lists every merge under "Recent rulings", each with a Revert button that
brings the other note back, and a note that has been brought back is not merged again.
