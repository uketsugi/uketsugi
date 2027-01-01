/**
 * Tasks as the dashboard reads them: the list an agent's `search_tasks` gives, over every project
 * the person can see or one of them, and one task with its notes and its history. Every read
 * takes the person's visible set, so a task shows here exactly when the sharing rules let the
 * person see it. A person on the dashboard is in no session: nothing is stamped or counted.
 */
import type { TaskDetail, TaskListParams, TaskPage } from "@uketsugi/contracts";
import { idOf, scopeOf } from "../../context.ts";
import type { Caller } from "../../domain.ts";
import { notFound } from "../../failure.ts";
import type { CorePorts } from "../../ports.ts";
import { leftIn } from "../../left-group.ts";
import { leftTasks } from "../../left-group-records.ts";
import { projectFilter } from "../../project.ts";
import { sharedWith } from "../../sharing.ts";
import { apiTask } from "../../tasks/views.ts";
import { readTask, readTasks } from "./search.ts";

type ReadPorts = Pick<CorePorts, "store" | "clock">;

/** The tasks the person can see, in the order an agent could pick them up. */
export async function listTasks(
  ports: ReadPorts,
  caller: Caller,
  params: TaskListParams,
): Promise<TaskPage> {
  const { status, limit } = params;
  const project = await projectFilter(ports, caller, params.project, "tasks");
  const left = await leftIn(ports, caller, project);
  if (left !== null) return leftTasks(ports, caller, left, limit);
  const filter = {
    project,
    status,
    limit,
  };
  const { matched, listed, viewer } = await readTasks(ports, { caller }, filter);
  const groups = await sharedWith(
    ports,
    caller,
    listed.map(({ task }) => task.project),
  );
  return {
    tasks: listed.map(({ task, note }) =>
      apiTask(task, note, viewer, { reader: caller, whole: false, sharedWith: groups }),
    ),
    matched,
  };
}

/** One task, whole, with every note and its history, oldest first. */
export async function taskDetail(
  ports: ReadPorts,
  caller: Caller,
  id: string,
): Promise<TaskDetail> {
  const task = await ports.store.tasks.get(scopeOf(caller), idOf(id));
  if (task === null) throw notFound("listed task", id);
  const { note, notes, history, viewer } = await readTask(ports, { caller }, task);
  const groups = await sharedWith(ports, caller, [task.project]);
  const shown = { reader: caller, whole: true, sharedWith: groups };
  return { task: apiTask(task, note, viewer, shown), notes, history };
}
