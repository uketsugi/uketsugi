# Running the server

- [Changing how it runs](#changing-how-it-runs)
- [Installing without a network](#installing-without-a-network)
- [Upgrading, and going back](#upgrading-and-going-back)
- [Keeping the memory in PostgreSQL](#keeping-the-memory-in-postgresql)
- [Removing it](#removing-it)

## Changing how it runs

Run `ukt setup` again with what you want changed, such as `--port 7500`. It keeps what you tell it,
starts the service again and leaves the rest alone. `ukt setup --plan` shows what it would do and
changes nothing, and `ukt setup --help` lists the options.

After a new `--port`, an agent you added before still points at the old address. Take it out
(`claude mcp remove uketsugi -s user`, `agy mcp remove uketsugi`) and add it again with the line that
`ukt doctor` prints for it once the server runs.

Where there is no service manager, such as systemd in most containers, set-up installs no service.
Give the server a terminal of its own with `ukt serve`. [On a Mac](macos.md#the-service) the service
is a launchd agent.

## Installing without a network

Copy two files of the release into one folder, `install.sh` and the `.tar.gz` of your machine
(`-linux-x64` for Linux, `-darwin-arm64` for a Mac), and run `sh install.sh` there. For the search model, copy the folder `~/.local/share/uketsugi/model` from a
machine that has it to the same place, before you run `ukt setup`. To do without it, use
`ukt setup --no-model`: search then matches words and not meaning.

## Upgrading, and going back

`ukt upgrade` fetches the newest release, puts it in place and starts your service on it. If the new
server does not answer, the release you had is put back. If you run `ukt serve` yourself, stop it and
start it again. To install a release file you already have, add `--tarball <file or URL>`; the script is
still fetched. A file of another release than that script's must have a `.sha256` file beside it, or be given `--sha256 <hex>`.

Your facts and tasks are kept. Two things outside the server are not upgraded with it:

- **The block in an instruction file.** Delete it, from `<!-- uketsugi:start -->` to
  `<!-- uketsugi:end -->`, and add it again as you did the first time.
- **The Antigravity plugin.** Run its `agy plugin install` line again.

The Claude Code plugin needs nothing: Claude Code reads it from the release's folder, so a session
started after the upgrade has the new one (`claude plugin list` shows its version).

`ukt rollback` goes back to the release before. If the upgrade changed how the memory is stored, the
memory goes back too, to a copy made just before: **what was stored since the upgrade is lost from
it**. The command says so before it does anything, and keeps that newer memory in a file.

**If your memory is in PostgreSQL, none of this applies to it.** An upgrade makes no copy of the
database, and `ukt rollback` refuses a host whose store is one, since the release before may not
open a database a newer release has changed. So before it changes anything, the install script
(which `ukt upgrade` runs, whichever release you are on) says so and asks whether you have taken a
copy with `pg_dump`; it goes on only if you answer yes. Where nobody can be asked, such as a script
run by cron, it stops with nothing changed. Take the copy, then go on with `UKT_COPY_TAKEN=1 ukt upgrade`. `ukt doctor` says the same after the upgrade.

To go back afterwards, do these in this order. The install script starts your service on the release
it installs and, if that server does not answer, puts the other release back; and a release will not
open a database a newer one has changed. So the database has to hold the copy before the old release
is started on it.

1. Stop the service. `ukt doctor` prints the line for your machine.
2. Put the copy into an empty database with `pg_restore`. The data directory remembers one database
   address, so the empty database has the name of the one it replaces: drop it and create it again
   (`dropdb <name>` and `createdb <name>`, as a role that may), then `pg_restore --dbname=<name> <copy>`.
   The copy creates the extensions `vector` and `pg_trgm`, so that role must be allowed to.
3. Install the release you want. The install line installs the newest release, so name the release
   by the address of its own files. For 0.4.0, which has no Mac archive:

   ```sh
   curl -fsSL https://github.com/uketsugi/uketsugi/releases/download/v0.4.0/install.sh | sh -s -- \
     --tarball https://github.com/uketsugi/uketsugi/releases/download/v0.4.0/uketsugi-0.4.0-linux-x64.tar.gz
   ```

   For a later release, put its number in both addresses and name the archive for your machine
   (`linux-x64` or `darwin-arm64`). Its script asks whether you have taken a copy: answer yes. 0.4.0's
   script knows nothing of PostgreSQL and asks nothing.

4. The script does not start a service that is stopped. Start it, with the other line `ukt doctor` printed.
   0.4.0's `ukt doctor` then offers `ukt rollback` to go further back. For PostgreSQL that is no way
   back, as 0.4.0's own refusal says: leave it.

## Keeping the memory in PostgreSQL

The memory can live in a database of yours. It needs the extensions `vector` (pgvector 0.7 or newer)
and `pg_trgm`, and a role that may create them.

```sh
ukt setup --database-url postgres://user:password@host:5432/database
```

The address, with its password, is kept in the data directory in a file that only you can read. Back
the database up with `pg_dump`: `ukt backup` does not apply to it.

## Removing it

Take the server out of each agent: its entry holds the address and, where one is sent, the token
(`claude mcp remove uketsugi -s user`, `agy mcp remove uketsugi`; `ukt uninstall` prints the lines for
the agents it knows). `ukt uninstall` also stops and removes the service and leaves your data. Then this
deletes the program, the release before it, the `ukt` command and **everything the server remembers**,
with its backups:

```sh
rm -rf ~/.local/share/uketsugi ~/.local/lib/uketsugi ~/.local/lib/uketsugi.previous ~/.local/bin/ukt
```

A copy you made elsewhere, such as the file `ukt backup` wrote to another folder, is yours to delete.
**If your memory is in PostgreSQL**, that folder holds only its address: the memory stays in the
database until you drop it (`dropdb <name>`, or the equivalent where it is hosted), and so does what
`pg_dump` copied.

What you added to an agent stays until you remove it: the block in its instruction file, between
`<!-- uketsugi:start -->` and `<!-- uketsugi:end -->`, and a plugin
(`claude plugin marketplace remove uketsugi`, `agy plugin uninstall uketsugi`).
