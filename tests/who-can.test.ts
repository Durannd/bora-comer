// L08 · A linha "quem pode" que aparece no lugar das ações que o papel não pode fazer.
import { describe, expect, it } from "vitest";
import { rolesText, whoCanText } from "../lib/who-can";

describe("quem pode", () => {
  it("lista os papéis com a capacidade, sem o convidado legado", () => {
    expect(rolesText("avaliacoes_responder")).toBe("Dono, Gerente e Atendimento");
    expect(whoCanText("midia_enviar")).toBe("Quem pode enviar fotos e vídeos: Dono, Gerente, Social media e Operação.");
  });

  it("capacidade só do dono vira uma frase curta", () => {
    expect(whoCanText("membros_gerir")).toBe("Só o dono pode gerenciar a equipe.");
  });
});
