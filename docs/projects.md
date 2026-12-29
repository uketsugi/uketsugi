# Which project a session is in

Memory is kept by project, and a project is its repository's origin remote, such as
`github.com/acme/harbour`. Every clone of that repository, in any agent, is the same project.

## A folder with no origin remote

Such a folder is a project of its own, named by the machine and the path, such as
`file://laptop/home/ann/notes`. There is nothing to set up, but these are different projects:

- the same folder on another machine, or moved to another path;
- a subfolder, when a session is started there.

The Projects page may also show a folder a second time under the machine name `sandbox`, which is all
that Antigravity can see of the machine's name. Join that one to the other, as below.

To have one project for several folders, make a name for it on the dashboard's Projects page. The page
gives you a line to put in the folder's instruction file. A folder's project, or one you named, is
always yours alone and cannot be shared.

## A repository that was renamed or moved

A new origin remote is a new project, which starts empty. The same happens when a folder is first
pushed somewhere. What was remembered is still there under the old name.

On the Projects page, choose Join on the old project and type the new name. Everything of yours moves
to the new one, and an agent that still uses the old name, in an old clone say, reaches the new one
too. A join cannot be undone.
