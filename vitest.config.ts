import { defineConfig } from "vitest/config";

// Testes de lib rodam em node; os de convex-test (tests/tenancy.test.ts) pedem edge-runtime no próprio arquivo.
export default defineConfig({
  test: { include: ["tests/**/*.test.ts"], environment: "node", server: { deps: { inline: ["convex-test"] } } },
});
