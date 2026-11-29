import { describe, expect, it } from "vitest";
import { sparkPath } from "../components/design/kpi";

describe("minigráfico", () => {
  it("menos de 2 pontos não desenha", () => {
    expect(sparkPath([])).toBe("");
    expect(sparkPath([3])).toBe("");
  });
  it("série constante fica numa linha reta, sem NaN", () => {
    const d = sparkPath([2, 2, 2]);
    expect(d).not.toContain("NaN");
    expect(new Set(d.match(/ (\d+\.\d)/g))).toHaveProperty("size", 1);
  });
  it("o maior valor fica no topo e o menor embaixo", () => {
    expect(sparkPath([0, 10], 96, 28)).toBe("M0.0 26.0 L96.0 2.0");
  });
});
