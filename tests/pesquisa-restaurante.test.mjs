import { strict as assert } from "node:assert";
import test from "node:test";
import { pesquisarRestaurante } from "../lib/pesquisa-restaurante.ts";

test("Theo consulta a Tavily, estrutura o relatório e preserva as referências", async () => {
  const fetchOriginal = globalThis.fetch;
  const chamadas = [];

  globalThis.fetch = async (url, opcoes) => {
    chamadas.push({ url: String(url), dados: JSON.parse(String(opcoes?.body)) });
    if (chamadas.length === 1) {
      return Response.json({ results: [
        { title: "Café Exemplo", url: "https://restaurante.exemplo/cardapio", content: "Endereço confirmado e cardápio disponível." },
        { title: "Mapa", url: "https://www.google.com/maps/place/exemplo", content: "Avaliações" },
      ] });
    }
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({
      resumo: "Site oficial identificado.",
      localizacao: "Curitiba, PR",
      cardapio: "Disponível no site oficial.",
      pontosPositivos: ["Cardápio público"],
      pontosAtencao: ["Horários a confirmar"],
    }) }] } }] });
  };

  try {
    const resultado = await pesquisarRestaurante("gemini-simulada", "tavily-simulada", "Café Exemplo", "Curitiba, PR");
    assert.equal(chamadas.length, 2);
    assert.equal(chamadas[0].url, "https://api.tavily.com/search");
    assert.equal(chamadas[0].dados.search_depth, "basic");
    assert.match(chamadas[1].url, /gemini-3\.1-flash-lite/);
    assert.equal(chamadas[1].dados.tools, undefined);
    assert.deepEqual(resultado.referencias, [{ titulo: "Café Exemplo", url: "https://restaurante.exemplo/cardapio" }]);
    assert.equal(resultado.sugestoesBusca, "");
    assert.deepEqual(resultado.pontosPositivos, ["Cardápio público"]);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("Theo explica a limitação gratuita da Tavily", async () => {
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async () => Response.json({}, { status: 429 });

  try {
    await assert.rejects(
      pesquisarRestaurante("gemini-simulada", "tavily-simulada", "Café Exemplo", "Curitiba, PR"),
      /limite gratuito/,
    );
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});
