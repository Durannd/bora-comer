// Filtro de palavrão da conta de exemplo: a lista não deixa passar disfarce nem barra texto de comércio.
import { describe, expect, it } from "vitest";
import { temPalavrao } from "../convex/lib/ofensa";

describe("temPalavrao", () => {
  it.each(["que porra é essa", "PORRRRA", "p.o.r.r.a", "p o r r a", "c@r4lho de burger", "vai tomar no cu", "#burgerfodase", "filho da puta", "#filhodaputa", "seu otário", "b u c e t a", "bucetta", "m3rd4", "cuzão"])("barra: %s", (t) => {
    expect(temPalavrao(t)).toBe(true);
  });
  it.each([
    "Smash duplo por R$ 35 só hoje, piá?",
    "Bateu a fome por aí? Chama no WhatsApp 41 99999-0000",
    "Cupuaçu, cuscuz, cural e curau",
    "Disputa de sabores: o deputado dos burgers",
    "Reputação de quem computa cada pedido",
    "A massa rola no forno, pão na chapa e pau de canela",
    "Porção de batata a partir das 18h",
    "Banho e tosa do seu cachorro, sem esforço",
    "Picanha e piranha frita no cardápio",
    "Aberto de 2ª a 6ª, das 11h30 às 15h",
  ])("deixa passar: %s", (t) => {
    expect(temPalavrao(t)).toBe(false);
  });
});
