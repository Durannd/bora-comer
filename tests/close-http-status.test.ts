import { describe, expect, it } from "vitest";
import { closeFailureStatus } from "../lib/close-server";

describe("status HTTP do Ravi Close", () => {
  it("separa validação, recurso ausente, conflito e limite", () => {
    expect(closeFailureStatus("Escolha uma quantidade inteira entre 1 e 20.")).toBe(400);
    expect(closeFailureStatus("Item não encontrado.")).toBe(404);
    expect(closeFailureStatus("Este item está reservado em checkouts abertos agora.")).toBe(409);
    expect(closeFailureStatus("Este item já tem muitos checkouts abertos. Tente de novo em alguns minutos.")).toBe(429);
    expect(closeFailureStatus("Não deu para criar o checkout agora.")).toBe(502);
  });
});
