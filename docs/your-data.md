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
to its own vendor, as your code does.

**Secrets.** Before anything is stored, it is searched for passwords and keys of a known shape, such as
a GitHub token or `password=...`, and those are replaced. A secret with no such shape is stored as it
is. If one gets in, redact the fact on the dashboard and change the secret: a copy can stay in the
database's files and in backups.

**Backing up.** `ukt backup` writes everything to one file while the server runs, and
`ukt restore <file>` puts it back. The file holds all of the memory, so keep it as you would the
memory itself. A backup still holds what you have deleted since.

**Taking it with you.** `ukt export --markdown <folder>` writes the facts as Markdown, one file for
each project. The dashboard's Your data page has a download of everything you wrote, as JSON or
Markdown.

**How long it is kept.** Facts and tasks stay until you delete them, or their project on the Projects
page. The Your data page says how long each other kind of record is kept.

**Merged notes.** Notes of yours that say the same thing in the same words become one: one of them
stays and takes the others' sources. Two that differ in a symbol, such as `<` and `>`, stay two. The
dashboard's Activity page lists every merge under "Recent rulings", each with a Revert button that
brings the other note back, and a note that has been brought back is not merged again.
