# Using it on a Mac

- [What it needs](#what-it-needs)
- [What has been tried](#what-has-been-tried)
- [The service](#the-service)
- [From a shell that is not in your login session](#from-a-shell-that-is-not-in-your-login-session)

## What it needs

A Mac with Apple silicon, and macOS 14 or newer. The [quick start](../README.md#quickstart) is the
same: the install line, then `ukt setup`. Nothing needs `sudo`, and the release brings its own
Node.js. The install line also runs from a Terminal under Rosetta.

The install script refuses an Intel Mac, and a Mac older than macOS 14, before it changes anything,
and says why.

If `ukt` is not found afterwards, the script prints the line that puts it on your `PATH`. It goes in
`~/.zshrc` for zsh, and for bash in the first of `~/.bash_profile`, `~/.bash_login` and `~/.profile`
that you have.

## What has been tried

Install, set-up, the service, the install line run over the same release, rollback, uninstall and
search by meaning have been run on GitHub's test machines, on Apple silicon with macOS 15, 26 and 27,
with the install line in zsh and in bash. From a Terminal under Rosetta only the install line has been
run. The hook of the Claude Code plugin has been run with Apple's own tools.

Not tried:

- an agent signed in on a Mac, and so a session there that finds what another stored;
- the service starting again after the Mac itself restarts;
- an upgrade from a different release (only the same release over itself);
- set-up and the service from a Terminal under Rosetta;
- macOS 14.

## The service

`ukt setup` makes a launchd agent, `io.github.uketsugi`, in `~/Library/LaunchAgents`, and loads it
into your login session. The server starts when you log in, and is started again if it stops with an
error. If you stop it yourself it stays stopped. Because it belongs to your login session, it is not
running while you are logged out.

What the server prints goes to `server.log` in the data folder, `~/.local/share/uketsugi` unless you
chose another. `ukt doctor` prints the lines that stop, start and read the log of the agent, as
`launchctl` commands. `ukt upgrade`, `ukt rollback` and `ukt uninstall` do what they say on Linux,
and ask `launchctl` where Linux asks `systemctl`.

A stop can take up to a minute: launchd gives the server that long to close before it ends it.

## From a shell that is not in your login session

launchd can be spoken to only from your desktop session, which Terminal and iTerm are in. A shell
outside it, such as a CI runner's step ("Background") and, as launchd's own manual describes, an `ssh`
login, is not. From such a shell `ukt doctor` says that it "is not in your desktop login session" and
reads the agent's file without being able to ask launchd about it. Run the command again from
Terminal, or give the server a terminal of its own with `ukt serve`. (An `ssh` login itself was not
tried.)
