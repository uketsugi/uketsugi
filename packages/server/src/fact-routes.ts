import type { FactConfirmation, FactCorrection, FactShowing } from "@uketsugi/contracts";
import {
  confirmFact,
  correctFact,
  redactFact,
  showFact,
  takeBackFact,
  type CorePorts,
} from "@uketsugi/core";
import type { Hono, MiddlewareHandler } from "hono";
import { body, onRecord, onRequest } from "./request.ts";
import type { AuthEnv } from "./auth.ts";

/** What only a person does to a fact of theirs: redact it, correct it, check it, show it and take it back. */
export function factRoutes(
  api: Hono<AuthEnv>,
  ports: CorePorts,
  inPerson: MiddlewareHandler<AuthEnv>,
): void {
  api.post(
    "/facts/:id/redact",
    inPerson,
    onRecord((caller, id) => redactFact(ports, caller, { id })),
  );
  api.post(
    "/facts/:id/correct",
    inPerson,
    body("FactCorrection"),
    onRequest("json", (caller, id, said: FactCorrection) => correctFact(ports, caller, id, said)),
  );
  api.post(
    "/facts/:id/confirm",
    inPerson,
    body("FactConfirmation"),
    onRequest("json", (caller, id, said: FactConfirmation) => confirmFact(ports, caller, id, said)),
  );
  api.post(
    "/facts/:id/show",
    inPerson,
    body("FactShowing"),
    onRequest("json", (caller, id, said: FactShowing) => showFact(ports, caller, id, said)),
  );
  api.post(
    "/facts/:id/take-back",
    inPerson,
    onRecord((caller, id) => takeBackFact(ports, caller, id)),
  );
}
