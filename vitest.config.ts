import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Testes de lib rodam em node; os de convex-test (tests/tenancy.test.ts) pedem edge-runtime no próprio arquivo.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./", import.meta.url)) } },
  test: { include: ["tests/**/*.test.ts"], environment: "node", server: { deps: { inline: ["convex-test"] } } },
});
