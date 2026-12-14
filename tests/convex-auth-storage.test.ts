import { afterEach, describe, expect, it, vi } from "vitest";
import { clearStoredConvexSession, hasStoredConvexSession } from "../lib/convex-auth-storage";

const CURRENT_URL = "https://hearty-sturgeon-375.convex.cloud";
const CURRENT_KEY = "__convexAuthJWT_httpsheartysturgeon375convexcloud";
const CURRENT_REFRESH = "__convexAuthRefreshToken_httpsheartysturgeon375convexcloud";
const OLD_KEY = "__convexAuthJWT_httpswonderfulmarten999convexcloud";

function installStorage(initial: Record<string, string>) {
  const data = new Map(Object.entries(initial));
  const localStorage = {
    get length() {
      return data.size;
    },
    key: (index: number) => [...data.keys()][index] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    clear: () => data.clear(),
  };
  vi.stubGlobal("window", { localStorage });
  return data;
}

describe("sessão local do Convex Auth", () => {
  const originalUrl = process.env.NEXT_PUBLIC_CONVEX_URL;

  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_CONVEX_URL;
    else process.env.NEXT_PUBLIC_CONVEX_URL = originalUrl;
  });

  it("reconhece só a sessão do deployment atual e limpa JWT junto do refresh token", () => {
    process.env.NEXT_PUBLIC_CONVEX_URL = CURRENT_URL;
    const data = installStorage({ [CURRENT_KEY]: "jwt", [CURRENT_REFRESH]: "refresh", [OLD_KEY]: "jwt-antigo" });
    expect(hasStoredConvexSession()).toBe(true);

    clearStoredConvexSession();
    expect(data.has(CURRENT_KEY)).toBe(false);
    expect(data.has(CURRENT_REFRESH)).toBe(false);
    expect(data.has(OLD_KEY)).toBe(true);
    expect(hasStoredConvexSession()).toBe(false);
  });

  it("token de deployment antigo não segura a tela autenticada depois da migração", () => {
    process.env.NEXT_PUBLIC_CONVEX_URL = CURRENT_URL;
    installStorage({ [OLD_KEY]: "jwt-antigo" });
    expect(hasStoredConvexSession()).toBe(false);
  });
});
