import "@testing-library/jest-dom/vitest";
import { afterAll, afterEach, beforeAll } from "vitest";
import { server } from "@/mocks/server";
import { resetMockTasks } from "@/mocks/handlers";

let restoreFetch: typeof globalThis.fetch | undefined;

beforeAll(() => {
  server.listen({ onUnhandledRequest: "error" });

  // jsdom's AbortSignal does not match Node/undici's native AbortSignal in RequestInit.
  const mswPatchedFetch = globalThis.fetch;
  restoreFetch = mswPatchedFetch;
  globalThis.fetch = (input, init) => {
    if (init && "signal" in init) {
      const rest = { ...init };
      delete rest.signal;
      return mswPatchedFetch(input, rest);
    }
    return mswPatchedFetch(input, init);
  };
});

afterEach(() => {
  server.resetHandlers();
  resetMockTasks();
});

afterAll(() => {
  if (restoreFetch) {
    globalThis.fetch = restoreFetch;
  }
  server.close();
});
