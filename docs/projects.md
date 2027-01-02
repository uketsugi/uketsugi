# Which project a session is in

Memory is kept by project. A code repository with an origin remote is a project of its own, named by
that remote, such as `github.com/acme/harbour`: every clone of it, in any agent, is the same project,
and a search there reads only that project. Any other work is kept under the folder it was done in,
and a search from a folder reads all of your folders.

## The pool: your folders and `me`

A folder with no origin remote is a project named by the machine and the path, such as
`file://laptop/home/ann/notes`. There is nothing to set up. A search from any such folder reads all of
your folders at once, in one ranking, and `me`, which is your own memory: what you say about yourself
and not about the work is kept there from any folder, and so is what you tell an agent that has no
folder, such as one in a chat. A fact that was told in another folder says which, in its text and in
the result's `project`:

```
[from file://laptop/home/ann/clients/orchard] Payment terms are 45 days, not 30
```

A fact is kept where it was told, so the brief and the Projects page stay as they were. Tasks are
read the same way: a folder lists its own open tasks first, then those left in your other folders
and under `me`, each saying where, and they can be taken up and closed from the folder. Its brief
shows up to three of the other folders' tasks. To
change or take back a fact seen from another folder, an agent names the project on its label in
`update_fact`; asked with the folder it is in, it is told which project to name.

Everything in the pool is yours alone: a folder is never shared, and on a server with several
people nobody's search shows anything of another's folders or of their `me`, whatever the folders are
called.

`file:///home/ann/notes`, with no machine, is the same folder as under your machine's name. The
Projects page may show a folder a second time under the machine name `sandbox`, which is all that
Antigravity can see of the machine's name; they are read as one, and Join (below) moves what was
stored under one into the other.

A folder on another machine, or at another path, is another folder, and so is a subfolder where a
session is started; they are all in the pool.

## To keep some work apart: a wall

Two clients' work in one pool shows facts of the one in the work of the other, each labelled with its
folder. To keep work apart, put up a wall; a project is walled when it is

- a repository with an origin remote, or
- a name you made on the dashboard's Projects page (`me/<name>`), whose line you put in the folder's
  instruction file, or
- a name you made there for a group you are in (`<group>/<name>`), which is a household's, a research
  group's or a team's. See below.

A walled project reads only itself, and no search from a folder or from `me` reads it. What is stored
in a folder before you name it stays in the pool; to move it behind the wall, choose Join on the folder
and type the name.

## A project for a group

A person who is in a group (a household, a research group, a team) can make a project for it on the
Projects page: choose the group, a short name for the project and, if you like, one line on what the
work is. Only a person makes one; an agent cannot. Only the group's people can name it or know it
exists: to everyone else it is as if it had never been made, and an agent that names it is told only
what it would be told of a name nobody made. Take a person out of the group and its projects close to
them: an agent that names one is told that they are no longer in the group and who can put them back,
and no list of their projects offers it to name. What they wrote there stays theirs, under their name.
Their Projects page still lists the project, saying that they are out of the group, with the number of
facts they wrote there; they can read those and their tasks there, shared or not, export them and
delete them from that page (its delete counts the tasks too). A task they published that somebody else has since written a note on, claimed or closed
belongs to the group's work: it is theirs to read and export, and it stays when they delete. They read nothing that
others wrote, not a reviewer's name or words, not a note on a task, not who holds one. They have all of it
again if they are put back. A person who was never in the group is told what anyone is who names a
project nobody made.

Everybody in the group reads the project's name and its line, so they go through what any shared
text goes through: each is one line, a key or a password in one is refused, and so is a phone number
or an e-mail address unless the form says that everybody in the group sees the line, which then makes
it meant. The form shows the name agents will use before the project is made.

The project's name is the group's name in lower case, with hyphens for what is not a letter or a
digit, followed by what you chose: `design-team/moodboard` for the group "Design team". That first
part is fixed when the group's first project is made and never changes after, so a group that is
renamed keeps its projects' names, and two groups whose names come to the same form get different
ones (`design-team`, `design-team-2`). The part you chose never changes either, and `me` is never a
group's. If the group's name has no letter or digit of the Latin alphabet in it (a name in
another script), the form asks you for the short name to use, once, and that is kept the same way.

It is a wall, like any named project: a search there reads only the project, and no search from a
folder or from `me`, of anyone in the group, reads it. Sharing is a repository's, one person at a
time: each person chooses whether what they write there is shown to the group, and what is held back in a
repository is held back here. A group's project can be shared with its own group only. A folder, or
a project of yours named `me/<name>`, can be joined into it with Join: everything in the folder goes
along, restated facts from other folders included, and it cannot be undone. `me` itself cannot be
joined into a group's project. Deleting a group's project from your page deletes what you wrote in
it and leaves it, and what others wrote, to the group.

## A git repository with no origin

The server sees only the name an agent sends, `file://` and the folder, so a repository with no origin
is a folder like any other, and a search there can show labelled facts from your other folders. Give
each repository an origin remote, or each a name, to keep them apart.

## A folder that gets an origin later

Its sessions then use the new name, which starts empty and reads only itself. What was remembered
stays under the folder, and in the pool. While the repository's memory is empty, a search there names
the folders with the same name that hold matching facts. Choose Join on the folder and type the
repository's name to move them in; they leave the pool. If you Join a repository's name into a folder instead, sessions in that repository are
the folder's and search the pool.

## A fact told again

A fact read from another folder and written down again here is a second fact. It stays when the
folder it was read from is deleted, and it moves with this folder if the folder is joined to a
repository.

## A repository that was renamed or moved

A new origin remote is a new project, which starts empty. The same happens when a folder is first
pushed somewhere. What was remembered is still there under the old name. Where the folder has the
repository's name (`git init` in `foo`, then an origin `x/foo`), a search in the new project that
finds nothing says where the facts stand and what to do. Where the names differ, nothing is said:
use Join.

On the Projects page, choose Join on the old project and type the new name. Everything of yours moves
to the new one, and an agent that still uses the old name, in an old clone say, reaches the new one
too. A join cannot be undone.
