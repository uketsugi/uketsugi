/**
 * The typed client of the server's `/api`. Every shape comes from `@uketsugi/contracts`, and the
 * transport (the cookie, the CSRF header on a change, the limit on waiting) is `request.ts`.
 */
import {
  type AccountContents,
  type AccountDeleted,
  type ActivityReport,
  type AdministratorHandover,
  type BillingLink,
  type BillingPage,
  type MessageList,
  type Usage,
  type PortalRequest,
  type StopPayingRequest,
  type ApiProject,
  type CapabilityDescriptor,
  type CheckoutRequest,
  type ConnectInfo,
  type DashboardSession,
  type FactConfirmed,
  type FactCorrected,
  type FactDetail,
  type FactShown,
  type FactsShowing,
  type FactsShown,
  type FactShowing,
  type FactWished,
  type WishList,
  type FactTakenBack,
  type FactPage,
  type GroupChanged,
  type GroupList,
  type GroupMember,
  type GroupNamed,
  type JoinLink,
  type JoinLinkRequest,
  type JoinLook,
  type JoinRequest,
  type JoinResult,
  type LeftTeamForget,
  type LeftTeamForgotten,
  type LeftTeams,
  type PersonName,
  type NewProjectRequest,
  type NoteList,
  type NoteRemoved,
  type NotesRemoved,
  type ProjectChoice,
  type ProjectChoiceRequest,
  type ProjectContents,
  type ProjectDeleted,
  type ProjectJoin,
  type ProjectJoined,
  type ProjectList,
  type RedactResult,
  type RevertResult,
  type RulingList,
  type ShowableList,
  type TaskClosed,
  type TaskDetail,
  type TaskListParams,
  type TaskPage,
} from "@uketsugi/contracts";
import { infiniteQueryOptions, queryOptions, type QueryClient } from "@tanstack/react-query";
import { pageIs, request } from "./request.ts";

/** A fact of this browser's own that no request answers: it starts false and is set by what happens in the page. Nobody else's sign-in changes it. */
export function flagQuery(name: string) {
  return queryOptions({
    queryKey: [name],
    queryFn: () => Promise.resolve(false),
    initialData: false,
    staleTime: Infinity,
    enabled: false,
  });
}

/** Whether this browser has just deleted its person's account, which the sign-in page says instead of only that the session ended. */
export const accountDeletedQuery = flagQuery("account-deleted");

/** Who else is signed in in this browser while the page is held for the person it was opened for; null when it is not. */
export type Held = { other: string | null } | null;
export const heldQuery = queryOptions({
  queryKey: ["held"],
  queryFn: () => Promise.resolve(null as Held),
  initialData: null as Held,
  staleTime: Infinity,
  enabled: false,
});

export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: async ({ client }) => {
    const had = client.getQueryData<DashboardSession>(["session"]);
    try {
      const now = await request<DashboardSession>("/api/session");
      pageIs(now.id);
      return now;
    } catch (error) {
      // Asked again only for a new CSRF value: a page that had a session keeps it when the answer fails.
      if (had !== undefined) return had;
      throw error;
    }
  },
  retry: false,
  staleTime: Infinity,
});

/** What nobody else's sign-in changes: who is signed in is asked again, and the rest is the server's, not a person's. */
const SAME_FOR_ALL = ["session", "capabilities", "account-deleted", "server-lost", "held"];

/**
 * Somebody else is signed in now, or the same person in another organization: nothing that was
 * read for the one is kept for the other. Every query but the four that are not a person's goes,
 * and the session is asked again, which shows a page that is mounted nothing until it is answered.
 * Not `client.clear()`, which leaves a mounted page what it had, and not a reset of everything,
 * which has each query ask again and be refused again.
 */
export function somebodyElse(client: QueryClient): Promise<unknown> {
  pageIs(null);
  client.removeQueries({ predicate: (query) => !SAME_FOR_ALL.includes(String(query.queryKey[0])) });
  return client.resetQueries({ queryKey: sessionQuery.queryKey });
}

export const capabilitiesQuery = queryOptions({
  queryKey: ["capabilities"],
  queryFn: () => request<CapabilityDescriptor>("/api/capabilities"),
  staleTime: Infinity,
});

export const connectQuery = queryOptions({
  queryKey: ["connect"],
  queryFn: () => request<ConnectInfo>("/api/connect"),
  staleTime: Infinity,
});

export const groupsQuery = queryOptions({
  queryKey: ["groups"],
  queryFn: () => request<GroupList>("/api/groups"),
});

export const projectsQuery = queryOptions({
  queryKey: ["projects"],
  queryFn: () => request<ProjectList>("/api/projects"),
});

/** Asks again for what a change to facts can change: every list and view of them, and the projects' counts. */
export function refreshFacts(client: QueryClient): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ queryKey: ["facts"] }),
    client.invalidateQueries({ queryKey: projectsQuery.queryKey }),
  ]);
}

/** The facts list, a page at a time. A search needs a project and has one page. */
export function factsQuery(filter: { project?: string; q?: string }) {
  return infiniteQueryOptions({
    queryKey: ["facts", "list", filter],
    queryFn: ({ pageParam }) =>
      request<FactPage>("/api/facts", { ...filter, cursor: pageParam ?? undefined }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
  });
}

export function factQuery(id: string) {
  return queryOptions({
    queryKey: ["facts", "one", id],
    queryFn: () => request<FactDetail>(`/api/facts/${encodeURIComponent(id)}`),
  });
}

/** How often tasks are read again: a lease ends by the clock, and agents work while the page is open. */
const TASKS_REFRESH_MS = 30_000;

/**
 * The tasks list, in the order an agent could pick the tasks up: every project's or one's, the
 * ones that are not done or the ones in one state. A longer list replaces the shorter in place,
 * and another project's or state's list does not stand in for this one while it is on its way.
 */
export function tasksQuery(filter: Pick<TaskListParams, "project" | "status" | "limit">) {
  return queryOptions({
    queryKey: ["tasks", "list", filter],
    queryFn: () => request<TaskPage>("/api/tasks", filter),
    placeholderData: (before, was) => {
      const asked = was?.queryKey[2] as typeof filter | undefined;
      return asked?.project === filter.project && asked?.status === filter.status
        ? before
        : undefined;
    },
    refetchInterval: TASKS_REFRESH_MS,
  });
}

export function taskQuery(id: string) {
  return queryOptions({
    queryKey: ["tasks", "one", id],
    queryFn: () => request<TaskDetail>(`/api/tasks/${encodeURIComponent(id)}`),
    refetchInterval: TASKS_REFRESH_MS,
  });
}

/** Activity over the last `days`. `refresh` re-reads it on that interval, in milliseconds. */
export function activityQuery(days: number, refresh?: number, limit?: number) {
  return queryOptions({
    queryKey: ["activity", days, limit],
    queryFn: () => request<ActivityReport>("/api/activity", { days, limit }),
    refetchInterval: refresh,
  });
}

/** The newest `limit` notes the person's sessions left, however old, and how many there are. */
export function notesQuery(limit: number) {
  return queryOptions({
    queryKey: ["notes", limit],
    queryFn: () => request<NoteList>("/api/notes", { limit }),
  });
}

/** Removes every note of the person's. */
export function removeAllNotes(csrf: string): Promise<NotesRemoved> {
  return request<NotesRemoved>("/api/notes", {}, { method: "DELETE", csrf });
}

export function redactFact(id: string, csrf: string): Promise<RedactResult> {
  return request<RedactResult>(
    `/api/facts/${encodeURIComponent(id)}/redact`,
    {},
    { method: "POST", csrf },
  );
}

/** Replaces the claim, and with `detail` the detail, of one of the person's own facts. */
export function correctFact(
  id: string,
  words: { claim: string; detail?: string | null },
  csrf: string,
): Promise<FactCorrected> {
  return request<FactCorrected>(
    `/api/facts/${encodeURIComponent(id)}/correct`,
    {},
    { method: "POST", csrf, body: words },
  );
}

/** Says the person has checked a fact. */
export function confirmFact(id: string, csrf: string): Promise<FactConfirmed> {
  return request<FactConfirmed>(
    `/api/facts/${encodeURIComponent(id)}/confirm`,
    {},
    { method: "POST", csrf, body: {} },
  );
}

/** Shows what the person read on the fact's page to the group the project is shared with, less the quotes they cut. */
export function showFact(
  id: string,
  token: string,
  quotes: NonNullable<FactShowing["quotes"]>,
  csrf: string,
): Promise<FactShown> {
  const body: FactShowing = { token, ...(quotes.length === 0 ? {} : { quotes }) };
  return request<FactShown>(
    `/api/facts/${encodeURIComponent(id)}/show`,
    {},
    { method: "POST", csrf, body },
  );
}

/** What of the person's own in a project the group does not read yet, each with the words that would be shown. */
export function showableQuery(project: string) {
  return queryOptions({
    queryKey: ["facts", "showable", project],
    queryFn: () => request<ShowableList>("/api/facts/showable", { project }),
  });
}

/** Shows what the person chose, in one act. */
export function showFacts(chosen: FactsShowing, csrf: string): Promise<FactsShown> {
  return request<FactsShown>("/api/facts/show", {}, { method: "POST", csrf, body: chosen });
}

/** Takes back what the person showed of a fact. */
export function takeBackFact(id: string, csrf: string): Promise<FactTakenBack> {
  return request<FactTakenBack>(
    `/api/facts/${encodeURIComponent(id)}/take-back`,
    {},
    { method: "POST", csrf },
  );
}

/** Says whether every session of the person is told the fact's words at its start. */
export function wishFact(id: string, on: boolean, csrf: string): Promise<FactWished> {
  return request<FactWished>(
    `/api/facts/${encodeURIComponent(id)}/wish`,
    {},
    { method: "POST", csrf, body: { on } },
  );
}

/** What every session of the person is told at its start, newest first. */
export const wishesQuery = queryOptions({
  queryKey: ["facts", "wishes"],
  queryFn: () => request<WishList>("/api/wishes"),
});

/** Closes a task: it is done, whoever holds it. */
export function closeTask(id: string, csrf: string): Promise<TaskClosed> {
  return request<TaskClosed>(
    `/api/tasks/${encodeURIComponent(id)}/close`,
    {},
    { method: "POST", csrf },
  );
}

/** Removes the note a session left, by the session's whole id. */
export function removeNote(id: string, csrf: string): Promise<NoteRemoved> {
  return request<NoteRemoved>(
    `/api/sessions/${encodeURIComponent(id)}/note`,
    {},
    { method: "DELETE", csrf },
  );
}

/** What deleting a project takes, asked when the person opens the question. */
export function projectContentsQuery(project: string) {
  return queryOptions({
    queryKey: ["projects", "contents", project],
    queryFn: () => request<ProjectContents>("/api/projects/contents", { project }),
    gcTime: 0,
  });
}

export function deleteProject(project: string, csrf: string): Promise<ProjectDeleted> {
  return request<ProjectDeleted>(
    "/api/projects",
    {},
    { method: "DELETE", csrf, body: { project } },
  );
}

/** What deleting the account takes, asked when the person opens the question. */
export const accountContentsQuery = queryOptions({
  queryKey: ["account", "contents"],
  queryFn: () => request<AccountContents>("/api/account/contents"),
  gcTime: 0,
});

export function deleteAccount(confirm: string, csrf: string): Promise<AccountDeleted> {
  return request<AccountDeleted>("/api/account", {}, { method: "DELETE", csrf, body: { confirm } });
}

/** The newest rulings, each with whether it can be reverted. */
export const rulingsQuery = queryOptions({
  queryKey: ["rulings"],
  queryFn: () => request<RulingList>("/api/rulings"),
});

export function revertRuling(id: string, csrf: string): Promise<RevertResult> {
  return request<RevertResult>(
    `/api/rulings/${encodeURIComponent(id)}/revert`,
    {},
    { method: "POST", csrf },
  );
}

export function signOut(csrf: string): Promise<void> {
  return request<undefined>("/api/session", {}, { method: "DELETE", csrf });
}

/** Signs this browser in as the person a dashboard key belongs to. */
export function signIn(key: string): Promise<void> {
  return request<undefined>("/sign-in", {}, { method: "POST", body: { key } });
}

/** Makes the person's choice for one project: shared with everyone on the server, or theirs alone. */
export function chooseTreatment(
  choice: ProjectChoiceRequest,
  csrf: string,
): Promise<ProjectChoice> {
  return request<ProjectChoice>("/api/projects/choice", {}, { method: "POST", csrf, body: choice });
}

/** Makes a group of the organization's people: its administrator's alone. */
export function makeGroup(group: GroupNamed, csrf: string): Promise<GroupChanged> {
  return request<GroupChanged>("/api/groups", {}, { method: "POST", csrf, body: group });
}

/** Adds a person to a group. */
export function addToGroup(
  group: string,
  member: GroupMember,
  csrf: string,
): Promise<GroupChanged> {
  const path = `/api/groups/${encodeURIComponent(group)}/members`;
  return request<GroupChanged>(path, {}, { method: "POST", csrf, body: member });
}

/** Hands the organization to another of its people, who is its administrator from then on. */
export function handOver(person: string, csrf: string): Promise<GroupList> {
  const body: AdministratorHandover = { person };
  return request<GroupList>("/api/administrator", {}, { method: "POST", csrf, body });
}

/** Takes a person out of a group; out of `everyone` is out of the organization. */
export function removeFromGroup(
  group: string,
  person: string,
  csrf: string,
): Promise<GroupChanged> {
  const path = `/api/groups/${encodeURIComponent(group)}/members/${encodeURIComponent(person)}/remove`;
  return request<GroupChanged>(path, {}, { method: "POST", csrf });
}

/** Leaves a group of the person's, by themselves. */
export function leaveGroup(group: string, csrf: string): Promise<GroupList> {
  return request<GroupList>(
    `/api/groups/${encodeURIComponent(group)}/leave`,
    {},
    { method: "POST", csrf },
  );
}

/** Leaves the team: the person's own memory goes with them to an organization of their own, and this browser goes on there. */
export function leaveTeam(csrf: string): Promise<void> {
  return request<void>("/api/team/leave", {}, { method: "POST", csrf });
}

/** What the person wrote in the teams they have left, by project. */
export const leftTeamsQuery = queryOptions({
  queryKey: ["left-teams"],
  queryFn: () => request<LeftTeams>("/api/left-teams"),
  gcTime: 0,
});

/** Deletes what the person wrote in a project of a team they left: one fact, task or note, or all of it. */
export function forgetInLeftTeam(asked: LeftTeamForget, csrf: string): Promise<LeftTeamForgotten> {
  return request<LeftTeamForgotten>(
    "/api/left-teams/forget",
    {},
    { method: "POST", csrf, body: asked },
  );
}

/** Asks again for what deleting from a left team changes: its page and what Your data counts. */
export function refreshLeftTeams(client: QueryClient): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ queryKey: leftTeamsQuery.queryKey }),
    client.invalidateQueries({ queryKey: ["account"] }),
  ]);
}

/** Makes an invitation link to the person's organization, where the server signs people in through a provider. */
export function makeJoinLink(asked: JoinLinkRequest, csrf: string): Promise<JoinLink> {
  return request<JoinLink>("/api/join-links", {}, { method: "POST", csrf, body: asked });
}

/** What the Join page shows of an invitation to the person who opened it: nothing is changed by asking. */
export function lookAtInvitation(asked: JoinRequest, csrf: string): Promise<JoinLook> {
  return request<JoinLook>("/api/team/join/look", {}, { method: "POST", csrf, body: asked });
}

/** Joins the team the invitation is to; this browser goes on there with a new session. */
export function joinTeam(asked: JoinRequest, csrf: string): Promise<JoinResult> {
  return request<JoinResult>("/api/team/join", {}, { method: "POST", csrf, body: asked });
}

/** Gives the person the name their organization knows them by, or changes it. */
export function nameMyself(name: PersonName, csrf: string): Promise<void> {
  return request<void>("/api/name", {}, { method: "POST", csrf, body: name });
}

/** Joins one of the person's projects into another: it cannot be undone. */
export function joinProject(join: ProjectJoin, csrf: string): Promise<ProjectJoined> {
  return request<ProjectJoined>("/api/projects/join", {}, { method: "POST", csrf, body: join });
}

/** Makes a named project of the person's own, `me/<slug>`, for work no repository names. */
export function createProject(project: NewProjectRequest, csrf: string): Promise<ApiProject> {
  return request<ApiProject>("/api/projects", {}, { method: "POST", csrf, body: project });
}

/** Where the Markdown export of one project, or of every project, downloads from. */
export function exportHref(project: string | undefined): string {
  const url = new URL("/api/export", window.location.origin);
  if (project !== undefined) url.searchParams.set("project", project);
  return `${url.pathname}${url.search}`;
}

/** What the person has used of the day, on a server that limits it: asked again at every visit, as a call may have been made since. */
export const usageQuery = queryOptions({
  queryKey: ["usage"],
  queryFn: () => request<Usage>("/api/usage"),
});

/**
 * What the server says to the person on every page: the shell asks once, when the dashboard opens
 * and when the window is looked at again, and not at each page.
 */
export const messagesQuery = queryOptions({
  queryKey: ["messages"],
  queryFn: () => request<MessageList>("/api/messages"),
});

/** What the person is on, used and may buy: asked again at every visit, as a payment may have come in since. */
export const billingQuery = queryOptions({
  queryKey: ["billing"],
  queryFn: () => request<BillingPage>("/api/billing"),
});

/** The payment provider's page where the person gives their card for a plan. */
export function startCheckout(purchase: CheckoutRequest, csrf: string): Promise<BillingLink> {
  return request<BillingLink>(
    "/api/billing/checkout",
    {},
    { method: "POST", csrf, body: purchase },
  );
}

/** Stops the person's card from paying for one team's plan, which they no longer administer. */
export function stopPaying(team: string, csrf: string): Promise<void> {
  const body: StopPayingRequest = { team };
  return request<void>("/api/billing/stop-paying", {}, { method: "POST", csrf, body });
}

/** The payment provider's page where the person changes their card or seats, or cancels. */
export function openPortal(csrf: string, heldBy?: "person" | "organization"): Promise<BillingLink> {
  const body: PortalRequest = heldBy === undefined ? {} : { held_by: heldBy };
  return request<BillingLink>("/api/billing/portal", {}, { method: "POST", csrf, body });
}
