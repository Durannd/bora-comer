import { describe, expect, it } from "vitest";
import { catalogGroups, compareCatalogPresentation, normalizeCatalogPresentation } from "../convex/lib/catalogPresentation";

describe("apresentação do catálogo", () => {
  it("limpa categoria e tags sem inventar dados", () => {
    expect(normalizeCatalogPresentation({ category: "  Pratos   da casa  ", tags: ["da casa", "da casa", " vegano ", ""], featured: true })).toEqual({
      category: "Pratos da casa",
      tags: ["da casa", "vegano"],
      featured: true,
    });
    expect(normalizeCatalogPresentation({ category: "", tags: "x" })).toEqual({});
  });

  it("ordena destaque, ordem manual e recência de forma estável", () => {
    const items = [
      { name: "Comum", createdAt: 3 },
      { name: "Manual", sortOrder: 1, createdAt: 1 },
      { name: "Destaque", featured: true, createdAt: 0 },
    ];
    expect([...items].sort(compareCatalogPresentation).map((item) => item.name)).toEqual(["Destaque", "Manual", "Comum"]);
  });

  it("agrupa categorias preservando itens sem categoria", () => {
    const groups = catalogGroups([
      { name: "A", category: "Lanches" },
      { name: "B", category: "Lanches" },
      { name: "C" },
    ]);
    expect(groups.map((group) => [group.category ?? "sem", group.items.length])).toEqual([["Lanches", 2], ["sem", 1]]);
  });
});
