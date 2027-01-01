/**
 * The language model a server's operator configured, behind core's `ModelRunner`: one provider,
 * one key, one model. The Vercel AI SDK speaks each provider's own API, so the same chore goes to
 * Google, OpenAI, Anthropic, or anything that serves OpenAI's chat API at a URL (a local model
 * among them).
 *
 * Nothing here is reached unless the operator named a model: a server with none makes no runner,
 * and the SDK itself is loaded only when one is made, so no other `ukt` verb pays for it. The key
 * is always the one given: a key that happens to be in the environment under a provider's usual
 * name is never picked up. A chore's material is sent as the user's message and its instructions
 * as the system's, and the answer comes back as JSON, which core checks.
 */
import { AnswerError, ModelError, type Caller, type Chore, type ModelRunner } from "@uketsugi/core";
import type * as AiSdk from "ai";

/** What a provider's model is made with: a configured model's settings, its provider by name. */
type ProviderSettings = Omit<ModelConfig, "provider"> & { readonly provider: string };

/** What the server knows of a provider a model can be configured on. */
export interface Provider {
  /** Makes the configured model from the provider's own package, which is loaded then and not before. */
  readonly load: (config: ProviderSettings) => Promise<AiSdk.LanguageModel>;
  /** Whether it has no address of its own, so that one must be given. */
  readonly needsUrl: boolean;
  /** Whether it is called with a key. A server on the person's own machine often asks for none. */
  readonly needsKey: boolean;
  /** Whether it takes the setting of how long a model thinks before it answers. */
  readonly takesReasoning: boolean;
}

/** What a provider's own package makes a model with: its settings, then the model's id. */
type Factory = (settings: {
  apiKey: string;
  baseURL?: string;
}) => (model: string) => AiSdk.LanguageModel;

/**
 * A provider at an address of its own, called with a key, that takes the reasoning setting:
 * `factory` loads its package's factory.
 */
function hosted(factory: () => Promise<Factory>): Provider {
  return {
    load: async ({ model, apiKey, baseUrl }) => {
      const at = baseUrl === undefined ? {} : { baseURL: baseUrl };
      return (await factory())({ apiKey, ...at })(model);
    },
    needsUrl: false,
    needsKey: true,
    takesReasoning: true,
  };
}

/** Each provider's row. The last is any server that speaks OpenAI's chat API, at a URL. */
const ROWS = {
  google: hosted(async () => (await import("@ai-sdk/google")).createGoogleGenerativeAI),
  openai: hosted(async () => (await import("@ai-sdk/openai")).createOpenAI),
  anthropic: hosted(async () => (await import("@ai-sdk/anthropic")).createAnthropic),
  "openai-compatible": {
    load: async ({ provider, model, apiKey, baseUrl }): Promise<AiSdk.LanguageModel> => {
      const { createOpenAICompatible } = await import("@ai-sdk/openai-compatible");
      return createOpenAICompatible({ name: provider, apiKey, baseURL: baseUrl ?? "" })(model);
    },
    needsUrl: true,
    needsKey: false,
    // A server that only speaks OpenAI's chat API may not know the setting.
    takesReasoning: false,
  },
} satisfies Record<string, Provider>;

export type ModelProvider = keyof typeof ROWS;

/** The providers a model can be configured on, by name. */
export const PROVIDERS: Readonly<Record<ModelProvider, Provider>> = ROWS;

/** The providers' names, in the order they are offered. */
export const MODEL_PROVIDERS = Object.keys(PROVIDERS) as ModelProvider[];

export interface ModelConfig {
  readonly provider: ModelProvider;
  /** The model's id as its provider names it. */
  readonly model: string;
  /** The provider's key. A local server that asks for none takes an empty one. */
  readonly apiKey: string;
  /** Where the provider is reached. Needed for `openai-compatible`; the others have their own. */
  readonly baseUrl?: string;
  /** The most tokens the server may spend on it in a day, or an organization of a hosted one. Left out, `DEFAULT_DAILY_TOKENS`. */
  readonly dailyTokens?: number;
  /** The most one person may spend in a day, where the operator limits each. Left out, only the organization's limit binds. */
  readonly personDailyTokens?: number;
}

/**
 * What a server may spend on its model in a day unless its operator says otherwise: about a
 * hundred full-size readings at most, which at today's prices for a small model is a few dollars.
 */
export const DEFAULT_DAILY_TOKENS = 1_000_000;

/** How much of a provider's own words about a failure a message keeps. */
const REASON_CHARS = 240;
/**
 * How much a model that can think before it answers is asked to: the least its provider allows.
 * Reading a record and comparing statements need no long deliberation, and a model's thinking is
 * billed as output.
 */
const REASONING = "none";

/** The shortest piece of a key that is taken out of a text on its own: a provider that masks a key shows its two ends. */
const KEY_END_CHARS = 8;

/**
 * The text without the key: the whole of it, and any beginning or ending of it that is long
 * enough to be told from other words. A provider may repeat the key it refused, whole or masked,
 * in the reason it gives, and that text goes to logs, `ukt doctor` and the API.
 */
function withoutKey(text: string, key: string): string {
  let kept = text;
  for (let size = key.length; size >= KEY_END_CHARS; size -= 1) {
    for (const piece of new Set([key.slice(0, size), key.slice(-size)])) {
      kept = kept.replaceAll(piece, "[key]");
    }
  }
  return kept;
}

/**
 * A failed call as core is told of it: the status and the provider's own reason, cut short and
 * without the key, and whether asking again may help. The SDK's error is not passed on: it holds
 * the request, which is a session's text, and a log must never get that.
 */
function failureOf(sdk: typeof AiSdk, error: unknown, key: string): ModelError {
  // A provider that was down for every try is the last try's failure: it is asked again later,
  // and the words it was sent wait. Taken for an answer that could not be read, it would end the
  // reading for good and delete them unread.
  if (sdk.RetryError.isInstance(error)) return failureOf(sdk, error.lastError, key);
  if (sdk.APICallError.isInstance(error)) {
    // A gateway that answers an outage with a 200 and a page of its own has not said anything
    // about the words it was sent: it is an outage, and they wait.
    const notTheProvider = error.statusCode !== undefined && error.statusCode < 300;
    const status = error.statusCode === undefined ? "no answer" : `status ${error.statusCode}`;
    // The key comes out before the cut: a cut could leave half of it, which no rule would know.
    const reason = withoutKey(error.message, key).replace(/\s+/g, " ").slice(0, REASON_CHARS);
    return new ModelError(
      `the provider refused the call (${status}): ${reason}`,
      error.isRetryable || notTheProvider,
    );
  }
  const name = error instanceof Error ? error.name : "unknown error";
  // Time ran out, or the server is stopping: the same chore may be answered later.
  if (name === "AbortError" || name === "TimeoutError") {
    return new ModelError("the model did not answer in time", true);
  }
  // An answer that is not the JSON asked for would be given again.
  return new AnswerError(`the model's answer could not be read (${name})`);
}

/**
 * The JSON a model's text holds when a fence is all that wraps it. Only that: a text with prose
 * round it, or one cut short, is not guessed at, since a piece of it (an array in a sentence) can
 * parse as the answer and lose the person's words silently. Such a text is asked for again.
 */
function jsonWithin(text: string): unknown {
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text.trim());
  if (fenced?.[1] === undefined) return undefined;
  try {
    return JSON.parse(fenced[1]);
  } catch {
    return undefined;
  }
}

/** A configured model as a person reads it: its provider and its name there. */
export function modelName(config: Pick<ModelConfig, "provider" | "model">): string {
  return `${config.provider} · ${config.model}`;
}

/** A model as `ukt` is told it and keeps it: `provider/model`. */
export function modelSpec(config: Pick<ModelConfig, "provider" | "model">): string {
  return `${config.provider}/${config.model}`;
}

/** The model a `provider/model` names; null where it names no provider this build knows, or no model. */
export function parseModel(spec: string): Pick<ModelConfig, "provider" | "model"> | null {
  const [first = "", ...rest] = spec.split("/");
  const provider = MODEL_PROVIDERS.find((known) => known === first);
  const model = rest.join("/");
  return provider === undefined || model === "" ? null : { provider, model };
}

/** Whom a person's own server's model serves: the one person who configured it, whose text is the only text it is sent. */
export function servesOnly(agreedBy: Pick<Caller, "orgId" | "principalId">): ModelRunner["serves"] {
  return (person) => person.orgId === agreedBy.orgId && person.principalId === agreedBy.principalId;
}

/**
 * The runner for a configured model. It serves whom `serves` says has agreed to their text being
 * sent: on a person's own server the one person who configured it, on a hosted one everyone it
 * signs in. It makes no request until a chore is run.
 */
export async function createModelRunner(
  config: ModelConfig,
  serves: ModelRunner["serves"],
): Promise<ModelRunner> {
  const sdk = await import("ai");
  // The SDK's notes on how it fitted a setting to a model go to standard error unless told not
  // to: they are not this server's to print, and what fails is reported as a `ModelError`.
  globalThis.AI_SDK_LOG_WARNINGS = false;
  const model = await PROVIDERS[config.provider].load(config);
  return {
    kind: "endpoint",
    name: modelName(config),
    dailyTokens: config.dailyTokens ?? DEFAULT_DAILY_TOKENS,
    ...(config.personDailyTokens === undefined
      ? {}
      : { personDailyTokens: config.personDailyTokens }),
    serves,
    async run(chore: Chore, signal?: AbortSignal) {
      try {
        const answer = await sdk.generateText({
          model,
          instructions: chore.instructions,
          prompt: chore.material,
          output: sdk.Output.object({ schema: sdk.jsonSchema(chore.shape) }),
          temperature: 0,
          ...(PROVIDERS[config.provider].takesReasoning ? { reasoning: REASONING } : {}),
          abortSignal: signal,
        });
        return {
          output: answer.output,
          inputTokens: answer.usage.inputTokens ?? 0,
          outputTokens: answer.usage.outputTokens ?? 0,
        };
      } catch (error) {
        // The call was made and billed whatever came back: the answer's own count goes with the error.
        if (sdk.NoObjectGeneratedError.isInstance(error)) {
          const usage = error.usage;
          const spent = { input: usage?.inputTokens ?? 0, output: usage?.outputTokens ?? 0 };
          const output = jsonWithin(error.text ?? "");
          if (output !== undefined) {
            return { output, inputTokens: spent.input, outputTokens: spent.output };
          }
          throw new AnswerError("the model's answer could not be read (not JSON)", spent);
        }
        throw failureOf(sdk, error, config.apiKey);
      }
    },
  };
}
