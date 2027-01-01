import type { TaskState } from "../domain.ts";

/** Which tasks a listing returns. */
export interface TaskListQuery {
  /** Only tasks of this project, or of any of these; absent means every project. */
  readonly project?: string | readonly string[];
  /** Only tasks in these states; absent means every state. */
  readonly states?: readonly TaskState[];
  /** Only tasks this person published or holds. */
  readonly person?: string;
  /** Most recently changed first; with this, in the order a caller could pick them up then: a handover, a lapsed lease, open work oldest first, a live lease, what is done; the rest latest change first. */
  readonly pickUpAt?: Date;
  readonly limit: number;
}
