import { describe, expect, it } from "vitest";
import { KIT_TIMEOUT_MS, kitStatus, portraitArrived } from "../lib/portrait-progress";

describe("retrato chegando pelo banco (D11)", () => {
  it("só conta como pronto quando aparece um neutro novo", () => {
    expect(portraitArrived(null, null)).toBe(false);
    expect(portraitArrived(null, "https://x/neutro-novo")).toBe(true);
    expect(portraitArrived("https://x/antigo", "https://x/antigo")).toBe(false);
    expect(portraitArrived("https://x/antigo", "https://x/novo")).toBe(true);
    // A cara mudou no meio: o retrato some (null) e isso não é "pronto".
    expect(portraitArrived("https://x/antigo", null)).toBe(false);
  });

  it("kit de rosto: preparando, depois atrasado; some quando o kit chega", () => {
    expect(kitStatus(null, false, 1000)).toBeNull();
    expect(kitStatus(1000, false, 1000 + 30_000)).toBe("preparando");
    expect(kitStatus(1000, false, 1000 + KIT_TIMEOUT_MS)).toBe("atrasado");
    expect(kitStatus(1000, true, 1000 + 30_000)).toBeNull();
  });
});
