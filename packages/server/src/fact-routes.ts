import {
  confirmFact,
  correctFact,
  listShowable,
  redactFact,
  showFact,
  showFacts,
  takeBackFact,
  wishFact,
  type CorePorts,
} from "@uketsugi/core";
import type { Hono, MiddlewareHandler } from "hono";
import { onBody, onQuery, onRecord } from "./request.ts";
import type { AuthEnv } from "./auth.ts";

/** What only a person does to a fact of theirs: redact it, correct it, check it, show it and take it back. */
export function factRoutes(
  api: Hono<AuthEnv>,
  ports: CorePorts,
  inPerson: MiddlewareHandler<AuthEnv>,
): void {
  api.get(
    "/facts/showable",
    inPerson,
    ...onQuery("ProjectNamed", (caller, _id, said) => listShowable(ports, caller, said)),
  );
  api.post(
    "/facts/show",
    inPerson,
    ...onBody("FactsShowing", (caller, _id, said) => showFacts(ports, caller, said)),
  );
  api.post(
    "/facts/:id/redact",
    inPerson,
    onRecord((caller, id) => redactFact(ports, caller, { id })),
  );
  api.post(
    "/facts/:id/correct",
    inPerson,
    ...onBody("FactCorrection", (caller, id, said) => correctFact(ports, caller, id, said)),
  );
  api.post(
    "/facts/:id/confirm",
    inPerson,
    ...onBody("FactConfirmation", (caller, id, said) => confirmFact(ports, caller, id, said)),
  );
  api.post(
    "/facts/:id/show",
    inPerson,
    ...onBody("FactShowing", (caller, id, said) => showFact(ports, caller, id, said)),
  );
  api.post(
    "/facts/:id/wish",
    inPerson,
    ...onBody("FactWishing", (caller, id, said) => wishFact(ports, caller, id, said.on)),
  );
  api.post(
    "/facts/:id/take-back",
    inPerson,
    onRecord((caller, id) => takeBackFact(ports, caller, id)),
  );
}
