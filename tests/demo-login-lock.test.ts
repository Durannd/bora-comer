// @vitest-environment edge-runtime
/// <reference types="vite/client" />
// A conta de demonstração é compartilhada: os erros de senha de uma pessoa não podem trancar as outras.
import { convexTest } from "convex-test";
import { exportPKCS8, generateKeyPair } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { DEMO_LOGIN, isDemoPassword } from "../lib/demo-login";

const modules = import.meta.glob("../convex/**/*.ts");

beforeEach(async () => {
  const { privateKey } = await generateKeyPair("RS256", { extractable: true });
  vi.stubEnv("JWT_PRIVATE_KEY", await exportPKCS8(privateKey));
  vi.stubEnv("CONVEX_SITE_URL", "https://teste.convex.site");
  vi.stubEnv("SITE_URL", "https://teste.exemplo");
});
afterEach(() => vi.unstubAllEnvs());

describe("login da demonstração", () => {
  it("muitas senhas erradas não bloqueiam quem entra com a senha certa", async () => {
    const t = convexTest(schema, modules);
    await t.action(internal.demoLogin.ensureAccount, {});
    const enter = (password: string) =>
      t.action(api.auth.signIn, { provider: "password", params: { flow: "signIn", email: DEMO_LOGIN.email, password } });
    for (let i = 0; i < 12; i++) await expect(enter(`errada-${i}`)).rejects.toThrow();
    const out = await enter(DEMO_LOGIN.password);
    expect(out.tokens?.token).toBeTruthy();
  }, 60000);

  it("só a senha pública exata passa", () => {
    expect(isDemoPassword(DEMO_LOGIN.password)).toBe(true);
    for (const x of ["", undefined, null, DEMO_LOGIN.password.toUpperCase(), [DEMO_LOGIN.password]]) expect(isDemoPassword(x)).toBe(false);
  });
});
