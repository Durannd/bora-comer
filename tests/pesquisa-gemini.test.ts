import { strict as assert } from "node:assert";
import test from "node:test";
import { pesquisarRestaurante } from "../lib/pesquisa-gemini.ts";

test("Theo consulta o Google e estrutura o dossiê sem publicar", async () => {
  const fetchOriginal = globalThis.fetch;
  const chamadas: Array<Record<string, unknown>> = [];

  globalThis.fetch = async (_url, opcoes) => {
    chamadas.push(JSON.parse(String(opcoes?.body)) as Record<string, unknown>);
    const dados = chamadas.length === 1 ? {
      candidates: [{
        content: { parts: [{ text: "O site oficial publica o endereço e o cardápio." }] },
        groundingMetadata: {
          webSearchQueries: ["Café Exemplo cardápio site oficial"],
          groundingChunks: [{ web: { title: "Café Exemplo", uri: "https://restaurante.exemplo/cardapio" } }],
          searchEntryPoint: { renderedContent: "<div>Pesquisar no Google</div>" },
        },
      }],
    } : {
      candidates: [{ content: { parts: [{ text: JSON.stringify({
        resumo: "Site oficial identificado.",
        localizacao: "Curitiba, PR",
        cardapio: "Disponível no site oficial.",
        pontosPositivos: ["Cardápio público"],
        pontosAtencao: ["Horários a confirmar"],
      }) }] } }],
    };
    return Response.json(dados);
  };

  try {
    const resultado = await pesquisarRestaurante("chave-simulada", "Café Exemplo", "Curitiba, PR");
    assert.equal(chamadas.length, 2);
    assert.deepEqual(chamadas[0].tools, [{ googleSearch: {} }]);
    assert.equal(resultado.referencias[0].url, "https://restaurante.exemplo/cardapio");
    assert.match(resultado.sugestoesBusca, /Pesquisar no Google/);
    assert.deepEqual(resultado.pontosPositivos, ["Cardápio público"]);
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});

test("Theo explica o limite gratuito quando a API retorna 429", async () => {
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async () => Response.json({}, { status: 429 });

  try {
    await assert.rejects(
      pesquisarRestaurante("chave-simulada", "Café Exemplo", "Curitiba, PR"),
      /limite gratuito/,
    );
  } finally {
    globalThis.fetch = fetchOriginal;
  }
});
