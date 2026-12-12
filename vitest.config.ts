import { defineConfig } from "vitest/config";

// Testes de lib rodam em node; os de convex-test (tests/tenancy.test.ts) pedem edge-runtime no próprio arquivo.
export default defineConfig({
  // 20 s: numa máquina ocupada, a primeira carga dos módulos do Convex passa dos 5 s padrão do vitest.
  test: { include: ["tests/**/*.test.ts"], environment: "node", testTimeout: 20_000, hookTimeout: 20_000, server: { deps: { inline: ["convex-test"] } } },
});
