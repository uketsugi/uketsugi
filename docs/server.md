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

Where there is no systemd, as in most containers, set-up installs no service. Give the server a
terminal of its own with `ukt serve`.

## Installing without a network

Copy two files of the release into one folder, `install.sh` and the `.tar.gz`, and run
`sh install.sh` there. For the search model, copy the folder `~/.local/share/uketsugi/model` from a
machine that has it to the same place, before you run `ukt setup`. To do without it, use
`ukt setup --no-model`: search then matches words and not meaning.

## Upgrading, and going back

`ukt upgrade` fetches the newest release, puts it in place and starts your service on it. If the new
server does not answer, the release you had is put back. If you run `ukt serve` yourself, stop it and
start it again.

Your facts and tasks are kept. Two things outside the server are not upgraded with it:

- **The block in an instruction file.** Delete it, from `<!-- uketsugi:start -->` to
  `<!-- uketsugi:end -->`, and add it again as you did the first time.
- **The Antigravity plugin.** Run its `agy plugin install` line again.

`ukt rollback` goes back to the release before. If the upgrade changed how the memory is stored, the
memory goes back too, to a copy made just before: **what was stored since the upgrade is lost from
it**. The command says so before it does anything, and keeps that newer memory in a file.

**If your memory is in PostgreSQL, none of this applies to it.** An upgrade makes no copy of the
database, and `ukt rollback` refuses a host whose store is one, since the release before may not
open a database a newer release has changed. So before it changes anything, the install script
(which `ukt upgrade` runs, whichever release you are on) says so and asks whether you have taken a
copy with `pg_dump`; it goes on only if you answer yes. Where nobody can be asked, such as a script
run by cron, it stops with nothing changed. Take the copy, then go on with `UKT_COPY_TAKEN=1 ukt upgrade`.
To go back afterwards, install the release you want again and put the copy into an empty database with
`pg_restore`. `ukt doctor` says the same after the upgrade.

## Keeping the memory in PostgreSQL

The memory can live in a database of yours. It needs the extensions `vector` (pgvector 0.7 or newer)
and `pg_trgm`, and a role that may create them.

```sh
ukt setup --database-url postgres://user:password@host:5432/database
```

The address, with its password, is kept in the data directory in a file that only you can read. Back
the database up with `pg_dump`: `ukt backup` does not apply to it.

## Removing it

Take the server out of each agent. `ukt uninstall` prints the lines for that, stops and removes the
service, and leaves your data. Then this deletes the program **and everything it remembers**:

```sh
rm -rf ~/.local/share/uketsugi ~/.local/lib/uketsugi ~/.local/lib/uketsugi.previous ~/.local/bin/ukt
```

What you added to an agent stays until you remove it: the block in its instruction file, between
`<!-- uketsugi:start -->` and `<!-- uketsugi:end -->`, and a plugin
(`claude plugin marketplace remove uketsugi`, `agy plugin uninstall uketsugi`).
