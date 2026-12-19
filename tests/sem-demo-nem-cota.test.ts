import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { neverWentOut } from "../convex/lib/ravi";

describe("o que aconteceu com a primeira cliente (18/12)", () => {
  it("nenhum cartão do chat fala de unidades ou orçamento de uso", () => {
    expect(readFileSync("convex/copilot.ts", "utf8")).not.toMatch(/unidades? do orçamento|orçamento da demo|costText/);
  });
  it("publicação simulada não conta como post no Instagram", () => {
    expect(neverWentOut({ status: "publicado", publishMode: "simulado" })).toBe(true);
    expect(neverWentOut({ status: "publicado", publishMode: "instagram" })).toBe(false);
    expect(neverWentOut({ status: "aprovado" })).toBe(false);
  });
});
