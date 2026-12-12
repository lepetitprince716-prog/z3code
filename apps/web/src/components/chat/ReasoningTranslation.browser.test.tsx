import {
  EnvironmentId,
  ProviderInstanceId,
  ThreadId,
  type ThinkingTranslationMode,
  type TranslateReasoningInput,
  TurnItemId,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";
import { ReasoningTranslation } from "./ReasoningTranslation";

const ENVIRONMENT = EnvironmentId.make("environment-local");
const LOCAL = ProviderInstanceId.make("local-llm");

const state = vi.hoisted(() => ({
  mode: "onRequest" as ThinkingTranslationMode,
  endpoint: true,
  canOperate: true,
  failure: null as string | null,
  refresh: vi.fn<() => void>(),
  requests: [] as Array<TranslateReasoningInput>,
  results: new Map<string, { paragraphs: ReadonlyArray<string> }>(),
}));

vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: (() => state.canOperate) as never,
}));

vi.mock(import("~/state/entities"), async (original) => ({
  ...(await original()),
  useServerConfigs: (() =>
    new Map([
      [
        ENVIRONMENT,
        {
          settings: {
            thinkingTranslation: state.mode,
            textGenerationModelSelection: { instanceId: LOCAL, model: "small-model" },
            textGenerators: state.endpoint
              ? {
                  [LOCAL]: {
                    kind: "openaiCompatible",
                    baseUrl: "http://127.0.0.1:8080/v1",
                    apiKeyEnv: "",
                    enabled: true,
                  },
                }
              : {},
          },
        },
      ],
    ])) as never,
}));

// Answers each paragraph with a tagged copy of its number. Like the real query, one input keeps
// one result object across renders.
vi.mock(import("~/state/queries"), async (original) => ({
  ...(await original()),
  useReasoningTranslation: ((target: { input: TranslateReasoningInput } | null) => {
    const idle = { error: null, isPending: false, refresh: state.refresh };
    if (target === null) return { ...idle, data: null };
    state.requests.push(target.input);
    if (state.failure !== null) return { ...idle, data: null, error: state.failure };
    const key = JSON.stringify(target.input);
    const data = state.results.get(key) ?? {
      paragraphs: Array.from(
        { length: target.input.paragraphs },
        (_, index) => `[${target.input.language}] paragraph ${index + 1}`,
      ),
    };
    state.results.set(key, data);
    return { ...idle, data };
  }) as never,
}));

const environment = (
  mode: ThinkingTranslationMode,
  { endpoint = true, canOperate = true, failure = null as string | null } = {},
) => {
  state.mode = mode;
  state.endpoint = endpoint;
  state.canOperate = canOperate;
  state.failure = failure;
  state.refresh.mockClear();
  state.requests = [];
  state.results.clear();
};

const block = (text: string, isStreaming: boolean) => (
  <ReasoningTranslation
    environmentId={ENVIRONMENT}
    threadId={ThreadId.make("thread")}
    itemId={TurnItemId.make("reasoning")}
    text={text}
    isStreaming={isStreaming}
    renderText={(markdown) => <p>{markdown}</p>}
  />
);

const requestedParagraphs = () => [...new Set(state.requests.map((input) => input.paragraphs))];

it("translates settled paragraphs on request and asks again only for new ones", async () => {
  environment("onRequest");
  await using screen = await render(block("First.\n\nSecond is still", true));
  expect(state.requests).toEqual([]);

  await screen.getByRole("button", { name: "Translate" }).click();
  await expect.element(screen.getByText("[en] paragraph 1")).toBeVisible();
  // The paragraph still being written stays as written.
  await expect.element(screen.getByText("Second is still")).toBeVisible();

  await screen.rerender(block("First.\n\nSecond is still being written", true));
  expect(requestedParagraphs()).toEqual([1]);

  await screen.rerender(block("First.\n\nSecond.\n\nThird", true));
  expect(requestedParagraphs()).toEqual([1]);
  await screen.getByRole("button", { name: "Translate new text" }).click();
  await expect.element(screen.getByText(/\[en\] paragraph 2/)).toBeVisible();
  expect(requestedParagraphs()).toEqual([1, 2]);

  await screen.getByRole("button", { name: "Show original" }).click();
  await expect.element(screen.getByText(/\[en\] paragraph/)).not.toBeInTheDocument();
  await expect.element(screen.getByText(/^First\./)).toBeVisible();
  await screen.getByRole("button", { name: "Show translation" }).click();
  await expect.element(screen.getByText(/\[en\] paragraph 1/)).toBeVisible();
});

it("follows a streaming block paragraph by paragraph in the interface language", async () => {
  environment("followStreaming");
  await using screen = await render(block("Erst", true), { locale: "zh" });
  expect(state.requests).toEqual([]);

  await screen.rerender(block("Erster Absatz.\n\nZwei", true));
  await expect.element(screen.getByText("[zh] paragraph 1")).toBeVisible();
  await screen.rerender(block("Erster Absatz.\n\nZweiter Absatz wächst", true));
  await screen.rerender(block("Erster Absatz.\n\nZweiter Absatz.", false));
  await expect.element(screen.getByText(/\[zh\] paragraph 2/)).toBeVisible();
  expect(requestedParagraphs()).toEqual([1, 2]);
  expect(state.requests.every((input) => input.language === "zh")).toBe(true);
});

it("offers a retry after a failed translation", async () => {
  environment("onRequest", { failure: "127.0.0.1:8080 returned HTTP 503: model is loading" });
  await using screen = await render(block("First.\n\nSecond.", false));
  await screen.getByRole("button", { name: "Translate" }).click();
  await expect.element(screen.getByText(/model is loading/)).toBeVisible();
  await screen.getByRole("button", { name: "Retry" }).click();
  expect(state.refresh).toHaveBeenCalledTimes(1);
});

it.each([
  ["without a text endpoint", { endpoint: false }],
  ["to a session that cannot operate threads", { canOperate: false }],
])("offers nothing %s", async (_, options) => {
  environment("followStreaming", options);
  // Streaming in follow mode, so an enabled block would ask on its own.
  await using screen = await render(block("First.\n\nSecond.", true));
  await expect.element(screen.getByText(/^First\./)).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Translate" })).not.toBeInTheDocument();
  expect(state.requests).toEqual([]);
});
