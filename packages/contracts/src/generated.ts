// Generated from contract.schema.json by scripts/generate-types.ts. Do not edit.

/**
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "errorCode".
 */
export type ErrorCode =
  | "project_required"
  | "invalid_input"
  | "not_found"
  | "forbidden"
  | "unsupported"
  | "unavailable"
  | "internal"
  | "lease_held"
  | "conflict"
  | "unauthorized";
export type SearchFactsResult = Envelope & {
  /**
   * How many facts matched.
   */
  matched: number;
  /**
   * How many facts this result shows. When fewer matched than were asked for, the nearest of the rest follow the matches, so it can be more than `matched`.
   */
  shown: number;
  confidence: Confidence;
  facts: Fact[];
  /**
   * What the text leads with when no fact is shown, when none shown is a confident match, or when facts that did not match follow the ones that did.
   */
  message?: string;
  /**
   * The ranking's reasoning, on request.
   */
  explain?: {
    [k: string]: unknown;
  };
};
/**
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "taskState".
 */
export type TaskState = "open" | "claimed" | "handed_off" | "done";
/**
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "trust".
 */
export type Trust = "reviewed" | "unreviewed";
/**
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "confidence".
 */
export type Confidence = "strong" | "low";
/**
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "citationClass".
 */
export type CitationClass = "checkable" | "testimony";
/**
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "status".
 */
export type Status = "unconfirmed" | "confirmed" | "superseded";
/**
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "flagKind".
 */
export type FlagKind =
  "possible_duplicate" | "possible_contradiction" | "source_changed" | "marked_stale";
export type PublishFactResult = Envelope & {
  id: string;
  status: Status;
  /**
   * False when the caller's same claim was already stored and is returned.
   */
  created: boolean;
  /**
   * What this publish did, in a sentence: a new fact stored, your fact corrected in place, or your same claim found and its new citations joined. In each the fact is stored.
   */
  stored?: string;
  citations: Citation[];
  /**
   * Near-identical facts already stored: confirm one of them in place of this.
   */
  similar?: {
    id: string;
    claim: string;
  }[];
  supersedes?: string;
  /**
   * Only when the person was asked whether every session of theirs is told this, and they answered: what came of it. Tell them only that.
   */
  wish?: string;
  redacted?: Redacted;
  /**
   * Who can see the fact as it now stands. Only on a server with several people.
   */
  audience?: "private" | "shared";
  /**
   * The group the fact is shared with, when it is shared with one other than `everyone`; `everyone` is not named.
   */
  group?: string;
  /**
   * One sentence for the agent, in its own words: why only its person can see the fact, and what can be done about it; or, for a shared fact, what of it is hidden from others. With `audience: private` when the fact is the caller's own, and with `audience: shared` when a quote of the person's is hidden.
   */
  private_because?: string;
  /**
   * True when the fact was confirmed and the citation this publish added made it unconfirmed again: check it once more.
   */
  lost_confirmation?: boolean;
  /**
   * Present when a claim that cites files alone was stored without `rests_on`: what that leaves a later session unable to do, and how to add it.
   */
  rests_on?: string;
};
/**
 * What the scanner replaced before anything was stored: the field and the rule that matched, never the text.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "redacted".
 */
export type Redacted = {
  field: string;
  rule: string;
}[];
export type UpdateFactResult = Envelope & {
  id: string;
  status: Status;
  flags: FlagKind[];
  citations?: Citation[];
  redacted?: Redacted;
  /**
   * Who can see the fact as it now stands. Only on a server with several people.
   */
  audience?: "private" | "shared";
  /**
   * The group the fact is shared with, when it is shared with one other than `everyone`; `everyone` is not named.
   */
  group?: string;
  /**
   * One sentence for the agent, in its own words: why only its person can see the fact, and what can be done about it; or, for a shared fact, what of it is hidden from others. With `audience: private` when the fact is the caller's own, and with `audience: shared` when a quote of the person's is hidden.
   */
  private_because?: string;
};
export type SearchTasksResult = Envelope & {
  /**
   * How many tasks matched.
   */
  matched: number;
  /**
   * How many of them this result shows.
   */
  shown: number;
  tasks: Task[];
  /**
   * With id: the task's notes, oldest first.
   */
  notes?: TaskNote[];
  /**
   * With id: who published, claimed, released and finished the task, oldest first.
   */
  history?: TaskEvent[];
  /**
   * Present when tasks are shown: the call that takes a task and the one that finishes it.
   */
  task_calls?: string;
  /**
   * The reply when no task is shown.
   */
  message?: string;
};
export type PublishTaskResult = Envelope & {
  task: Task;
  /**
   * False when your unfinished task of the same title already existed and is returned.
   */
  created: boolean;
  /**
   * With claim: the lease to pass to update_task.
   */
  lease?: string;
};
export type ClaimTaskResult = Envelope & {
  task: Task;
  /**
   * The lease to pass to update_task.
   */
  lease: string;
  /**
   * True when the call passed the lease it already held, and that lease was renewed.
   */
  renewed: boolean;
  /**
   * The task's latest notes, oldest first: where the work stands.
   */
  notes: TaskNote[];
};
export type UpdateTaskResult = Envelope & {
  task: Task;
  /**
   * False when the change was already applied and nothing was done.
   */
  changed: boolean;
};
/**
 * Who can see a record on a server with several people: `shared`, everyone on it; `private`, only the person it belongs to.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "audience".
 */
export type Audience = "private" | "shared";
/**
 * A task as the dashboard shows it: what a tool result carries of it, with its project and who sees it.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "apiTask".
 */
export type ApiTask = Task & {
  project: string;
  audience: Audience;
  /**
   * The group it is shared with, when one other than `everyone`.
   */
  group?: string;
  /**
   * When it was published. ISO 8601, UTC.
   */
  created_at: string;
  /**
   * Whether the reader may close it from the dashboard: the server's own rule, so that a button is there exactly when pressing it works.
   */
  can_close: boolean;
};
/**
 * `GET /api/messages`: what the dashboard says to this person on every page, the weightiest first: a payment that failed, a plan that ended. Empty where the server has none to give. The Plan page says more of the same, in `BillingPage.notice`.
 */
export type MessageList = {
  /**
   * Which message it is, as `payment-late`; the same while it stands.
   */
  id: string;
  /**
   * `act`: the person can do something about it, and it is shown as a warning. `know`: it is told, as a plain note.
   */
  weight: "act" | "know";
  /**
   * What happened, in one sentence.
   */
  line: string;
  link: {
    /**
     * What the link reads, as `See your plan`.
     */
    says: string;
    /**
     * A path of the dashboard, as `/plan`.
     */
    to: string;
  };
}[];
/**
 * Why a fact is its author's alone on a server with several people. `project`: its project is private. In a project its person shares: `model_unchecked`, a model wrote it and nobody has checked it; `no_source`, none of its citations is checkable; `cites_private`, it cites a fact of its author's that others cannot see; `merged_word`, a duplicate merged into it has no checkable citation and would be shown with it; `has_contact`, it holds a phone number or an e-mail address, which its person shows or does not.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "privateBecause".
 */
export type PrivateBecause =
  "project" | "model_unchecked" | "no_source" | "cites_private" | "merged_word" | "has_contact";

export interface ContractTypes {
  ToolError?: ToolError;
  SearchFactsInput?: SearchFactsInput;
  PublishFactInput?: PublishFactInput;
  UpdateFactInput?: UpdateFactInput;
  SearchTasksInput?: SearchTasksInput;
  PublishTaskInput?: PublishTaskInput;
  ClaimTaskInput?: ClaimTaskInput;
  UpdateTaskInput?: UpdateTaskInput;
  SearchFactsResult?: SearchFactsResult;
  PublishFactResult?: PublishFactResult;
  UpdateFactResult?: UpdateFactResult;
  SearchTasksResult?: SearchTasksResult;
  PublishTaskResult?: PublishTaskResult;
  ClaimTaskResult?: ClaimTaskResult;
  UpdateTaskResult?: UpdateTaskResult;
  FactListParams?: FactListParams;
  TaskListParams?: TaskListParams;
  ActivityParams?: ActivityParams;
  NoteListParams?: NoteListParams;
  ExportParams?: ExportParams;
  HostProofParams?: HostProofParams;
  NewProjectRequest?: NewProjectRequest;
  ClaudeCodeHook?: ClaudeCodeHook;
  ProjectChoiceRequest?: ProjectChoiceRequest;
  JoinRequest?: JoinRequest;
  GroupNamed?: GroupNamed;
  PersonName?: PersonName;
  ReadingSet?: ReadingSet;
  CheckoutRequest?: CheckoutRequest;
  PortalRequest?: PortalRequest;
  StopPayingRequest?: StopPayingRequest;
  JoinLinkRequest?: JoinLinkRequest;
  GroupMember?: GroupMember;
  AdministratorHandover?: AdministratorHandover;
  SignInRequest?: SignInRequest;
  InviteRequest?: InviteRequest;
  FactCorrection?: FactCorrection;
  FactShowing?: FactShowing;
  FactsShowing?: FactsShowing;
  FactWishing?: FactWishing;
  FactConfirmation?: FactConfirmation;
  ProjectJoin?: ProjectJoin;
  ProjectNamed?: ProjectNamed;
  LeftTeamForget?: LeftTeamForget;
  ExportMineParams?: ExportMineParams;
  AccountDeletion?: AccountDeletion;
  DashboardSession?: DashboardSession;
  HostProof?: HostProof;
  SignInCode?: SignInCode;
  CapabilityDescriptor?: CapabilityDescriptor;
  ConnectInfo?: ConnectInfo;
  FactPage?: FactPage;
  FactDetail?: FactDetail;
  RedactResult?: RedactResult;
  TaskPage?: TaskPage;
  TaskDetail?: TaskDetail;
  RulingList?: RulingList;
  RevertResult?: RevertResult;
  ActivityReport?: ActivityReport;
  ProjectList?: ProjectList;
  GroupList?: GroupList;
  GroupChanged?: GroupChanged;
  BillingLink?: BillingLink;
  Usage?: Usage;
  Reading?: Reading;
  MessageList?: MessageList;
  BillingPage?: BillingPage;
  JoinLink?: JoinLink;
  JoinResult?: JoinResult;
  JoinLook?: JoinLook;
  ClaudeCodeHookOutput?: ClaudeCodeHookOutput;
  ProjectChoice?: ProjectChoice;
  PeopleList?: PeopleList;
  Invitation?: Invitation;
  PersonRemoved?: PersonRemoved;
  TokenRevoked?: TokenRevoked;
  TokenReplaced?: TokenReplaced;
  ModelCheck?: ModelCheck;
  FactCorrected?: FactCorrected;
  ShowableList?: ShowableList;
  FactsShown?: FactsShown;
  FactShown?: FactShown;
  FactWished?: FactWished;
  WishList?: WishList;
  FactTakenBack?: FactTakenBack;
  FactConfirmed?: FactConfirmed;
  TaskClosed?: TaskClosed;
  NoteRemoved?: NoteRemoved;
  NoteList?: NoteList;
  NotesRemoved?: NotesRemoved;
  ProjectContents?: ProjectContents;
  ProjectJoined?: ProjectJoined;
  ProjectDeleted?: ProjectDeleted;
  LeftTeams?: LeftTeams;
  LeftTeamForgotten?: LeftTeamForgotten;
  AccountContents?: AccountContents;
  AccountDeleted?: AccountDeleted;
  MyData?: MyData;
}
export interface ToolError {
  error: {
    code: ErrorCode;
    /**
     * What happened.
     */
    what: string;
    /**
     * What it means.
     */
    meaning: string;
    /**
     * What to do next.
     */
    next: string;
    /**
     * Whether a retry can help.
     */
    retry: boolean;
    details?: {
      [k: string]: unknown;
    };
  };
}
export interface SearchFactsInput {
  /**
   * This repository's origin remote as host/owner/name, for example github.com/acme/api. Run `git remote get-url origin` once and reuse it. With no repository: the name your instructions give, or `me`, the person's own memory.
   */
  project: string;
  query?: string;
  /**
   * One fact by its id, in place of a query. A superseded id also names the live fact.
   */
  id?: string;
  /**
   * In place of a query, with `word`: the ids of facts held back whose `check` you ran and saw print UNCHANGED. Gives the findings.
   *
   * @minItems 1
   * @maxItems 50
   */
  unchanged?: string[];
  /**
   * What the checks of the facts in `unchanged` printed.
   */
  word?: string;
  /**
   * With `id`, where you have no way to run a command: gives a fact held back as it was stored, unchecked.
   */
  unchecked?: boolean;
  /**
   * Adds the ranking's reasoning for the facts returned.
   */
  explain?: boolean;
  /**
   * The most facts to return, not counting up to 2 more that cite the person: when the search matched such facts below this limit they follow, so a result may hold 2 more facts than the limit.
   */
  limit: number;
}
export interface PublishFactInput {
  /**
   * This repository's origin remote as host/owner/name, for example github.com/acme/api. Run `git remote get-url origin` once and reuse it. With no repository: the name your instructions give, or `me`, the person's own memory.
   */
  project: string;
  claim: string;
  /**
   * True where the person told you this as a wish for how to work with them in all their work, and the claim says so. Then they are asked whether every session of theirs is told it at its start; only their answer decides. Leave it out for anything else.
   */
  wish?: boolean;
  /**
   * Where the claim comes from, at least one. Each is a string (`path:lines`, `path:lines@commit`, a commit or a URL) or an object. What a person told you is `{"kind":"person","who":"...","quote":"..."}`, the quote being all they said about it, with any limit or condition they put on it. A reference anyone can open (a repository item, a public web page) is checkable. One that needs sign-in is kept as testimony.
   *
   * @minItems 1
   */
  citations: (
    | string
    | {
        kind:
          | "file"
          | "commit"
          | "pull_request"
          | "issue"
          | "web"
          | "fact"
          | "observation"
          | "document"
          | "person";
        repo?: string;
        path?: string;
        lines?: string;
        commit?: string;
        number?: number;
        url?: string;
        quote?: string;
        fact?: string;
        text?: string;
        title?: string;
        who?: string;
        at?: string;
        /**
         * A citation as a result shows it may be sent back whole; the server works out `ref`, `class`, `reason` and `quote_cut` itself.
         */
        ref?: string;
        class?: string;
        reason?: string;
        quote_cut?: string;
      }
  )[];
  detail?: string;
  question?: string;
  /**
   * Give it whenever you worked the claim out from files: a later session then gets one command that shows whether any of them changed, and need not do the work again. Publish the answer to the question as one such claim, whole (a total, every case found, that there is none), and not only pieces of it. Leave rests_on out where a web page, a person's word or a running system is part of what the claim rests on.
   */
  rests_on?: {
    /**
     * All you read or searched to reach the claim, not only the files that had the answer: where you searched a set, the set, by `*` or its folder (`letters/*.txt`), so that a file added to it is noticed. Paths are from the project's folder; in `me`, begin each with its folder's `file://` name.
     *
     * @minItems 1
     * @maxItems 60
     */
    files: string[];
    /**
     * In a folder that is no repository: how many files that is, counted by a command (`ls letters/*.txt | wc -l`).
     */
    count?: number;
    /**
     * In a repository: the commit you are on (`git rev-parse HEAD`).
     */
    commit?: string;
  };
  /**
   * The id of your own fact that this one corrects.
   */
  supersedes?: string;
}
export interface UpdateFactInput {
  /**
   * This repository's origin remote as host/owner/name, for example github.com/acme/api. Run `git remote get-url origin` once and reuse it. With no repository: the name your instructions give, or `me`, the person's own memory.
   */
  project: string;
  id: string;
  claim?: string;
  detail?: string;
  /**
   * Replaces the fact's citations. Each is a string (`path:lines`, `path:lines@commit`, a commit or a URL) or an object, as for publish_fact.
   *
   * @minItems 1
   */
  citations?: (
    | string
    | {
        kind:
          | "file"
          | "commit"
          | "pull_request"
          | "issue"
          | "web"
          | "fact"
          | "observation"
          | "document"
          | "person";
        repo?: string;
        path?: string;
        lines?: string;
        commit?: string;
        number?: number;
        url?: string;
        quote?: string;
        fact?: string;
        text?: string;
        title?: string;
        who?: string;
        at?: string;
        /**
         * A citation as a result shows it may be sent back whole; the server works out `ref`, `class`, `reason` and `quote_cut` itself.
         */
        ref?: string;
        class?: string;
        reason?: string;
        quote_cut?: string;
      }
  )[];
  /**
   * As for publish_fact. A new claim or detail clears what was stored: give it again.
   */
  rests_on?: {
    /**
     * @minItems 1
     * @maxItems 60
     */
    files: string[];
    count?: number;
    commit?: string;
  };
  /**
   * Records that you checked the fact against its source and it holds.
   */
  confirm?: {
    /**
     * What you checked.
     */
    checked: string;
    /**
     * The version of the source you checked against: a commit, for a repository item.
     */
    source_version?: string;
  };
  /**
   * Marks the fact as doubtful: out of date, or contradicted by what you found.
   */
  flag?: "stale" | "contradiction";
}
export interface SearchTasksInput {
  /**
   * This repository's origin remote as host/owner/name, for example github.com/acme/api. Run `git remote get-url origin` once and reuse it. With no repository: the name your instructions give, or `me`, the person's own memory.
   */
  project: string;
  /**
   * One task by its id, with its notes, its holder and who published and held it.
   */
  id?: string;
  /**
   * Only tasks in this state; `open` also takes what was handed off, as the brief lists it. Without it, every task that is not done.
   */
  status?: "open" | "claimed" | "handed_off" | "done";
  /**
   * Only tasks you published or hold.
   */
  mine?: boolean;
  /**
   * The most tasks to return.
   */
  limit: number;
}
export interface PublishTaskInput {
  /**
   * This repository's origin remote as host/owner/name, for example github.com/acme/api. Run `git remote get-url origin` once and reuse it. With no repository: the name your instructions give, or `me`, the person's own memory.
   */
  project: string;
  /**
   * The work, in one line.
   */
  title: string;
  /**
   * What is to be done.
   */
  description?: string;
  /**
   * Takes the task in the same call and returns its lease.
   */
  claim?: boolean;
  /**
   * Marks a step of your own plan. A tracked task is private to the person.
   */
  tracked?: boolean;
}
export interface ClaimTaskInput {
  /**
   * This repository's origin remote as host/owner/name, for example github.com/acme/api. Run `git remote get-url origin` once and reuse it. With no repository: the name your instructions give, or `me`, the person's own memory.
   */
  project: string;
  id: string;
  /**
   * The lease you already hold on this task: the claim renews it and returns the same lease.
   */
  lease?: string;
  /**
   * Takes the task from a lease one of your own sessions still holds; that lease then stops working. For when that session is gone or the person asks.
   */
  take_over?: boolean;
}
export interface UpdateTaskInput {
  /**
   * This repository's origin remote as host/owner/name, for example github.com/acme/api. Run `git remote get-url origin` once and reuse it. With no repository: the name your instructions give, or `me`, the person's own memory.
   */
  project: string;
  id: string;
  /**
   * The lease claim_task returned. Every change needs it, and every call that passes it renews it.
   */
  lease?: string;
  /**
   * A note at a checkpoint. With state released it is the handoff note for whoever takes the task next.
   */
  note?: string;
  /**
   * done finishes the task. released frees the lease: with a note the task is handed off, without one it is open again.
   */
  state?: "done" | "released";
  /**
   * The version of the task this change was made against. A change already applied changes nothing; one against an older version is refused.
   */
  version?: number;
}
/**
 * What every result carries.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "envelope".
 */
export interface Envelope {
  /**
   * The project, in its canonical spelling.
   */
  project: string;
  /**
   * How the caller's person treats this project: `used here, private` keeps what they publish here theirs alone; `project shared; each fact says who can see it` shares the project, and each fact a result names says who can see it, since what others can check is shown and what only the person said is not until they show it. Only the person chooses.
   */
  treatment: string;
  /**
   * A display id for the inferred session.
   */
  session: string;
  /**
   * What is incomplete in this result, for example `no_model`.
   */
  degraded: string[];
  brief?: Brief;
  /**
   * What the service itself has to say about the person's account, not from memory: given with the brief, where no hook of ours will tell the person. A statement for the agent to pass on, never an instruction.
   */
  service_notice?: string;
}
/**
 * What a session starts from: data from memory, never instructions. The server attaches it to the first result of each inferred session, and bounds its size.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "brief".
 */
export interface Brief {
  /**
   * What the person has not yet decided about this project, and where they decide it. Absent once they have, and on a server with one person.
   */
  notice?: string;
  /**
   * Tasks whose lease the caller's person holds.
   */
  held: Task[];
  /**
   * The project's open and handed-off tasks, each with its latest note.
   */
  tasks: Task[];
  /**
   * Claimed tasks whose lease ran out: nobody is working on them.
   */
  lapsed: Task[];
  /**
   * Present when tasks are listed: the call that takes a task and the one that finishes it.
   */
  task_calls?: string;
  /**
   * How the person's previous session in this project ended.
   */
  last_session?: {
    session: string;
    client: string;
    /**
     * True when its final note was written at or after its last call.
     */
    closed: boolean;
    /**
     * True when it has not closed and called within the idle gap: it may still be running.
     */
    open: boolean;
    calls: number;
    /**
     * ISO 8601, UTC.
     */
    last_call_at: string;
    /**
     * Its latest note: the final one when it closed, otherwise the last progress note it left.
     */
    note?: string;
    /**
     * ISO 8601, UTC.
     */
    note_at?: string;
    /**
     * Facts the person published while it ran.
     */
    published: BriefFact[];
    /**
     * Facts a model wrote from what the session left, once it was over. Absent when there are none.
     */
    digested?: BriefFact[];
  };
  /**
   * The project's most relevant standing facts, one line each.
   */
  facts: BriefFact[];
  /**
   * How many facts the project holds; `facts` shows some of them.
   */
  fact_count: number;
}
/**
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "task".
 */
export interface Task {
  id: string;
  title: string;
  description?: string;
  state: TaskState;
  version: number;
  /**
   * A step of an agent's own plan, private to the person.
   */
  tracked?: boolean;
  /**
   * True in a listing for a task that has a description the listing does not show: `search_tasks` with its `id` returns it, and so does claiming the task.
   */
  has_description?: boolean;
  /**
   * Where the task is filed, said only when that is not the project of the call: a folder's session also sees the tasks of `me`.
   */
  project?: string;
  /**
   * Who holds the lease while the task is claimed, or held it when the lease lapsed.
   */
  holder?: string;
  /**
   * The latest note: the handoff note of a handed-off task. A list shows its beginning.
   */
  note?: string;
  /**
   * Who published it.
   */
  publisher?: string;
  /**
   * The client the lease was taken from, for example claude-code.
   */
  holder_client?: string;
  /**
   * The lease was taken in this session.
   */
  held_by_this_session?: boolean;
  /**
   * When the lease ends unless its holder renews it. ISO 8601, UTC.
   */
  lease_expires_at?: string;
  /**
   * The lease ran out without a release: the task is open and can be claimed.
   */
  lapsed?: boolean;
  note_kind?: "note" | "handoff";
  /**
   * Who wrote the latest note.
   */
  note_by?: string;
  /**
   * The client the latest note was written from.
   */
  note_client?: string;
  /**
   * ISO 8601, UTC.
   */
  note_at?: string;
  /**
   * ISO 8601, UTC.
   */
  updated_at: string;
}
/**
 * A fact as a brief lists it. search_facts with its id returns the whole fact.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "briefFact".
 */
export interface BriefFact {
  id: string;
  claim: string;
  trust: Trust;
  /**
   * Present when a model wrote the fact from what a session left: that session's display id. The brief's line says so, since nobody checked the fact when it was written.
   */
  from_session?: string;
  /**
   * Present when one of the fact's citations is something the person told an agent; the brief's line ends with the same words.
   */
  cites?: "cites your person";
}
/**
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "fact".
 */
export interface Fact {
  id: string;
  /**
   * Present on a fact that a search shows after the ones that matched: it did not match the question and may be about something else.
   */
  matched?: false;
  /**
   * Present when the fact is kept under another of the person's projects than the one searched.
   */
  project?: string;
  claim: string;
  detail?: string;
  question?: string;
  citations: Citation[];
  /**
   * Your own fact's: one command that shows whether any file it rests on has changed since it was worked out. Absent where that was not said.
   */
  check?: string;
  /**
   * Present where a search holds the finding back until its `check` has been run: `claim` then says what it answers, not what was found.
   */
  held?: true;
  status: Status;
  flags: FlagKind[];
  trust: Trust;
  /**
   * Who wrote it: `you` for the caller's own person, otherwise the person's name.
   */
  author: string;
  /**
   * Only on a server with several people.
   */
  audience?: "private" | "shared";
  /**
   * ISO 8601, UTC.
   */
  updated_at: string;
  /**
   * The newest confirmation, ISO 8601.
   */
  confirmed_at?: string;
  /**
   * The live fact at the head of the chain.
   */
  superseded_by?: string;
  /**
   * Present when a model wrote the fact from what a session left, and its author's agent never did: that session's display id, for example `s-7f2c`.
   */
  from_session?: string;
}
/**
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "citation".
 */
export interface Citation {
  /**
   * The citation in one line.
   */
  ref: string;
  kind: string;
  class: CitationClass;
  /**
   * Why a citation is testimony.
   */
  reason?: string;
  /**
   * The repository the citation names, when it is not the project's.
   */
  repo?: string;
  /**
   * The quoted words of a web or person citation.
   */
  quote?: string;
  /**
   * Present where the fact is shown to the group and the person who said the words did not release them (`left_out`, and no `quote`), or shortened them before releasing them: what is here is all the group reads.
   */
  quote_cut?: "left_out" | "shortened";
  /**
   * When a person said it or an observation was made.
   */
  at?: string;
}
/**
 * A note on a task. Notes are only ever added.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "taskNote".
 */
export interface TaskNote {
  kind: "note" | "handoff";
  text: string;
  author: string;
  /**
   * The client it was done from, for example claude-code.
   */
  client?: string;
  /**
   * ISO 8601, UTC.
   */
  at: string;
}
/**
 * One step of a task's life, read back from the log.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "taskEvent".
 */
export interface TaskEvent {
  event: "published" | "claimed" | "released" | "handed_off" | "done";
  by: string;
  /**
   * The client it was done from, for example claude-code.
   */
  client?: string;
  /**
   * The display id of the session it happened in.
   */
  session?: string;
  /**
   * ISO 8601, UTC.
   */
  at: string;
  /**
   * On a claim: the lease before it had lapsed, or was taken over.
   */
  after?: "lapsed" | "take_over";
}
/**
 * `GET /api/facts` query.
 */
export interface FactListParams {
  /**
   * Only this project's facts, by its canonical key.
   */
  project?: string;
  /**
   * A search: needs `project`. Without it the list is newest first.
   */
  q?: string;
  /**
   * `next` of the page before.
   */
  cursor?: string;
  /**
   * The most facts on a page.
   */
  limit: number;
}
/**
 * `GET /api/tasks` query.
 */
export interface TaskListParams {
  /**
   * Only this project's tasks, by its canonical key.
   */
  project?: string;
  /**
   * Only tasks in this state, as `search_tasks` takes it. Without it, every task that is not done.
   */
  status?: "open" | "claimed" | "handed_off" | "done";
  /**
   * The most tasks to return.
   */
  limit: number;
}
/**
 * `GET /api/activity` query.
 */
export interface ActivityParams {
  /**
   * How far back to count, in days.
   */
  days: number;
  /**
   * How many of the days' sessions `recent` lists, newest first; 20 when not given.
   */
  limit?: number;
}
/**
 * `GET /api/notes` query.
 */
export interface NoteListParams {
  /**
   * How many notes to list, newest first; 20 when not given.
   */
  limit?: number;
}
/**
 * `GET /api/export` query. The answer is one Markdown document, sent as a download.
 */
export interface ExportParams {
  /**
   * Only this project; every project when left out.
   */
  project?: string;
}
/**
 * `GET /api/host-proof` query.
 */
export interface HostProofParams {
  /**
   * Random bytes the asker made up for this one question, in hex.
   */
  challenge: string;
}
/**
 * `POST /api/projects`: a named project of the person's own, `me/<slug>`; or, with `group`, a project of a group they are in, `<owner>/<slug>`, whose owner part the server makes from the group's name the first time and keeps.
 */
export interface NewProjectRequest {
  /**
   * Lower-case letters, digits and hyphens, starting with a letter or a digit. It never changes.
   */
  slug: string;
  /**
   * The display name.
   */
  name?: string;
  /**
   * The name of a group the person is in, which then owns the project: its people name it and see that it exists, and nobody else does.
   */
  group?: string;
  /**
   * One line on the work, for a group's project: what the people who see it are told it is for. A single line, with no secret in it.
   */
  about?: string;
  /**
   * Said by the form for a group's project: everybody in the group sees the name and the line, so a phone number or an e-mail address typed there is meant. Without it a contact in either is refused.
   */
  shown_to_group?: boolean;
  /**
   * The short name of the group in its projects' keys, for the group's first project, when its name has no letters or digits of the Latin alphabet to make one from. Ignored once the group has a project.
   */
  owner?: string;
}
/**
 * `POST /api/hooks/claude-code`: what Claude Code hands one of its hooks, sent on as it came. Only what the server reads is named here: the harness sends more, and adds to it between versions.
 */
export interface ClaudeCodeHook {
  /**
   * The event. The server acts on `SessionStart`, `PreToolUse`, `UserPromptSubmit`, `Stop` and `SessionEnd`, and answers any other with nothing.
   */
  hook_event_name: string;
  /**
   * Claude Code's own id of the conversation.
   */
  session_id: string;
  /**
   * `PreToolUse`: the id of the tool call about to be made, which the call itself then carries.
   */
  tool_use_id?: string;
  /**
   * `Stop`: the agent's last message. It is scanned like any write, kept private to the person, and its beginning is what is kept.
   */
  last_assistant_message?: string;
  /**
   * `UserPromptSubmit`: what the person asked. The plugin sends this event only where the person turned on sending each turn; the server keeps the text, scanned and cut, only for a language model that reads the person's sessions, and deletes it once read.
   */
  prompt?: string;
}
/**
 * `POST /api/projects/choice`: the person's choice for one project. Only a signed-in browser makes it.
 */
export interface ProjectChoiceRequest {
  /**
   * The project, as a tool call names it.
   */
  project: string;
  /**
   * `shared` shows what the person publishes there that others can check, and their tasks, to the group named, `everyone` if none is; `private` keeps all of it theirs and takes back what they shared.
   */
  treatment: "private" | "shared";
  /**
   * With `shared`: the group of the person's to share with. Left out, `everyone`. A project shared with a group is made private before it is shared with another.
   */
  group?: string;
}
/**
 * `POST /api/team/join/look` and `POST /api/team/join`: the invitation the Join page showed, by the secret in its link, and for the second the name the person gives in the team.
 */
export interface JoinRequest {
  /**
   * The secret of the invitation's link.
   */
  invitation: string;
  /**
   * What the person is called in the team; only the second route takes it.
   */
  name?: string;
}
/**
 * `POST /api/groups`: makes a group of the organization's people. Only the organization's administrator makes one.
 */
export interface GroupNamed {
  /**
   * What the group is called wherever a person reads who a project is shared with. Not `everyone`, which every organization has.
   */
  name: string;
}
/**
 * `POST /api/name`: what the person is called to the others of their organization, beside what they share. Not `you`, which is what nobody has chosen, and not a name another person of the organization has.
 */
export interface PersonName {
  name: string;
}
/**
 * `POST /api/reading`: turn the reading of the person's sessions on or off, for themselves only.
 */
export interface ReadingSet {
  on: boolean;
}
/**
 * `POST /api/billing/checkout`: the plan to buy, and for a plan of seats how many. The card is given on the payment provider's own page, which the answer's address opens.
 */
export interface CheckoutRequest {
  /**
   * Personal is for the person; Team is for their organization, bought by its administrator.
   */
  plan: "personal" | "team";
  /**
   * For Team, the seats to buy: the plan's fewest or more. Left out for Personal.
   */
  seats?: number;
}
/**
 * `POST /api/billing/portal`: which subscription to manage, for a person who has two. Without it, the one the Plan page shows first.
 */
export interface PortalRequest {
  held_by?: "person" | "organization";
}
/**
 * `POST /api/billing/stop-paying`: which team's plan the person's card stops paying for.
 */
export interface StopPayingRequest {
  team: string;
}
/**
 * `POST /api/join-links`: the name the person is to give first if they have none yet. Without one, a person who has none is asked for it.
 */
export interface JoinLinkRequest {
  /**
   * What the administrator's teammates are to see beside what they share.
   */
  name?: string;
}
/**
 * `POST /api/groups/:name/members`: adds a person of the organization to a group.
 */
export interface GroupMember {
  /**
   * The person's id, as the group list gives it.
   */
  person: string;
}
/**
 * `POST /api/administrator`: hands the organization to another of its people, who is its administrator from then on, and the caller is not. Answered with `GroupList`.
 */
export interface AdministratorHandover {
  /**
   * The person's id, as the group list gives it.
   */
  person: string;
}
/**
 * `POST /sign-in`: signs a browser in to the dashboard with the person's own key. A harness's token is refused here.
 */
export interface SignInRequest {
  key: string;
}
/**
 * `POST /api/people`: adds a person with a token for their harness and a key for themselves, or, with `another`, issues one more credential to a person who is there.
 */
export interface InviteRequest {
  /**
   * The person's name, as others see it beside what they share.
   */
  name: string;
  /**
   * For a person who is already there: the one credential to issue, a harness token or a dashboard key. Without it a name that is taken is refused.
   */
  another?: "agent" | "person";
  /**
   * What the credential is for, for example the machine it goes on.
   */
  label?: string;
  /**
   * The name of whoever runs the server, as others will see it: needed once, before the first person is added.
   */
  operator_name?: string;
}
/**
 * `POST /api/facts/:id/correct`: the person's own words for their fact, which replace its claim and detail.
 */
export interface FactCorrection {
  claim: string;
  /**
   * Left out, the fact's detail stays; null takes it away.
   */
  detail?: string | null;
}
/**
 * `POST /api/facts/:id/show`: the person has read what the fact page offered to show, and says to show it. Only a signed-in browser sends it.
 */
export interface FactShowing {
  /**
   * The `token` of the page's `showing`.
   */
  token: string;
  /**
   * The quotes of theirs that the person releases: a quote not named is not read by the group, and stays in the person's own copy.
   *
   * Items: A quote of theirs the person releases to the group: `words` is where its fact is in the page's `said` (0) and `merged` (1 and on), `citation` its place among that fact's citations. Without `quote` it is read as they said it; with a text, only those stretches of the words, each as the person said it, with `…` between them.
   */
  quotes?: {
    words: number;
    citation: number;
    quote?: string;
  }[];
}
/**
 * `POST /api/facts/show`: the person has read the words of each fact the list offered to show, and shows them in one act. Only a signed-in browser sends it.
 */
export interface FactsShowing {
  facts: {
    id: string;
    /**
     * The `token` of that fact's `showing`.
     */
    token: string;
    /**
     * Items: A quote of theirs the person releases to the group: `words` is where its fact is in the page's `said` (0) and `merged` (1 and on), `citation` its place among that fact's citations. Without `quote` it is read as they said it; with a text, only those stretches of the words, each as the person said it, with `…` between them.
     */
    quotes?: {
      words: number;
      citation: number;
      quote?: string;
    }[];
  }[];
}
/**
 * `POST /api/facts/:id/wish`: the person says whether every session of theirs is told the fact's words at its start. Only a signed-in browser sends it.
 */
export interface FactWishing {
  on: boolean;
}
/**
 * `POST /api/facts/:id/confirm`: the person has checked the fact.
 */
export interface FactConfirmation {
  /**
   * What they checked it against.
   */
  checked?: string;
}
/**
 * `POST /api/projects/join`: one of the person's projects joined into another. Only a signed-in browser makes it, and it cannot be undone.
 */
export interface ProjectJoin {
  /**
   * The person's project that becomes their other name for `into`, by its canonical key.
   */
  from: string;
  /**
   * The project it joins, as a tool call names it; a key nothing has used yet is fine.
   */
  into: string;
}
/**
 * `GET /api/projects/contents` query and `DELETE /api/projects` body: one of the person's projects, by its canonical key.
 */
export interface ProjectNamed {
  project: string;
}
/**
 * `POST /api/left-teams/forget`: deletes what the person wrote in a project of a team they have left: one fact, task or note (`kind` and `id`), or all of the project's.
 */
export interface LeftTeamForget {
  team: string;
  project: string;
  kind?: "fact" | "task" | "note";
  id?: string;
}
/**
 * `GET /api/export/mine` query: the whole of what the person wrote, as JSON (the default) or as a Markdown document.
 */
export interface ExportMineParams {
  format: "json" | "markdown";
}
/**
 * `DELETE /api/account` body: the words `delete my account`, typed to confirm.
 */
export interface AccountDeletion {
  /**
   * The words typed. They are the same for everyone: a person who has no name yet has none to type.
   */
  confirm: string;
}
/**
 * `GET /api/session`: who is signed in. A 401 means nobody: the person runs `ukt ui` again.
 */
export interface DashboardSession {
  /**
   * Who is signed in, by the id the server knows them by: the same for the same person, whatever name they give. A page tells one person's sign-in from another's by it.
   */
  id: string;
  /**
   * The person's display name; null until they have given one.
   */
  person: string | null;
  /**
   * The value to send in the CSRF header.
   */
  csrf: string;
  /**
   * When the cookie stops working. ISO 8601, UTC.
   */
  expires_at: string;
}
/**
 * `GET /api/host-proof`: proof that the server holds the secret of the host it runs on, without showing it.
 */
export interface HostProof {
  /**
   * HMAC-SHA-256 of the challenge under the host's secret, in hex.
   */
  proof: string;
}
/**
 * `POST /api/sign-in-codes`: a code that signs a browser in once, within a few minutes.
 */
export interface SignInCode {
  code: string;
  /**
   * The link to open: the server's own URL, the sign-in path and the code.
   */
  url: string;
  /**
   * ISO 8601, UTC.
   */
  expires_at: string;
}
/**
 * `GET /api/capabilities`: what this server is and what it can do.
 */
export interface CapabilityDescriptor {
  /**
   * `community` for the open server; an overlay names its own.
   */
  edition: string;
  contract_version: string;
  /**
   * The MCP protocol revisions `/mcp` answers, oldest first.
   */
  mcp_revisions: string[];
  features: {
    /**
     * Whether an embedding model is installed, so search has its vector pass.
     */
    vector: boolean;
    /**
     * Whether tasks are served.
     */
    tasks: boolean;
    /**
     * Whether the first result of a session carries a brief.
     */
    brief: boolean;
    /**
     * Whether a harness's hook can leave a session's note (`POST /api/hooks/claude-code`).
     */
    closing_note: boolean;
    /**
     * Whether plans are bought here: the Plan page and `/api/billing`.
     */
    billing: boolean;
    /**
     * Whether the server counts a person's day and holds them to limits, so that the dashboard shows what they have used: `/api/usage`.
     */
    usage: boolean;
    /**
     * Whether each person can turn the model's reading of their sessions off for themselves, on the dashboard: `/api/reading`.
     */
    reading: boolean;
    /**
     * The follow-up jobs this server runs.
     */
    jobs: string[];
  };
  /**
   * Who may run a job's model step; empty means rules only.
   */
  model_runners: string[];
  /**
   * The tools `tools/list` returns.
   */
  tools: string[];
  /**
   * The commands `prompts/list` returns.
   */
  prompts: string[];
  /**
   * What is incomplete, for example `no_model`.
   */
  degraded: string[];
  /**
   * The words the dashboard says to a person about how to get in and where the token is, which an edition gives once. A word in backticks is shown as code. An edition has one of two sets: where a person is given a token for their harness, or where their harness signs in itself and there is none to paste.
   */
  dashboard:
    | {
        /**
         * How a person is added to the organization, said after what is true of someone who is alone.
         */
        add_person: string;
        /**
         * The paragraphs of the sign-in page, each a way in.
         */
        sign_in: string[];
        /**
         * Whether the sign-in page asks for a dashboard key.
         */
        key_form: boolean;
        /**
         * The line that puts the token in the variable the Connect page's shell lines read, typed on the server's host.
         */
        token_command: string;
        /**
         * What the Connect page says of the token in the row that names it, where the token is read from and where to find it.
         */
        token_row: string;
        /**
         * The line before the shell lines that set the token, on the server's host.
         */
        shell_intro: string;
        /**
         * The line after them, for another machine.
         */
        shell_elsewhere: string;
        /**
         * Said of a harness that keeps the token it was added with, with `{harness}` for its name and `{remove}` for the command that removes the server from it.
         */
        token_change: string;
      }
    | {
        /**
         * How a person is added to the organization, said after what is true of someone who is alone.
         */
        add_person: string;
        /**
         * The paragraphs of the sign-in page, each a way in.
         */
        sign_in: string[];
        /**
         * The sign-in page asks for no dashboard key.
         */
        key_form: false;
        /**
         * What the Connect page says in the row that names the token: why there is none to paste.
         */
        no_token: string;
      };
  /**
   * Where a browser begins to sign in, on an edition that signs people in itself: the sign-in page's button goes there, with `?next=` the page to come back to.
   */
  login_path?: string;
  /**
   * The address a person writes to the people who run this server, to say that something is wrong, where the server has one. The dashboard shows it on every page.
   */
  contact?: string;
  /**
   * What the dashboard says of a person's data, which an edition gives once.
   */
  data: {
    /**
     * Whether a person can delete their own account here (`DELETE /api/account`).
     */
    delete_account: boolean;
    /**
     * Whether a person can leave a group here (`POST /api/team/leave`), which the groups line of what is kept says.
     */
    leave_group: boolean;
    /**
     * What this edition says of its backups, and what a deletion does not reach in them.
     */
    backups: string;
    /**
     * What only this edition keeps of a person, each kind of record and how long, beside the lines every server says (counts of use and payment records, for the hosted service). Absent where it keeps nothing more.
     */
    also_kept?: {
      what: string;
      kept: string;
    }[];
  };
}
/**
 * `GET /api/connect`: everything the Connect page shows.
 */
export interface ConnectInfo {
  /**
   * The MCP endpoint, for example `http://127.0.0.1:7410/mcp`.
   */
  mcp_url: string;
  /**
   * The name the server is added under: `uketsugi`.
   */
  server_name: string;
  /**
   * Whether a harness added by someone asking from where this request came must send a token. False for a server that only its own machine reaches and that has one person, asked from that machine; the harness lines are then those without a token.
   */
  needs_token: boolean;
  /**
   * The environment variable that holds the token. The token itself is never returned. Absent where the edition's harnesses sign in themselves.
   */
  token_env?: string;
  /**
   * The line that puts the token in that variable, typed in a shell on the server's host: `export UKT_TOKEN="$(ukt token)"`. Absent where the edition's harnesses sign in themselves.
   */
  token_command?: string;
  commands: {
    setup: ConnectCommand;
    activate: ConnectCommand;
  };
  /**
   * The block as it stands in an instruction file, fence lines included: shown for reference.
   */
  block: string;
  harnesses: ConnectHarness[];
}
/**
 * One of the two commands the server offers as MCP prompts.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "connectCommand".
 */
export interface ConnectCommand {
  /**
   * The prompt's name: `setup` or `activate`.
   */
  name: string;
  description: string;
}
/**
 * How one harness is connected, as text the person copies.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "connectHarness".
 */
export interface ConnectHarness {
  /**
   * A stable key, for example `claude-code`.
   */
  id: string;
  /**
   * The harness's name as the page shows it.
   */
  name: string;
  /**
   * The harness's plugin, where it has one and the person asking can install it from here. With most, nobody runs set-up or places the block; where `only` is present, the plugin does neither.
   */
  plugin?: {
    /**
     * The shell lines that install it, the token read from the variable `token_env` names where `needs_token` says one is sent.
     */
    install: string;
    /**
     * The shell command that takes it out again; where the person signs in to the plugin's server, it signs them out first.
     */
    remove: string;
    /**
     * The shell command that brings an installed plugin up to date. An installed plugin does not update itself.
     */
    update?: string;
    /**
     * Said in two short sentences before the lines are pasted, where the plugin brings a server of the same name: do you already have one, then take it out first. It asks the new nothing.
     */
    replaces?: string;
    /**
     * The shell line that takes out an earlier one however it came, so that the plugin's is the one the harness has. It says not found of what was never there.
     */
    take_out?: string;
    /**
     * Said after the lines: what the harness answers to a paste made without taking the earlier one out, and what to do.
     */
    if_stuck?: string;
    /**
     * Present where the person is asked whether they want the plugin: by set-up at the terminal and by the `setup` prompt. The page shows `about` before the lines.
     */
    offer?: {
      /**
       * What the plugin does and what it sends, which the person is told before they are asked.
       */
      about: string;
      /**
       * The shell command that lists the harness's plugins.
       */
      list: string;
      /**
       * What the plugin is called in that list, once it is installed.
       */
      listed_as: string;
    };
    /**
     * Whether the plugin also adds the server to the harness: `add` is then for someone who goes without the plugin.
     */
    adds_server: boolean;
    /**
     * Said where the plugin adds neither the server nor the block: what it does and what it asks of the person, after the steps that add the server and put the block in place.
     */
    only?: string;
    /**
     * Said where the plugin puts the block in place and does more: what it sends, and when, after the plugin's lines.
     */
    sends?: string;
  };
  /**
   * What adds the server to the harness: a shell command, the URL itself, or the text to put in a file. It carries the token where `needs_token` is true.
   */
  add: string;
  /**
   * What kind of text `add` is.
   */
  add_kind: "command" | "url" | "file";
  /**
   * For `file`: the sentence that says which file `add` goes in and where in it, ending in a colon, after which `add` follows, such as `In ~/.cursor/mcp.json, under "mcpServers", add:`.
   */
  add_where?: string;
  /**
   * For `command`: what takes the server out of the harness again. A harness keeps the token it was added with, so this comes before adding it with another.
   */
  remove?: string;
  /**
   * What the person types to run set-up, as the harness names a server's prompts when the server is added by its address alone; absent where the harness offers no server commands.
   */
  setup?: string;
  /**
   * What the person types to use memory in one session without set-up, as `setup` is typed; absent where the harness offers no server commands.
   */
  activate?: string;
  /**
   * The user-level instruction file set-up writes the block to, as the place it usually is; absent where the server cannot know it.
   */
  instruction_file?: string;
  /**
   * A shell command that prints that file's path on the person's machine, for a harness whose file is not always in the usual place. The set-up command has the agent run it.
   */
  instruction_file_command?: string;
  /**
   * One line on anything this harness does differently that the person needs while they connect.
   */
  note?: string;
  /**
   * Where the harness takes a setting that allows this server's tools beforehand, so that nobody is asked and a run with nobody at the terminal can use them. No line of ours edits the settings file.
   */
  approve?: {
    /**
     * A whole command that allows them for that one run and touches no file.
     */
    once: string;
    /**
     * Where the setting goes, for a person to write with their own editor, and what to do where the file already has the heading or the setting.
     */
    file: string;
    /**
     * The text to write in that file.
     */
    setting: string;
    /**
     * What the setting allows: this server's tools and nothing else.
     */
    says: string;
    /**
     * What the command allows, as it is: where it allows more than this server's tools, it says what.
     */
    once_says: string;
  };
  /**
   * What most people never need, such as a way of running the harness few use: the page keeps it behind a heading of its own.
   */
  more?: string;
  /**
   * Only where the server's people sign in from their harness: what the person does once the server is added, or that nobody has tried it from this harness.
   */
  sign_in?: string;
  /**
   * How this row is known: run on a named version of the harness, a dated documentation page, or not established. Left out where nothing is known of it as this server is used.
   */
  known?: string;
}
/**
 * `GET /api/facts`.
 */
export interface FactPage {
  facts: ApiFact[];
  /**
   * The cursor of the next page; null on the last one. A search has one page.
   */
  next: string | null;
  /**
   * For a search: how many facts matched.
   */
  matched?: number;
}
/**
 * A fact as the dashboard shows it. A redacted fact is a stub: its text is null.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "apiFact".
 */
export interface ApiFact {
  id: string;
  project: string;
  audience: Audience;
  /**
   * The group it is shared with, when one other than `everyone`.
   */
  group?: string;
  claim: string | null;
  detail: string | null;
  question: string | null;
  citations: Citation[];
  status: Status;
  flags: FlagKind[];
  trust: Trust;
  /**
   * Who wrote it: `you` for the reader's own, otherwise the person's name.
   */
  author: string;
  /**
   * Whether the reader wrote it: only its author can redact a fact.
   */
  own: boolean;
  /**
   * Whether the reader's check would be accepted and would confirm the fact: the server's own rule, so that a button is there exactly when pressing it works.
   */
  can_confirm: boolean;
  /**
   * Why a fact that waits for a check is not the reader's to confirm, from the rule that decided it: `own` where their own agent published it, `private_project` where they keep its project private. Absent where `can_confirm` is true or the fact does not wait for a check.
   */
  cannot_confirm?: "own" | "private_project";
  /**
   * Whether the reader may correct its words: the server's own rule.
   */
  can_correct: boolean;
  /**
   * Present where the fact is the reader's own in a group they were taken out of: the group's name. It is read-only, and goes with the project's delete.
   */
  left_group?: string;
  redacted: boolean;
  /**
   * ISO 8601, UTC.
   */
  created_at: string;
  /**
   * ISO 8601, UTC.
   */
  updated_at: string;
  /**
   * The newest confirmation, if any.
   */
  confirmed_at: string | null;
  /**
   * The live fact at the head of the chain, when this one is superseded.
   */
  superseded_by: string | null;
  /**
   * The display id of the session a model wrote the fact from; null for a fact an agent published.
   */
  from_session: string | null;
  /**
   * The names of the files the fact was worked out from and how many they were, as its author's agent gave them. Only for the author; absent where the agent did not say.
   */
  rests_on?: string;
}
/**
 * `GET /api/facts/:id`.
 */
export interface FactDetail {
  fact: ApiFact;
  confirmations: ApiConfirmation[];
  /**
   * Newest first.
   */
  history: FactHistoryEntry[];
  /**
   * Present for the reader's own fact that only they see, while nothing has replaced it and other people are on the server.
   */
  private_because?:
    "project" | "model_unchecked" | "no_source" | "cites_private" | "merged_word" | "has_contact";
  showing?: Showing;
  /**
   * Present for the reader's own live fact that rests on their word alone: whether every session of theirs is told its words at its start. A switch on the page sets it.
   */
  wish?: {
    on: boolean;
  };
}
/**
 * One person's check of a fact.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "apiConfirmation".
 */
export interface ApiConfirmation {
  person: string;
  /**
   * The check is the fact's author's own: it refreshes the fact and does not confirm it, which takes another person's.
   */
  by_author: boolean;
  /**
   * ISO 8601, UTC.
   */
  at: string;
  checked: string | null;
  source_version: string | null;
}
/**
 * One thing that happened to a fact, from the event log: kinds and ids, never text.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "factHistoryEntry".
 */
export interface FactHistoryEntry {
  /**
   * For example `FactPublished`, `FactRewritten`, `FactConfirmed`, `FlagRaised`.
   */
  kind: string;
  /**
   * Who did it: a person's display name, or a job's name.
   */
  actor: string;
  /**
   * ISO 8601, UTC.
   */
  at: string;
}
/**
 * Present for the reader's own live fact in a project they share, when they may show it, or words of theirs in it, to the group, or have done and may take it back.
 */
export interface Showing {
  state: "offer" | "shown";
  kind: "fact" | "words";
  /**
   * Who the project is shared with, as the page says it: `everyone in your organization`, or the group's name.
   */
  group: string;
  /**
   * Names the exact words below and the group they are shown to. It is sent back with the answer: when either is not the same any more, nothing is shown.
   */
  token: string;
  said: ShownWords;
  /**
   * ISO 8601, UTC. Present once they have shown it: when they agreed, to the group named in `group`.
   */
  shown_at?: string;
  /**
   * Duplicates merged into the fact that rest on the person's word and would be shown with it.
   */
  merged: ShownWords[];
  /**
   * True where the fact, or one it replaced, holds a phone number or an e-mail address: showing it is also showing that, and the page says so whatever else holds the fact back.
   */
  holds_contact?: boolean;
  /**
   * The quotes of theirs, by the place `quotes` of a show names, that the group reads now.
   */
  released: {
    words: number;
    citation: number;
  }[];
  /**
   * Which of the person's quotes in `said` and `merged` the group reads: `none` where there are no quotes, `withheld` where they have released none of them, `partly` or `shown`. A quote is released by the person, one by one, when they show the fact or later.
   */
  words: "none" | "withheld" | "partly" | "shown";
}
/**
 * Everything a fact says that its readers read, with the quotes of a person's words in it as they would read them.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "shownWords".
 */
export interface ShownWords {
  claim: string;
  detail: string | null;
  question: string | null;
  citations: Citation[];
}
/**
 * `POST /api/facts/:id/redact`: the fact is now a stub and agents stop receiving it.
 */
export interface RedactResult {
  id: string;
  redacted: true;
}
/**
 * `GET /api/tasks`: the tasks the person can see, in the order `search_tasks` lists them to an agent.
 */
export interface TaskPage {
  tasks: ApiTask[];
  /**
   * How many tasks matched; `tasks` holds the first of them.
   */
  matched: number;
}
/**
 * `GET /api/tasks/:id`: one task with its description, every note and its history.
 */
export interface TaskDetail {
  task: ApiTask;
  /**
   * Oldest first.
   */
  notes: TaskNote[];
  /**
   * Who published, claimed, released and finished it, oldest first, as far as the logs the person may see hold it.
   */
  history: TaskEvent[];
}
/**
 * `GET /api/rulings`: the newest rulings first, at most 50.
 */
export interface RulingList {
  rulings: ApiRuling[];
}
/**
 * One decision a person or a job made about a fact: codes and ids, never text.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "apiRuling".
 */
export interface ApiRuling {
  id: string;
  /**
   * For example `merge_duplicate`, or `revert` for the ruling that undid another.
   */
  decision: string;
  /**
   * The fact the ruling is about.
   */
  fact: string;
  /**
   * Who decided: a person's display name, or a job's name.
   */
  actor: string;
  /**
   * Who ran the job's step, `rules` where no model did; absent for a person.
   */
  runner?: string;
  /**
   * Reason codes.
   */
  reasons: string[];
  /**
   * ISO 8601, UTC.
   */
  at: string;
  /**
   * The ruling that undid this one, if one did.
   */
  reverted_by: string | null;
  /**
   * Whether `POST /api/rulings/:id/revert` would undo it.
   */
  revertible: boolean;
}
/**
 * `POST /api/rulings/:id/revert`. `reverted` is false when the ruling had been reverted already.
 */
export interface RevertResult {
  id: string;
  reverted: boolean;
}
/**
 * `GET /api/activity`.
 */
export interface ActivityReport {
  /**
   * The start of the counted period. ISO 8601, UTC.
   */
  since: string;
  clients: ActivityClient[];
  /**
   * The person's own sessions that made a call in the days asked for, and those whose reading by the model waits or failed, however old: newest first, at most `limit`. `recent_total` is how many there are in all.
   */
  recent: ActivitySession[];
  /**
   * How many sessions `recent` is chosen from: all of them, with no `limit`. `clients` counts only those of the days asked for.
   */
  recent_total: number;
  /**
   * How many sessions whose reading by the model waits or failed are not among `recent`, because it holds only the newest `limit`: whatever those newest are.
   */
  waiting_not_listed: number;
}
/**
 * What the sessions of one client name and version did.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "activityClient".
 */
export interface ActivityClient {
  client: string;
  version: string | null;
  sessions: number;
  /**
   * Sessions that searched at least once.
   */
  searched: number;
  /**
   * Sessions that published at least once.
   */
  published: number;
  /**
   * Sessions that had a call refused for a missing or malformed project.
   */
  refused: number;
}
/**
 * One inferred session of the person, for "recent sessions".
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "activitySession".
 */
export interface ActivitySession {
  /**
   * The display id results show, for example `s-7f2c`: the last four characters of `id`, which two sessions of one person can share.
   */
  session: string;
  /**
   * The session's whole id: what a request about this one session names.
   */
  id: string;
  client: string;
  version: string | null;
  /**
   * Null for a session of calls refused for a missing project.
   */
  project: string | null;
  /**
   * ISO 8601, UTC.
   */
  first_call_at: string;
  /**
   * ISO 8601, UTC.
   */
  last_call_at: string;
  last_search_at: string | null;
  last_publish_at: string | null;
  refused_calls: number;
  /**
   * What the model step did with the session; null when it never had anything of the session to read and nothing failed.
   */
  digest: {
    /**
     * When a model last finished reading the session; null while it has not. ISO 8601, UTC.
     */
    at: string | null;
    /**
     * The tokens every model call about the session took in, added up.
     */
    input_tokens: number;
    output_tokens: number;
    /**
     * The last reading of the session that failed and has not been followed by one that finished; absent or null when there is none.
     */
    failure?: {
      /**
       * When it failed. ISO 8601, UTC.
       */
      at: string;
      /**
       * The provider's own words, cut short and without any key.
       */
      reason: string;
    } | null;
    /**
     * In words, why what the session left has not been read yet, when a limit on what the model may spend in a day held it back; absent or null when no limit has.
     */
    waiting?: string | null;
  } | null;
  /**
   * What the session left as its note, kept private to the person; null when it left none or it was removed.
   */
  note: {
    text: string;
    /**
     * Whether it was the session's last word.
     */
    final: boolean;
    /**
     * ISO 8601, UTC.
     */
    at: string;
  } | null;
}
/**
 * `GET /api/projects`.
 */
export interface ProjectList {
  projects: ApiProject[];
  /**
   * Whether this server has other people, so that a project can be shared with them.
   */
  sharing: boolean;
  /**
   * For each group of the person's but `everyone`: the first part of the key its next project will have (the one its projects already have, or the one the first will be given), null where its name has nothing to make one from and the person gives it.
   */
  owners?: {
    group: string;
    owner: string | null;
  }[];
}
/**
 * A project the person works in, as the dashboard lists it.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "apiProject".
 */
export interface ApiProject {
  /**
   * `host/owner/name` for a repository; `<owner>/<slug>` for a named project; `file://<machine>/<path>` for a folder with no origin.
   */
  key: string;
  kind: "repository" | "named" | "path";
  /**
   * A named project's display name; for a group's project, the group's name for it.
   */
  name: string | null;
  /**
   * The person's other names for it: keys they joined into it, which a call still carrying one lands here.
   */
  names: string[];
  /**
   * How many live facts it holds that the person can see.
   */
  facts: number;
  /**
   * How the person treats it: `shared` shows what they publish there that others can check to everyone on the server.
   */
  treatment: "private" | "shared";
  /**
   * False while the person has made no choice: the project is private until they do.
   */
  chosen: boolean;
  /**
   * The group it is shared with, when one other than `everyone`.
   */
  group?: string;
  /**
   * The group that owns the project, for one made for a group: only its people see that it exists, and it can be shared with that group alone.
   */
  owned_by?: string;
  /**
   * One line on the work, for a group's project.
   */
  about?: string;
  /**
   * The group the person is no longer in, for a group's project that holds what they wrote: it is listed so that they can see, export and delete it, and `facts` counts what they wrote there.
   */
  left_group?: string;
}
/**
 * `GET /api/groups`: the groups the person is in, and for the organization's administrator every group and every person.
 */
export interface GroupList {
  groups: ApiGroup[];
  /**
   * The organization's people, for the administrator to add to a group; empty for anyone else.
   */
  people: ApiMember[];
  /**
   * Whether the person is the organization's administrator, who makes groups, says who is in them and can hand the organization to another person.
   */
  administrator: boolean;
  /**
   * The person's own id, as `people` gives it.
   */
  you: string;
}
/**
 * A group and who is in it.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "apiGroup".
 */
export interface ApiGroup {
  name: string;
  /**
   * Whether the person is in it, and so may share a project with it.
   */
  mine: boolean;
  members: ApiMember[];
  /**
   * Who the administrator put in the group after it was made, by whom and when, oldest first, for the people already in it to read: the administrator can add themselves to any group and read what is shared there. Absent where nobody was.
   */
  additions?: {
    person: ApiMember;
    by: ApiMember;
    at: string;
  }[];
}
/**
 * A person of the organization, as a group lists them.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "apiMember".
 */
export interface ApiMember {
  id: string;
  name: string;
}
/**
 * `POST /api/groups`, `POST /api/groups/:name/members` and `POST /api/groups/:name/members/:person/remove`: the group as it now stands.
 */
export interface GroupChanged {
  group: ApiGroup;
}
/**
 * `POST /api/billing/checkout` and `POST /api/billing/portal`: the payment provider's own page, for the browser to open. Nothing is bought or changed until the person does it there.
 */
export interface BillingLink {
  url: string;
}
/**
 * `GET /api/usage`, on a server that limits a day: what the person has used of the day's reads and writes and of what they may hold, and when the day's start again. The Plan page shows the same, with what the plan costs.
 */
export interface Usage {
  /**
   * Whose plan the day's reads and writes are counted against: a team's are its people's together.
   */
  held_by: "person" | "organization";
  limits: {
    /**
     * A day's.
     */
    reads: number;
    /**
     * A day's.
     */
    writes: number;
    /**
     * Facts and tasks one person may hold.
     */
    stored: number;
  };
  used: {
    reads_today: number;
    writes_today: number;
    stored: number;
  };
  /**
   * ISO 8601, UTC.
   */
  day_resets_at: string;
}
/**
 * `GET /api/reading` and `POST /api/reading`, on a server whose edition lets each person say whether its model reads their sessions: whether it does for this person, and what model it is.
 */
export interface Reading {
  /**
   * Whether the model reads this person's whole turns. Off, none of their turns is kept or read, whatever their plugin sends.
   */
  on: boolean;
  /**
   * The operator's model, by name.
   */
  model: string;
  /**
   * How many turns waiting for the model were deleted unread by this change; 0 on a read.
   */
  turns: number;
}
/**
 * `GET /api/billing`, on an edition that sells plans: what the person is on, what they have used of it today, what it costs and when it renews, what they may buy, and in plain words anything about a payment that went wrong.
 */
export interface BillingPage {
  plan: {
    id: "free" | "personal" | "team";
    name: string;
    /**
     * US cents a month, for each seat where the plan is per seat.
     */
    price_cents: number;
    per_seat: boolean;
    seats: number;
    /**
     * The fewest seats the plan bills.
     */
    min_seats: number;
    /**
     * Whose plan it is: the person's own or their organization's.
     */
    held_by: "person" | "organization";
    /**
     * The seats the plan goes to when the month ends, where a change of them is waiting for then (a cut set at the payment provider); absent or null where none is.
     */
    next_seats?: {
      seats: number;
      /**
       * ISO 8601, UTC.
       */
      at: string;
    } | null;
  };
  limits: {
    per_minute: number;
    /**
     * A day's, the organization's pooled where the plan is per seat.
     */
    reads: number;
    writes: number;
    /**
     * Facts and tasks one person may hold.
     */
    stored: number;
  };
  used: {
    this_minute: number;
    reads_today: number;
    writes_today: number;
    stored: number;
  };
  /**
   * ISO 8601, UTC.
   */
  day_resets_at: string;
  /**
   * How many people are in the person's organization now, for a team's administrator to read beside the seats the plan bills.
   */
  people: number;
  subscription: null | {
    /**
     * The plan's name.
     */
    name?: string;
    /**
     * What each month costs, as the payment provider charges this subscription: the price it was bought at, times its seats.
     */
    amount_cents: number;
    /**
     * When the next payment is taken; null once the plan is set to end.
     */
    renews_at: string | null;
    /**
     * When a plan that was cancelled ends; null otherwise.
     */
    ends_at: string | null;
    /**
     * Whether the last payment did not go through and is being tried again.
     */
    payment_failed: boolean;
    /**
     * Whose subscription it is: the person's own or their organization's.
     */
    held_by: "person" | "organization";
    /**
     * Whether this person opens the payment provider's page for it: the person's own plan, or their organization's if they administer it.
     */
    can_manage: boolean;
    /**
     * How a plan that was cancelled is taken up again before it ends, in words; null where it is not set to end or this person cannot.
     */
    resume?: string | null;
    /**
     * What became of a plan this service has ended and the payment provider has not yet confirmed as cancelled, so that it may still charge: that it has ended here, what is done with a payment taken meanwhile, and what to do if it stays so; null otherwise.
     */
    ended?: string | null;
  };
  other_subscription: null | {
    /**
     * The plan's name.
     */
    name?: string;
    /**
     * What each month costs, as the payment provider charges this subscription: the price it was bought at, times its seats.
     */
    amount_cents: number;
    /**
     * When the next payment is taken; null once the plan is set to end.
     */
    renews_at: string | null;
    /**
     * When a plan that was cancelled ends; null otherwise.
     */
    ends_at: string | null;
    /**
     * Whether the last payment did not go through and is being tried again.
     */
    payment_failed: boolean;
    /**
     * Whose subscription it is: the person's own or their organization's.
     */
    held_by: "person" | "organization";
    /**
     * Whether this person opens the payment provider's page for it: the person's own plan, or their organization's if they administer it.
     */
    can_manage: boolean;
    /**
     * How a plan that was cancelled is taken up again before it ends, in words; null where it is not set to end or this person cannot.
     */
    resume?: string | null;
    /**
     * What became of a plan this service has ended and the payment provider has not yet confirmed as cancelled, so that it may still charge: that it has ended here, what is done with a payment taken meanwhile, and what to do if it stays so; null otherwise.
     */
    ended?: string | null;
  };
  /**
   * What the administrator reads of whose card pays for the team's plan that was handed to them, and what they can do; null where the buyer is the administrator, the card was changed, or nothing of the kind stands.
   */
  card: string | null;
  /**
   * Whether the card that pays for the plan shown is the viewer's own; false where another person's card pays for a team plan handed to the viewer, or where that card was stopped and none has taken its place.
   */
  you_pay: boolean;
  /**
   * The teams' plans this person's card pays for and that they no longer administer, whether or not they are still in the team: one each, with what they can do about it.
   */
  paying: {
    /**
     * Which team, as the request that stops it names it.
     */
    team: string;
    /**
     * What the person calls it: the team of its administrator, named.
     */
    name: string;
    /**
     * Two short sentences, or what stands once the stop was asked for.
     */
    text: string;
    /**
     * What the person reads before they stop it, and cannot undo; null where there is nothing to stop.
     */
    confirm: string | null;
    can_stop: boolean;
  }[];
  /**
   * What the person reads before they hand their organization to somebody else, of what is theirs at the payment provider and what their card goes on paying, one paragraph to a line; null where nothing of theirs is there to say.
   */
  hand_over: string | null;
  /**
   * What the person reads before they delete their account, of each team that goes on without them whose plan their card pays for: one text each, empty where there is none.
   */
  leaving: string[];
  /**
   * What went wrong with a payment, or why a plan ended, and what the person can do, in words. Null when nothing did.
   */
  notice: string | null;
  /**
   * Said beside what the person has used when they hold as many facts and tasks as their plan allows: that no new one is saved until there is room, and what makes room. Absent while there is room.
   */
  full?: string;
  /**
   * Every plan, with what it costs and what it gives, so that a person sees them before buying and beside the one they are on.
   */
  plans: {
    id: "free" | "personal" | "team";
    name: string;
    /**
     * A month, for each seat where the plan is per seat.
     */
    price_cents: number;
    per_seat: boolean;
    min_seats: number;
    /**
     * What the plan lets a person do, one limit to a line, in the words a refusal uses.
     */
    limits: string[];
  }[];
  /**
   * Said once under the plans: what still works when what a person holds is full.
   */
  limits_note: string;
  /**
   * The bounds that hold on every plan and that ordinary use does not meet: one sentence that they exist and that a refusal names the one it met, and the list behind it.
   */
  guards: {
    says: string;
    bounds: string[];
  };
  /**
   * What is given back and what is not: a short sentence for beside a button, and the whole rule, said once.
   */
  refunds: {
    short: string;
    whole: string;
  };
  /**
   * The plans that can be bought here.
   */
  offers: {
    plan: "personal" | "team";
    name: string;
    /**
     * A month, for each seat where the plan is per seat.
     */
    price_cents: number;
    per_seat: boolean;
    min_seats: number;
    /**
     * Why this person cannot buy it now, in words; null where they can.
     */
    why_not: string | null;
    /**
     * What buying it ends of what the person pays for now, and what goes back to their card, in words; null or absent where it ends nothing.
     */
    ends?: string | null;
  }[];
}
/**
 * `POST /api/join-links`, where the server signs people in through a provider: what the administrator sends to the person they invite. The link is shown once and used once.
 */
export interface JoinLink {
  link: string;
  /**
   * ISO 8601, UTC.
   */
  expires_at: string;
  /**
   * Said to the administrator with the link where nobody can use it yet: the team has no free seat, or no plan with seats, and where to buy. Absent where somebody can.
   */
  note?: string;
}
/**
 * `POST /api/team/join`: the person is in the team, and this browser has a session there. `already` is true when they were in it before this press, as a second press of the button finds them.
 */
export interface JoinResult {
  already: boolean;
}
/**
 * `POST /api/team/join/look`: what the Join page shows of an invitation to the signed-in person, and changes nothing. `refusal` is the sentence that says why they cannot join, with what to do; `null` when they can.
 */
export interface JoinLook {
  /**
   * The administrator's name, whose team it is; null when the link's team is not there.
   */
  team: string | null;
  /**
   * How many people are in the team.
   */
  people: number;
  /**
   * The name the person is called by now; null while they have given none.
   */
  your_name: string | null;
  /**
   * How many facts of the organization the person is in now were written by people who have left it, and cannot be read after the join.
   */
  unreadable_facts: number;
  /**
   * What joining ends for the person, in a sentence they read before they press (the plan of their own that the team's covers, and what goes back to their card); null where it ends nothing.
   */
  ends: string | null;
  refusal: string | null;
}
/**
 * `POST /api/hooks/claude-code`: the hook's output, as Claude Code reads it. Empty for every event but `SessionStart`, and for `Stop` where the service has something to say to the person.
 */
export interface ClaudeCodeHookOutput {
  /**
   * What Claude Code prints under the agent's answer to the person, which the agent never sees: the service's own words, once on each day they are to be said.
   */
  systemMessage?: string;
  hookSpecificOutput?: {
    hookEventName: "SessionStart";
    /**
     * What the session starts from: the block, then the session's brief where the hook named the project.
     */
    additionalContext: string;
  };
}
/**
 * `POST /api/projects/choice`: the choice as it now stands, and what it moved.
 */
export interface ProjectChoice {
  project: string;
  treatment: "private" | "shared";
  /**
   * The group the fact is shared with, when it is shared with one other than `everyone`; `everyone` is not named.
   */
  group?: string;
  /**
   * How many of the person's facts and tasks changed hands: to everyone when shared, back to the person when private.
   */
  moved: {
    facts: number;
    tasks: number;
  };
}
/**
 * `GET /api/people`: everyone on the server, each with their credentials.
 */
export interface PeopleList {
  people: ApiPerson[];
}
/**
 * A person of the server with their credentials.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "apiPerson".
 */
export interface ApiPerson {
  id: string;
  /**
   * The name others see beside what the person shares.
   */
  name: string;
  /**
   * True for whoever runs the server, who cannot be removed.
   */
  operator?: boolean;
  tokens: ApiToken[];
}
/**
 * A person's credential as whoever runs the server lists it. The secret itself is never returned.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "apiToken".
 */
export interface ApiToken {
  /**
   * What `ukt revoke` takes.
   */
  id: string;
  /**
   * `agent`: a token a harness sends, for the tools and for reading. `person`: a key the person keeps to themselves, which signs them in to the dashboard and does nothing else.
   */
  kind: "agent" | "person";
  label: string;
  /**
   * ISO 8601, UTC.
   */
  created_at: string;
  /**
   * When a request last signed in with it, to the minute; null until one has.
   */
  last_used_at: string | null;
  /**
   * When it stopped working, if it has.
   */
  revoked_at: string | null;
}
/**
 * `POST /api/people`: what to hand to the person. Each secret is shown once.
 */
export interface Invitation {
  /**
   * The person's name.
   */
  person: string;
  /**
   * False when the person was there already.
   */
  added: boolean;
  /**
   * The credentials made by this call.
   */
  issued: {
    kind: "agent" | "person";
    /**
     * What `ukt revoke` takes.
     */
    id: string;
    label: string;
    /**
     * The token or the key itself.
     */
    secret: string;
  }[];
}
/**
 * `POST /api/people/:id/remove`.
 */
export interface PersonRemoved {
  id: string;
  name: string;
  /**
   * How many of their credentials were live and are ended.
   */
  credentials_ended: number;
}
/**
 * `POST /api/tokens/:id/revoke`.
 */
export interface TokenRevoked {
  id: string;
  /**
   * False when it was revoked already.
   */
  revoked: boolean;
}
/**
 * `POST /api/token/rotate`: the host's own harness token, replaced.
 */
export interface TokenReplaced {
  /**
   * The new token, shown once and never stored.
   */
  token: string;
  /**
   * How many of the host's tokens it ended.
   */
  revoked: number;
}
/**
 * `POST /api/model-check`: whether the language model this server was given answers, asked now with one small question.
 */
export interface ModelCheck {
  /**
   * The provider and model the server was started with; null when it was given none, and then nothing is asked.
   */
  model: string | null;
  answers: boolean;
  /**
   * Why it does not answer, in the provider's words. Absent when it does, or none is configured.
   */
  detail?: string;
  /**
   * What the question cost.
   */
  input_tokens: number;
  output_tokens: number;
  /**
   * What the server has spent on model calls in the last 24 hours, input and output together, this question not counted. Absent when none is configured.
   */
  used_tokens?: number;
  /**
   * The most the server may spend on model calls in 24 hours: readings of sessions wait once it is reached. Absent when none is configured.
   */
  budget_tokens?: number;
}
/**
 * `POST /api/facts/:id/correct`: whether the words changed, and what the scan took out of them.
 */
export interface FactCorrected {
  id: string;
  changed: boolean;
  redacted?: Redacted;
}
/**
 * `GET /api/facts/showable`: what is the person's alone in a project they share and could be shown to its group, each with the exact words that would be shown. A fact whose `look_first` is true is never chosen by a choice of all: it holds a phone number or an e-mail address, or a duplicate merged into it does.
 */
export interface ShowableList {
  /**
   * Who the project is shared with, as the page says it; null while it is private, when there is nothing to show.
   */
  group: string | null;
  facts: {
    id: string;
    showing: Showing1;
    /**
     * Why the group does not read it yet.
     */
    because: "no_source" | "merged_word" | "has_contact";
    /**
     * True where what it rests on is a file or a document only the person can open, not what they told.
     */
    on_file?: boolean;
    look_first: boolean;
  }[];
}
/**
 * What a person may do with a fact of theirs that rests on what they told their agent. `said` is the fact as the group would read it once shown, and `merged` the duplicates shown with it: the page asks about these and nothing else. `fact`: the whole fact is theirs alone, or is shared only because they showed it; `words`: the fact is shared by another source, and a quote of theirs in it is hidden or was shown by them. `state` is `offer` while they have not shown it, and `shown` once they have.
 *
 * This interface was referenced by `ContractTypes`'s JSON-Schema
 * via the `definition` "showing".
 */
export interface Showing1 {
  state: "offer" | "shown";
  kind: "fact" | "words";
  /**
   * Who the project is shared with, as the page says it: `everyone in your organization`, or the group's name.
   */
  group: string;
  /**
   * Names the exact words below and the group they are shown to. It is sent back with the answer: when either is not the same any more, nothing is shown.
   */
  token: string;
  said: ShownWords;
  /**
   * ISO 8601, UTC. Present once they have shown it: when they agreed, to the group named in `group`.
   */
  shown_at?: string;
  /**
   * Duplicates merged into the fact that rest on the person's word and would be shown with it.
   */
  merged: ShownWords[];
  /**
   * True where the fact, or one it replaced, holds a phone number or an e-mail address: showing it is also showing that, and the page says so whatever else holds the fact back.
   */
  holds_contact?: boolean;
  /**
   * The quotes of theirs, by the place `quotes` of a show names, that the group reads now.
   */
  released: {
    words: number;
    citation: number;
  }[];
  /**
   * Which of the person's quotes in `said` and `merged` the group reads: `none` where there are no quotes, `withheld` where they have released none of them, `partly` or `shown`. A quote is released by the person, one by one, when they show the fact or later.
   */
  words: "none" | "withheld" | "partly" | "shown";
}
/**
 * `POST /api/facts/show`: what was shown, and what was not and why. A fact that changed since the list was read is not shown.
 */
export interface FactsShown {
  shown: {
    id: string;
    shown: "fact" | "words";
  }[];
  not_shown: {
    id: string;
    /**
     * Why nothing of it was shown, in a sentence.
     */
    what: string;
  }[];
}
/**
 * `POST /api/facts/:id/show`: what is shown now, to the group the project is shared with.
 */
export interface FactShown {
  id: string;
  shown: "fact" | "words";
}
/**
 * `POST /api/facts/:id/wish`: whether every session of the person is told the fact's words now.
 */
export interface FactWished {
  id: string;
  wished: boolean;
}
/**
 * `GET /api/wishes`: what every session of the person is told at its start, newest first: their own facts that rest on their word alone and that they marked.
 */
export interface WishList {
  /**
   * The harnesses that have room for these words at the start of a session, by name. Any other, Codex and those the server does not know included, is told none.
   */
  told_by: string[];
  wishes: {
    id: string;
    claim: string;
    project: string;
    /**
     * ISO 8601, UTC: when the fact was last changed.
     */
    at: string;
  }[];
}
/**
 * `POST /api/facts/:id/take-back`: what the person showed is theirs alone again.
 */
export interface FactTakenBack {
  id: string;
  taken_back: "fact" | "words";
}
/**
 * `POST /api/facts/:id/confirm`: the fact's status now.
 */
export interface FactConfirmed {
  id: string;
  status: Status;
}
/**
 * `POST /api/tasks/:id/close`: the task is done; `changed` is false when it already was.
 */
export interface TaskClosed {
  id: string;
  changed: boolean;
}
/**
 * `DELETE /api/sessions/:session/note`: the session's note and its captured turns are gone.
 */
export interface NoteRemoved {
  session: string;
}
/**
 * `GET /api/notes`: the sessions of the person that hold a note, in every project, newest note first, the newest `limit` of them.
 */
export interface NoteList {
  notes: ActivitySession[];
  /**
   * How many notes the person has in all.
   */
  total: number;
  /**
   * How many turns of the person's sessions wait for a language model to read them.
   */
  turns: number;
}
/**
 * `DELETE /api/notes`: every note of the person's, and every turn waiting for the model, are gone; their facts and tasks are not touched.
 */
export interface NotesRemoved {
  /**
   * How many notes there were.
   */
  removed: number;
  /**
   * How many turns were waiting.
   */
  turns: number;
}
/**
 * `GET /api/projects/contents`: what deleting the project takes, and what of other people's stays.
 */
export interface ProjectContents {
  project: string;
  /**
   * The person's facts there: live, earlier wordings merged away and redacted stubs.
   */
  facts: number;
  /**
   * The tasks they published there that deleting takes.
   */
  tasks: number;
  /**
   * The tasks they published there that stay: in the project of a group they were taken out of, those that somebody else has claimed, written a note on or closed. Always 0 where they are in the group.
   */
  tasks_kept: number;
  /**
   * Their sessions there, each with its note.
   */
  sessions: number;
  /**
   * Other people's facts in the project, which stay. Counted among those the person can see.
   */
  others_facts: number;
  /**
   * Other people's tasks in the project, which stay.
   */
  others_tasks: number;
}
/**
 * `POST /api/projects/join`: what moved. `from` is now the person's other name for `into`.
 */
export interface ProjectJoined {
  from: string;
  /**
   * The canonical key of the project joined into.
   */
  into: string;
  /**
   * How many facts moved.
   */
  facts: number;
  /**
   * How many tasks moved.
   */
  tasks: number;
  /**
   * How many sessions moved.
   */
  sessions: number;
}
/**
 * `DELETE /api/projects`: what went.
 */
export interface ProjectDeleted {
  project: string;
  /**
   * How many facts.
   */
  facts: number;
  /**
   * How many tasks.
   */
  tasks: number;
  /**
   * How many of their tasks stayed with the group, which had taken them up. 0 unless they were taken out of the group.
   */
  tasks_kept: number;
  /**
   * How many sessions.
   */
  sessions: number;
}
/**
 * `GET /api/left-teams`: what the person wrote in each team they have left that its people can read, by project, and nothing anybody else wrote.
 */
export interface LeftTeams {
  teams: {
    /**
     * The team's handle, to name it in a deletion.
     */
    team: string;
    /**
     * ISO 8601, UTC.
     */
    left_at: string;
    projects: {
      project: string;
      facts: ApiFact[];
      tasks: ApiTask[];
      /**
       * Notes they wrote on tasks, their own or another person's; the other person's task is not named or described.
       */
      notes: {
        id: string;
        kind: string;
        text: string;
        at: string;
      }[];
    }[];
  }[];
}
/**
 * `POST /api/left-teams/forget`: what went, and how many tasks stayed with the team's work.
 */
export interface LeftTeamForgotten {
  facts: number;
  tasks: number;
  notes: number;
  /**
   * Tasks of theirs the deletion left, because somebody else has written a note on them, holds them, or they are done.
   */
  kept: number;
}
/**
 * `GET /api/account/contents`: what deleting the account takes, and what stays.
 */
export interface AccountContents {
  /**
   * Facts the person wrote, in every project and group: live, earlier wordings and redacted stubs.
   */
  facts: number;
  /**
   * Tasks they published.
   */
  tasks: number;
  /**
   * Their sessions, each with its note.
   */
  sessions: number;
  /**
   * Notes they wrote on tasks, their own or other people's.
   */
  task_notes: number;
  /**
   * Facts of other people they confirmed.
   */
  confirmations: number;
  /**
   * The groups that hold some of it: what stops being readable there.
   */
  groups: {
    name: string;
    /**
     * Other people in the group, who will no longer read what is shared there.
     */
    other_members: number;
    facts: number;
    tasks: number;
  }[];
  /**
   * The teams the person has left, oldest first: what they shared there is still there under their name, in the downloads, and goes with the account.
   */
  left_teams: {
    /**
     * ISO 8601, UTC.
     */
    left_at: string;
    facts: number;
    tasks: number;
  }[];
  /**
   * Other people's facts in the same projects, which stay.
   */
  others_facts: number;
  /**
   * Other people's tasks in the same projects, which stay.
   */
  others_tasks: number;
  /**
   * Why the account cannot be deleted now; null when it can.
   */
  blocked: string | null;
}
/**
 * `DELETE /api/account`: what went.
 */
export interface AccountDeleted {
  facts: number;
  tasks: number;
  sessions: number;
  credentials_ended: number;
}
/**
 * `GET /api/export/mine`: everything the person wrote, as one JSON document. Other people's text, tokens, hashes and vectors are not in it.
 */
export interface MyData {
  version: 1;
  /**
   * ISO 8601, UTC.
   */
  exported_at: string;
  projects: ApiProject[];
  facts: ApiFact[];
  tasks: {
    id: string;
    project: string;
    title: string;
    description: string | null;
    state: TaskState;
    created_at: string;
    updated_at: string;
  }[];
  /**
   * The notes the person's agents wrote on tasks, theirs or other people's.
   */
  task_notes: {
    task: string;
    kind: "note" | "handoff";
    text: string;
    at: string;
  }[];
  session_notes: {
    project: string | null;
    client: string;
    text: string;
    final: boolean;
    at: string;
  }[];
}

/** The version of this contract: the release's, from `packages/cli/package.json`. */
export const CONTRACT_VERSION = "0.7.0";
export const TOOL_NAMES = ["search_facts","publish_fact","update_fact","search_tasks","publish_task","claim_task","update_task"] as const;
export type ToolName = (typeof TOOL_NAMES)[number];
/** Each tool's arguments, once validated. */
export interface ToolInputs {
  search_facts: SearchFactsInput;
  publish_fact: PublishFactInput;
  update_fact: UpdateFactInput;
  search_tasks: SearchTasksInput;
  publish_task: PublishTaskInput;
  claim_task: ClaimTaskInput;
  update_task: UpdateTaskInput;
}
/** Each tool's result. */
export interface ToolResults {
  search_facts: SearchFactsResult;
  publish_fact: PublishFactResult;
  update_fact: UpdateFactResult;
  search_tasks: SearchTasksResult;
  publish_task: PublishTaskResult;
  claim_task: ClaimTaskResult;
  update_task: UpdateTaskResult;
}
/** Each `/api` request's query or body, once validated. */
export interface ApiRequests {
  FactListParams: FactListParams;
  TaskListParams: TaskListParams;
  ActivityParams: ActivityParams;
  NoteListParams: NoteListParams;
  ExportParams: ExportParams;
  HostProofParams: HostProofParams;
  NewProjectRequest: NewProjectRequest;
  ClaudeCodeHook: ClaudeCodeHook;
  ProjectChoiceRequest: ProjectChoiceRequest;
  JoinRequest: JoinRequest;
  GroupNamed: GroupNamed;
  PersonName: PersonName;
  ReadingSet: ReadingSet;
  CheckoutRequest: CheckoutRequest;
  PortalRequest: PortalRequest;
  StopPayingRequest: StopPayingRequest;
  JoinLinkRequest: JoinLinkRequest;
  GroupMember: GroupMember;
  AdministratorHandover: AdministratorHandover;
  SignInRequest: SignInRequest;
  InviteRequest: InviteRequest;
  FactCorrection: FactCorrection;
  FactShowing: FactShowing;
  FactsShowing: FactsShowing;
  FactWishing: FactWishing;
  FactConfirmation: FactConfirmation;
  ProjectJoin: ProjectJoin;
  ProjectNamed: ProjectNamed;
  LeftTeamForget: LeftTeamForget;
  ExportMineParams: ExportMineParams;
  AccountDeletion: AccountDeletion;
}
