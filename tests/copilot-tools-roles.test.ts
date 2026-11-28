import { describe, expect, it } from "vitest";
import { TOOLS, toolPerm, toolsFor } from "../convex/lib/copilot";
import { ROLE_CAPABILITIES } from "../convex/lib/permissions";

const names = (role: Parameters<typeof toolsFor>[0]) => toolsFor(role).map((t) => t.name);

describe("ferramentas do copiloto por papel", () => {
  it("toda escrita declara uma capacidade que existe", () => {
    const known = new Set(Object.values(ROLE_CAPABILITIES).flatMap((s) => [...s]));
    for (const t of TOOLS.filter((x) => x.write)) {
      expect(t.perm, t.name).toBeDefined();
      expect(known.has(t.perm!), t.name).toBe(true);
    }
  });

  it("só leitura recebe só leituras", () => {
    expect(toolsFor("leitura").every((t) => !t.write)).toBe(true);
    expect(names("leitura")).toContain("buscar_avaliacoes");
  });

  it("social media publica, mas não responde avaliações nem convida", () => {
    const m = names("marketing");
    expect(m).toEqual(expect.arrayContaining(["aprovar_post", "publicar_agora", "editar_legenda", "criar_rascunho_post"]));
    expect(m).not.toContain("aprovar_resposta");
    expect(m).not.toContain("convidar_pessoa");
  });

  it("atendimento responde avaliações e move OS; só o dono convida", () => {
    expect(names("atendimento")).toEqual(expect.arrayContaining(["aprovar_resposta", "mover_ordem_servico"]));
    expect(names("atendimento")).not.toContain("publicar_agora");
    expect(names("equipe")).not.toContain("convidar_pessoa");
    expect(names("dono")).toContain("convidar_pessoa");
    expect(toolPerm("buscar_avaliacoes")).toBe("dados_ver");
  });
});
