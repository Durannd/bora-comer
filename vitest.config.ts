import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Testes de lib rodam em node; os de convex-test (tests/tenancy.test.ts) pedem edge-runtime no próprio arquivo.
// O primeiro teste de cada arquivo ponta a ponta paga o carregamento de todo o backend: em máquina carregada
// (ou no CI) isso passa dos 5 s padrão do vitest, então o teto é 30 s.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    hookTimeout: 30_000,
    server: { deps: { inline: ["convex-test"] } },
  },
});
