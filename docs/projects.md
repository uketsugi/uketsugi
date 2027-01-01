# Which project a session is in

Memory is kept by project. A code repository with an origin remote is a project of its own, named by
that remote, such as `github.com/acme/harbour`: every clone of it, in any agent, is the same project,
and a search there reads only that project. Any other work is kept under the folder it was done in,
and a search from a folder reads all of your folders.

## The pool: your folders and `me`

A folder with no origin remote is a project named by the machine and the path, such as
`file://laptop/home/ann/notes`. There is nothing to set up. A search from any such folder reads all of
your folders at once, in one ranking, and `me`, which is your own memory for agents that have no
folder, such as one in a chat. A fact that was told in another folder says which, in its text and in
the result's `project`:

```
[from file://laptop/home/ann/clients/orchard] Payment terms are 45 days, not 30
```

A fact is kept where it was told, so tasks, the brief and the Projects page stay as they were. To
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
  instruction file.

A walled project reads only itself, and no search from a folder or from `me` reads it. What is stored
in a folder before you name it stays in the pool; to move it behind the wall, choose Join on the folder
and type the name.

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
pushed somewhere. What was remembered is still there under the old name.

On the Projects page, choose Join on the old project and type the new name. Everything of yours moves
to the new one, and an agent that still uses the old name, in an old clone say, reaches the new one
too. A join cannot be undone.
