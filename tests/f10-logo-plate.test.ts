// F10 · N-07: logo escura em tema escuro ganha placa clara; logo que aparece no fundo usa o fundo do tema.
import { describe, expect, it } from "vitest";
import { logoAverageColor, logoHidesOn, logoPlateColor } from "../convex/lib/brandKit";

const pixels = (rgba: number[], n: number) => Array.from({ length: n }, () => rgba).flat();

describe("N-07: placa atrás da logo", () => {
  it("cor média só dos pixels visíveis", () => {
    expect(logoAverageColor([...pixels([40, 20, 60, 255], 3), ...pixels([255, 255, 255, 0], 5)])).toBe("#28143C");
    expect(logoAverageColor(pixels([0, 0, 0, 0], 4))).toBeNull();
  });

  it("logo roxo-escuro no tema Noite: placa clara", () => {
    expect(logoPlateColor("#28143C", "#15131B")).toBe("#FFFFFF");
    expect(logoHidesOn("#28143C", ["#15131B"])).toBe(true);
  });

  it("logo que aparece no fundo do tema: a placa é o próprio fundo", () => {
    expect(logoPlateColor("#28143C", "#FFF7EE")).toBe("#FFF7EE");
    expect(logoPlateColor("#F59E0B", "#15131B")).toBe("#15131B");
    expect(logoPlateColor(null, "#15131B")).toBe("#15131B");
  });

  it("logo branca em fundo claro: placa escura", () => {
    expect(logoPlateColor("#FAFAFA", "#FFFFFF")).not.toBe("#FFFFFF");
  });
});
