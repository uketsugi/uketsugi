/**
 * What a fact rests on, and the one command that shows its author's later sessions whether any of
 * it changed. The server sees no file: the agent that worked the fact out names the files and
 * how many they are, and the agent that finds the fact runs the command where the files are.
 * Nothing of a file's content is kept, nor a digest of it, which for a short file could be tested
 * against guesses of its text.
 *
 * The command is made of names that came from outside. What has no honest use in a name is
 * refused when it is written, and the command is built so that any name that passes is one word
 * that stands for a file: quoted, never first after a dash, its patterns read by `find` and by git
 * and not by the shell. It reads what the file system and git say of files, and writes nothing.
 */
import { NO_LINE_HERE, type PublishFactInput } from "@uketsugi/contracts";
import type { Citation, Fact, ProjectRef, RestsOn } from "../domain.ts";
import { invalidInput, type ToolFailure } from "../failure.ts";
import { scanText } from "../scan/scanner.ts";
import { byList, countOfList, type Listed } from "./listed-line.ts";

type Given = NonNullable<PublishFactInput["rests_on"]>;
type InRepository = Extract<RestsOn, { commit: string }>;
type InFolder = Extract<RestsOn, { since: string }>;
type Counted = InFolder & { readonly count: number };

/** A folder by its project's name, `file://<machine>/<path>`. */
const IN_FOLDER = /^file:\/\/([^/]+)(\/.*)$/;
/** Control, line-breaking, invisible and direction-changing characters, and the ones a shell or a pattern gives a meaning inside quotes. */
const NO_NAME = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\\`$"<>|]/u;
/** The fewest folders from the root that a set stands under: a shallower one walks a whole disk. */
const DEPTH = 2;
/** How far the server's clock and the one that dated the files may differ. */
const CLOCKS_MS = 5 * 60_000;

/** A name as it can be written into a sentence. */
const shown = (name: string): string => name.replace(new RegExp(NO_NAME, "gu"), "?");

function refused(file: string, next: string): ToolFailure {
  return invalidInput(
    `rests_on.files holds \`${shown(file)}\`, which a later session could not check.`,
    `${next} A claim that rests on anything else goes without rests_on.`,
  );
}

const parts = (path: string): string[] => path.split("/").filter((part) => part !== "");

/** Where a folder's project is on its machine; empty for a project that is no folder. */
const placeOf = (project: ProjectRef): string => IN_FOLDER.exec(project.key)?.[2] ?? "";

/** A name as it is written from the project's folder, however the call wrote it. */
function fromFolder(name: string, project: ProjectRef): string {
  const starts = project.kind === "path" ? [`${project.key}/`, `${placeOf(project)}/`] : [];
  const own = starts.find((start) => name.startsWith(start))?.length ?? 0;
  const bare = name.slice(own).replace(/^(?:\.\/+)+/, "");
  return bare === "" && name !== "" ? "." : bare;
}

/** Whether a set stands so near the root of a disk that looking at it would walk the disk. A repository's own folder is the bound of its names. */
function tooWide(steps: readonly string[], project: ProjectRef): boolean {
  const literal = steps.findIndex((step) => /[*?]/.test(step));
  const named = literal === -1 ? steps.length : literal;
  return project.kind !== "repository" && parts(placeOf(project)).length + named < DEPTH;
}

/** One name a call gives, as it is kept: from the project's folder, or the whole `file://` name in `me`, which has no folder. */
function kept(given: string, project: ProjectRef): string {
  const name = fromFolder(given.trim(), project);
  const whole = IN_FOLDER.exec(name)?.[2];
  const steps = parts(whole ?? name);
  if (name === "" || NO_NAME.test(name) || name.includes("**") || steps.includes("..")) {
    throw refused(given, "Name files by plain paths; `*` stands for names in one folder.");
  }
  const inMe = project.kind === "named";
  if (inMe && whole === undefined) {
    throw refused(given, "Here a name begins with its folder's `file://<machine>/<path>`.");
  }
  if (!inMe && /^(?:[/~]|file:)/.test(name)) {
    throw refused(given, "Name files by their path from the project's folder.");
  }
  if (tooWide(steps, project)) {
    throw refused(given, "Name the folder the files are in, not one that holds it.");
  }
  return name;
}

/** Files that people add to and read side by side, where a later one overrides an earlier; code is reached from code, which would change with it. */
const NOTES =
  /\.(?:md|txt|csv|tsv|org|rst|log|eml|ics|rtf|docx?|xlsx?|pptx?|pdf|od[tsp]|pages|numbers)$/i;

/**
 * A name as wide as the files it is one of. `2026-*.md` never takes in the minutes of 2027, nor
 * one note the next: such a name was seen to read as unchanged beside the file that had changed
 * the answer. A pattern is cut at its first digit, a note stands for all of its kind in the
 * folder, a dated folder for its fellows, and `*` at a repository's folder's end for the folder.
 */
function asWide(name: string, { kind }: ProjectRef): string {
  const steps = name.split("/");
  const last = steps.at(-1) ?? "";
  if (kind === "repository" && last === "*" && steps.length > 1)
    return steps.slice(0, -1).join("/");
  const ending = NOTES.exec(last)?.[0];
  if (!isPattern(last) && ending === undefined) return name;
  const folders = steps
    .slice(0, -1)
    .map((step) => (/^\d{4}(?:[-_.]?\d\d)*$/.test(step) ? "*" : step));
  const cut = last.replace(/^([^*?\d]*)\d.*?([^*?]*)$/, "$1*$2");
  return [...folders, isPattern(last) ? cut : `*${ending}`].join("/");
}

/**
 * What counts a set in its folder, for the harness that is to run it. Null where that one ends at
 * any command it does not run unasked and none of those counts the set.
 */
function countOf(
  files: readonly string[],
  project: ProjectRef,
  onlyListed: boolean,
): string | null {
  const paths = files.map((file) => IN_FOLDER.exec(file)?.[2] ?? file);
  if (!onlyListed) return `find ${walk(paths)} ! -type d | wc -l`;
  const list = listed(apartFromEach(paths));
  return list && countOfList(placeOf(project) || (paths[0] ?? ""), list);
}

/** What prints the state that a call left out: in a repository the commit, which holds in any clone; in a folder the number of files. Null where it is there, or nothing can print it. */
function missingState(
  { commit, count }: Given,
  files: readonly string[],
  project: ProjectRef,
  narrow: string | undefined,
  onlyListed: boolean,
): string | null {
  if (project.kind === "repository") {
    return commit === undefined || /^0+$/.test(commit)
      ? "`commit`: what `git rev-parse HEAD` prints"
      : null;
  }
  if (count !== undefined && narrow === undefined) return null;
  const counts = countOf(files, project, onlyListed);
  return counts === null
    ? null
    : `\`count\`: what \`${counts}\` prints. Name the whole set you looked through (\`*.md\`), not only the files that had the answer: one added later shows only then`;
}

/**
 * Refuses what would not show a later session a change, and says in one refusal all that it takes.
 * False where the count is missing and nothing can be asked that prints it: the set is then kept
 * without one, and its finding is not checked, rather than the work lost.
 */
function requireWhole(
  given: Given,
  named: readonly string[],
  files: readonly string[],
  project: ProjectRef,
  cited: readonly Citation[],
  onlyListed: boolean,
): boolean {
  // A folder's count is of the names as they were given: the agent counts again for wider ones.
  const narrow =
    project.kind === "repository" ? undefined : named.find((name) => !files.includes(name));
  const missing = missingState(given, files, project, narrow, onlyListed);
  const left = leftOut(cited, files, project);
  if (missing === null && left === undefined) return narrow === undefined;
  const faults = [
    ...(left === undefined
      ? []
      : [`rests_on.files does not take in \`${left}\`, which the claim cites.`]),
    ...(narrow === undefined ? [] : [`A file added beside \`${narrow}\` would not show.`]),
    ...(missing === null || narrow !== undefined
      ? []
      : ["rests_on does not say enough to show a later session whether the files changed."]),
  ];
  const next = [
    ...(left === undefined
      ? []
      : ["names that take in every file it cites, written from the project's top folder"]),
    ...(narrow === undefined ? [] : [`\`files\`: ${JSON.stringify(files)}`]),
    ...(missing === null ? [] : [missing]),
  ];
  throw invalidInput(
    faults.join(" "),
    `Send the same call again with ${next.join(", and with ")}.`,
  );
}

/**
 * What a call says its claim was worked out from, as the fact keeps it. A folder's time is some
 * minutes before the session's first call, and so before the files were read: one that changed
 * between the reading and the publish then reads as changed. Null where nothing was said, and for
 * a name the scanner would change, which would name no file.
 */
export function restsOnOf(
  given: Given | undefined,
  project: ProjectRef,
  sessionBegan: Date,
  cited: readonly Citation[] = [],
  onlyListed = false,
): RestsOn | null {
  if (given === undefined) return null;
  const named = given.files.map((file) => kept(file, project));
  const files = [...new Set(named.map((name) => asWide(name, project)))];
  if (named.some((file) => scanText(file, { keepContacts: true }).text !== file)) return null;
  const whole = requireWhole(given, named, files, project, cited, onlyListed);
  const { commit, count } = given;
  return project.kind === "repository" && commit !== undefined
    ? { files, commit: commit.toLowerCase() }
    : {
        files,
        ...(whole && count !== undefined ? { count } : {}),
        since: new Date(sessionBegan.getTime() - CLOCKS_MS).toISOString(),
      };
}

/** One word of the shell's line: in single quotes, where every character is itself. */
const quoted = (word: string): string =>
  /^[\w./-]+$/.test(word) ? word : `'${word.replace(/'/g, "'\\''")}'`;

const isPattern = (path: string): boolean => /[*?]/.test(path);

/** A path as `find` and git read a pattern: a bracket is a bracket. */
const asPattern = (path: string): string => path.replace(/\[/g, "\\[");

/** Whether a pattern of one name stands for the name. Read from left to right with one place to go back to, since a pattern from outside must not cost more than its length allows. */
function standsFor(pattern: string, name: string): boolean {
  let [at, star, from] = [0, -1, 0];
  for (let next = 0; next < name.length;) {
    if (pattern[at] === "*") {
      star = at++;
      from = next;
    } else if (pattern[at] === "?" || pattern[at] === name[next]) {
      at++;
      next++;
    } else if (star >= 0) {
      at = star + 1;
      next = ++from;
    } else return false;
  }
  return /^\**$/.test(pattern.slice(at));
}

/** Whether one of the names takes in another, which is then counted once: a folder what is in it, a pattern the names it stands for. */
function covers(set: string, name: string): boolean {
  const [outer, inner] = [parts(set), parts(name)];
  const comparable = isPattern(set) ? outer.length === inner.length && !isPattern(name) : true;
  return set !== name && comparable && outer.every((step, at) => standsFor(step, inner[at] ?? "/"));
}

/** Whether a name is, or is taken in by, one of a set. */
const taken = (set: string, name: string): boolean =>
  set === "." || parts(set).join("/") === parts(name).join("/") || covers(set, name);

/**
 * A file the claim cites that none of the names takes in: a name written from the wrong folder
 * stands for nothing, and what it checks would never read as unchanged. The server sees no file,
 * but it sees that the two do not agree.
 */
function leftOut(
  cited: readonly Citation[],
  files: readonly string[],
  project: ProjectRef,
): string | undefined {
  return cited
    .flatMap((one) => (one.kind === "file" && one.repo === project.key ? [one.path] : []))
    .map((path) => fromFolder(path, project))
    .filter((path) => !NO_NAME.test(path) && !/^(?:[/~]|file:)/.test(path))
    .find((path) => !files.some((set) => taken(set, path)));
}

/** A name as a program is given it. One that begins with a dash would be an option, so none stands bare. */
const placedAt = (file: string): string =>
  (file.startsWith("/") ? file : `./${file}`).replace(/\/+$/, "");

/** Each name of a set that no other of them takes in. */
const apartFromEach = (all: readonly string[]): string[] =>
  all.filter((name) => !all.some((other) => covers(other, name)));

/** The places `find` walks and which files there it takes: the names alone, or where one is a pattern a choice among what one walk meets, so that there is one count of them all. */
function walk(files: readonly string[]): string {
  const placed = files.map(placedAt);
  // An agent's permission rules take a bracket in a place to walk for a pattern of the shell's.
  if (!placed.some((path) => /[*?[]/.test(path))) return placed.map(quoted).join(" ");
  const literal = placed.map((path) => {
    const steps = path.split("/");
    const at = steps.findIndex((step) => /[*?[]/.test(step));
    return (at < 0 ? steps : steps.slice(0, at)).join("/");
  });
  const places = [...new Set(literal)].filter(
    (place) => !literal.some((other) => place.startsWith(`${other}/`)),
  );
  const depths = (paths: readonly string[]) => paths.map((path) => path.split("/").length);
  const [deepest, shallowest] = [Math.max(...depths(placed)), Math.min(...depths(placed))];
  const level = placed.every(isPattern) && places.length === 1 && deepest === shallowest;
  const choice = placed.map((path) => {
    const name = asPattern(path);
    if (!isPattern(path)) return `-path ${quoted(name)} -o -path ${quoted(`${name}/*`)}`;
    // `find` lets `*` stand for a slash: what lies deeper than the pattern is taken out again.
    const [start, ...steps] = path.split("/");
    const deeper = `${start}${"/*".repeat(steps.length + 1)}`;
    return level ? `-path ${quoted(name)}` : `-path ${quoted(name)} ! -path ${quoted(deeper)}`;
  });
  const within = level ? `-maxdepth ${deepest - Math.max(...depths(places))} ` : "";
  return `${places.map(quoted).join(" ")} ${within}\\( ${choice.join(" -o ")} \\)`;
}

/**
 * What a line says at its end, in words: an agent given numbers to compare, or a list of what
 * changed, was seen to answer from the finding all the same. Whatever fails on the way, a
 * program that does not know an option included, leads to the second.
 */
const verdict = ({ digits, letters }: Word): string =>
  `echo UNCHANGED: ${digits} | tr 0123456789 ${letters} || echo 'CHANGED: the finding no longer holds. Work it out again from the files as they are now.'`;

/** A number out of a text, the same each time. */
const numberOf = (text: string): number =>
  [...text].reduce((sum, sign) => (Math.imul(sum, 31) + (sign.codePointAt(0) ?? 0)) >>> 0, 7);

/** The word a check prints where nothing changed, and the two parts its line makes it from. */
interface Word {
  readonly digits: string;
  readonly letters: string;
  /** What the line prints, and what the same line given an hour earlier did. */
  readonly words: readonly string[];
}

/** How long a line prints one word. The one before is taken too: a person can be slow to allow a command. */
const WORD_TURNS_MS = 60 * 60_000;

/** The ten letters a line turns its digits into in one hour. */
function lettersOf(hour: number): string {
  const left = [..."bcdfghjkmnpqrstvwxz"];
  let next = numberOf(String(hour));
  const letters = Array.from({ length: 10 }, () => {
    next = (Math.imul(next, 1_103_515_245) + 12_345) >>> 0;
    return left.splice((next >>> 8) % left.length, 1)[0] ?? "";
  });
  return letters.join("");
}

/**
 * The word of one set of files, now. The line holds its parts and not the word, since agents that
 * had seen CHANGED were seen to ask for the finding as if they had not. It turns with the hour,
 * so that one left in a note does not open the finding again the next day. It is not the
 * session's own: an agent in one folder that is offered the finding of another calls in both,
 * and nothing tells the server that the two calls are of one run.
 */
function wordOf(restsOn: RestsOn, now: Date): Word {
  const digits = String(numberOf(JSON.stringify(restsOn)) % 1_000_000).padStart(6, "0");
  const hour = Math.floor(now.getTime() / WORD_TURNS_MS);
  const printed = (letters: string) =>
    [...digits].map((digit) => letters[Number(digit)] ?? "").join("");
  const letters = lettersOf(hour);
  return { digits, letters, words: [printed(letters), printed(lettersOf(hour - 1))] };
}

/**
 * As many files as there were, none of them changed since, by the time the file system itself
 * writes at any change: a file's date can be set back or copied with it, that time cannot. A
 * link never counts as unchanged, since what it leads to is not looked at. Then the names of
 * what did change. First of all the folder it is run in must be the one that was looked at: an old
 * copy, or an older folder given its name, holds as many files that nobody touched either. A
 * folder given a new name has that time and not the date of a file come or gone.
 */
function byTime(
  at: string,
  files: readonly string[],
  { count, since }: Counted,
  word: Word,
): string {
  const set = walk(files);
  const time = `'${since.slice(0, 19).replace("T", " ")}Z'`;
  const newer = `-newerct ${time}`;
  const here = `find . -maxdepth 0 -samefile ${quoted(at)} \\( ! ${newer} -o -newermt ${time} \\) | grep -q .`;
  const asMany = `wc -l | grep -qx ' *${count}'`;
  const same = `find ${set} -type f ! ${newer} | ${asMany} && find ${set} ! -type d | ${asMany}`;
  return `${here} && ${same} && ${verdict(word)}; find ${set} \\( -type l -o -type f ${newer} \\)`;
}

/** What `ls` lists of a set and `grep` counts: whole files and folders, or the names of patterns in one folder. Null for a mixture of the two, which is no one list. */
function listed(files: readonly string[]): Listed | null {
  const placed = files.map(placedAt);
  if (!placed.some(isPattern)) return { places: placed.map(quoted).join(" "), deep: true };
  const apart = placed.map((path) => path.lastIndexOf("/"));
  const [place = "", ...others] = new Set(placed.map((path, at) => path.slice(0, apart[at])));
  const names = placed.map((path, at) => path.slice((apart[at] ?? 0) + 1));
  if (others.length > 0 || isPattern(place) || !names.every(isPattern)) return null;
  const read = names.map((name) =>
    name
      .replace(/[.+^(){[]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, "."),
  );
  // In the quotes of the shell, as `quoted` writes one of them.
  return {
    places: quoted(place),
    deep: false,
    names: `(${read.join("|")})`.replace(/'/g, "'\\''"),
  };
}

/** Whether the number of files is known, without which nothing shows one added or gone. */
const isCounted = (restsOn: InFolder): restsOn is Counted => restsOn.count !== undefined;

/** The line that checks a set of files in its folder; null where the set was not counted, or the harness runs only what is on its list and no such line can be made. */
function lineInFolder(
  at: string,
  set: readonly string[],
  restsOn: InFolder,
  word: Word,
  onlyListed: boolean,
): string | null {
  if (!isCounted(restsOn)) return null;
  if (!onlyListed) return byTime(at, set, restsOn, word);
  const list = listed(set);
  return list === null ? null : `${byList(at, list, restsOn, quoted)} && ${verdict(word)}`;
}

/** What programs leave beside the files they ran, which nobody's claim rests on. */
const LEFT_BY_PROGRAMS = "-x __pycache__ -x node_modules";

/**
 * Git's own comparison with the commit, which holds in any clone: what differs, what git does not
 * keep, and the names that stand for no file, each of which it prints. `--stat` starts no program
 * that a repository or a person's settings name for showing differences.
 */
function byCommit({ files: all, commit }: InRepository, word: Word, onlyListed: boolean): string {
  const set = apartFromEach(all)
    .map((file) => {
      const name = file.replace(/\/+$/, "");
      if (name === ".") return ":(top)";
      if (isPattern(name)) return `:(top,glob)${asPattern(name)}`;
      // The short form, where no character of the name means anything to git: a line is copied by hand.
      return /^[A-Za-z0-9.][\w./-]*$/.test(name) ? `:/${name}` : `:(top,literal)${name}`;
    })
    .map(quoted)
    .join(" ");
  const none = (command: string, found: string) =>
    onlyListed ? `${command} | grep -c ${found} | grep -qx 0` : `! ${command} | grep ${found}`;
  return [
    `git diff --stat --exit-code ${commit} -- ${set}`,
    none(`git ls-files ${onlyListed ? "--others" : "-o"} ${LEFT_BY_PROGRAMS} -- ${set}`, "."),
    // Git's words for a name that stands for no file are in the person's language; the name is not.
    none(`git ls-files --error-unmatch -- ${set} 2>&1`, "-e ':(top' -e ':/'"),
    verdict(word),
  ].join(" && ");
}

/** What a reader is told of a fact's check, and the line to run, where there is one. */
export interface Check {
  readonly says: string;
  readonly line?: string;
  /** What the line prints beside UNCHANGED, which the line itself does not show; any of them gives the finding. */
  readonly words?: readonly string[];
  /** The files are in another folder of the reader's machine, which says nothing of the folder the reader is in. */
  readonly away?: true;
}

/** A check that is a line to run. `on` is the machine it must be run on, when the reader's is not known, and the command that says which one it is. */
function asked(
  command: string,
  { words }: Word,
  on?: { readonly machine: string; readonly says: string },
): Check {
  const [line, prints] =
    on === undefined
      ? [command, "UNCHANGED and a word"]
      : [`${on.says}; ${command}`, `${on.machine}, and UNCHANGED and a word`];
  return {
    line,
    words,
    says: `Run \`${line}\` by itself, and wait for what it prints. If that is only ${prints}, the files it rests on have not changed since this was worked out.`,
  };
}

/** The folder that holds all of a set of whole paths: for one path alone that has no ending, the folder it is. */
function commonFolder(paths: readonly string[]): string {
  const [first = [], ...others] = paths.map((path) => {
    const steps = path.replace(/\/+$/, "").split("/");
    const at = steps.findIndex(isPattern);
    const whole = paths.length === 1 && at < 0 && !(steps.at(-1) ?? "").includes(".");
    return at < 0 ? steps.slice(0, whole ? steps.length : -1) : steps.slice(0, at);
  });
  const apart = first.findIndex((step, at) => others.some((steps) => steps[at] !== step));
  return (apart < 0 ? first : first.slice(0, apart)).join("/");
}

/**
 * The check of files kept in folders, which is of the folder they are in and of no other. A
 * session in a copy of it was given the finding for a line that had looked at the first folder,
 * so from elsewhere on the machine there is no line at all.
 */
function inFolders(
  project: string,
  here: string,
  restsOn: InFolder,
  word: Word,
  onlyListed: boolean,
): Check {
  const { files } = restsOn;
  const whole = files.map((file) =>
    IN_FOLDER.exec(file.startsWith("file://") ? file : `${project}/${file}`),
  );
  const machines = [...new Set(whole.map((name) => name?.[1]?.toLowerCase() ?? ""))];
  const [, reader, folder] = IN_FOLDER.exec(here) ?? [];
  const elsewhere = machines.filter((machine) => machine !== reader);
  if (reader !== undefined && elsewhere.length > 0) {
    return { says: `cannot be checked from here: its files are on ${elsewhere.join(" and ")}` };
  }
  const paths = whole.map((name) => name?.[2] ?? "");
  const at = IN_FOLDER.exec(project)?.[2] ?? commonFolder(paths);
  if (folder !== undefined && folder !== at) {
    return {
      away: true,
      says: `worked out from the files in ${shown(at)}, not from the ones where you are, of which it says nothing. Work from the files the person means, as they are now.`,
    };
  }
  if (NO_NAME.test(at)) {
    return { says: "cannot be checked by a command: the name of its folder has signs in it" };
  }
  const set = apartFromEach(project === here && folder !== undefined ? files : paths);
  const line = lineInFolder(at, set, restsOn, word, onlyListed);
  if (line === null) return { says: NO_LINE_HERE };
  const on = { machine: machines.join(" and "), says: onlyListed ? "hostname" : "uname -n" };
  return asked(line, word, reader === undefined ? on : undefined);
}

/** The citations of a claim that files alone can settle; an observation is the agent's own word for how it read them. */
export const OF_FILES = new Set<Citation["kind"]>(["file", "commit", "observation"]);

/**
 * How a reader in the project `here` sees whether anything the fact rests on has changed. Only
 * the person's own facts have one: the names in it are their own agents', and no one else's ever
 * reach a line that an agent of theirs is told to run. Null for a fact that does not say what it
 * rests on. `onlyListed`: the reader's harness runs the commands on its own list and ends at any other.
 */
export function checkOf(
  fact: Pick<Fact, "project" | "restsOn" | "author" | "citations">,
  reader: string,
  here: string,
  now: Date,
  onlyListed = false,
): Check | null {
  const { restsOn, project } = fact;
  if (restsOn === null || fact.author !== reader) return null;
  if (!fact.citations.every(({ citation }) => OF_FILES.has(citation.kind))) {
    return { says: "cannot be checked by a command: it rests on more than files" };
  }
  const word = wordOf(restsOn, now);
  if ("since" in restsOn) return inFolders(project, here, restsOn, word, onlyListed);
  // A repository's files are where the reader is, or are not here to be looked at.
  return project === here ? asked(byCommit(restsOn, word, onlyListed), word) : null;
}

/** What is kept of the files a fact rests on, for its author to read. */
export function restsOnLine(restsOn: RestsOn): string {
  const names = restsOn.files.join(", ");
  if ("commit" in restsOn) return `${names} at commit ${restsOn.commit}`;
  const { count, since } = restsOn;
  const counted = count === undefined ? "" : `, ${count} file${count === 1 ? "" : "s"}`;
  return `${names}${counted} as they were at ${since}`;
}
