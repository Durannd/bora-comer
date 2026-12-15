import { describe, expect, it } from "vitest";
import { checkoutEnabledFor, storeModeOf, storeThemeOf } from "../convex/lib/storefront";

describe("configuração da vitrine", () => {
  it("usa balcão suave e modo venda como compatibilidade", () => {
    expect(storeThemeOf(null)).toEqual({ template: "balcao", motion: "suave" });
    expect(storeModeOf(null)).toBe("venda");
  });

  it("ignora valores legados inválidos sem quebrar a loja", () => {
    expect(storeThemeOf({ storeTheme: { template: "inexistente" as never, motion: "rapido" as never } })).toEqual({ template: "balcao", motion: "suave" });
    expect(storeModeOf({ storeMode: "outro" as never })).toBe("venda");
  });

  it("checkout depende do modo venda e da carteira", () => {
    expect(checkoutEnabledFor({ storeMode: "venda", salesWallet: { address: "x" } })).toBe(true);
    expect(checkoutEnabledFor({ storeMode: "venda" })).toBe(false);
    expect(checkoutEnabledFor({ storeMode: "vitrine", salesWallet: { address: "x" } })).toBe(false);
  });
});
