/**
 * How much a request sends, and what of it a road reads: the one place a body is read to be
 * measured, so that no two readers of one body differ in what they do at its end.
 */

/** The largest body any road reads: more than this is refused unread, and a call's largest valid size is under it (`mcp-body.test.ts`). */
export const MAX_BODY_BYTES = 256 * 1024;

/** How much of a body too large to keep is kept from its start and from its end, to tell what it is. */
const HEAD_BYTES = 4096;
const TAIL_BYTES = 256;

export interface BodyRead {
  /** What it sent: as read, or as `Content-Length` says where that was too large to read. */
  readonly bytes: number;
  /** All of it where it is no larger than `keep`; null where it is. */
  readonly whole: string | null;
  /** Where it is larger: its first and its last bytes. */
  readonly head: string;
  readonly tail: string;
  /** Whether the end of the body was reached; false where it is longer than `drain`. */
  readonly complete: boolean;
}

/**
 * Reads a copy of the request's body: the whole of it where it holds no more than `keep` bytes,
 * and else only its start and its end, counting what lies between, up to `drain` bytes. Nothing
 * is waited for after the last read: a copy's cancelling is not done until the original's is too.
 */
export async function readBody(raw: Request, keep: number, drain: number): Promise<BodyRead> {
  const sent = raw.headers.get("content-length");
  const declared = sent !== null && /^\d+$/.test(sent) ? Number(sent) : 0;
  const reader = (declared > drain ? undefined : raw.clone().body?.getReader()) as
    ReadableStreamDefaultReader<Uint8Array> | undefined;
  const kept: Uint8Array[] = [];
  let bytes = reader === undefined ? declared : 0;
  let head = Buffer.alloc(0);
  let tail = Buffer.alloc(0);
  let complete = reader !== undefined || declared === 0;
  while (reader !== undefined) {
    const part = await reader.read();
    if (part.done) break;
    bytes += part.value.byteLength;
    if (bytes <= keep) kept.push(part.value);
    else {
      const all = Buffer.concat([...kept.splice(0), tail, part.value]);
      head = head.length === 0 ? all.subarray(0, HEAD_BYTES) : head;
      tail = all.subarray(-TAIL_BYTES);
    }
    if (bytes > drain) {
      complete = false;
      break;
    }
  }
  void reader?.cancel().catch(() => undefined);
  const text = (data: Uint8Array) => new TextDecoder().decode(data);
  return {
    bytes,
    whole: bytes <= keep ? text(Buffer.concat(kept)) : null,
    head: text(head),
    tail: text(tail),
    complete,
  };
}
