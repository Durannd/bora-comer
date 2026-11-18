import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { atividades, cotasPesquisa, investigacoes, pesquisas } from "@/db/schema";
import { pesquisarRestaurante } from "@/lib/pesquisa-restaurante";
import { env } from "cloudflare:workers";
import { and, eq, lt, sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

const LIMITE_MENSAL = 10;
const resposta = (dados: unknown, status = 200) => Response.json(dados, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(_requisicao: Request, contexto: { params: Promise<{ id: string }> }) {
  if (!(await getChatGPTUser())) return resposta({ erro: "Acesso não autenticado." }, 401);

  const chaveGemini = (env as { GEMINI_API_KEY?: string }).GEMINI_API_KEY;
  const chaveTavily = (env as { TAVILY_API_KEY?: string }).TAVILY_API_KEY;
  if (!chaveGemini || !chaveTavily) return resposta({ erro: "Configure as chaves GEMINI_API_KEY e TAVILY_API_KEY no servidor antes da pesquisa. Nenhuma solicitação foi enviada." }, 503);

  const { id } = await contexto.params;
  const db = getDb();
  const [investigacao] = await db.select().from(investigacoes).where(eq(investigacoes.id, id)).limit(1);
  if (!investigacao) return resposta({ erro: "Investigação não encontrada." }, 404);
  if (!["fila", "pesquisa"].includes(investigacao.etapa)) {
    return resposta({ erro: "Esta investigação já passou da fase de pesquisa." }, 409);
  }

  const agora = new Date().toISOString();
  const reserva = await db.insert(pesquisas).values({
    id: crypto.randomUUID(), investigacaoId: id, estado: "processando", criadoEm: agora, atualizadoEm: agora,
  }).onConflictDoNothing().returning({ id: pesquisas.id });

  if (!reserva.length) {
    const retomada = await db.update(pesquisas)
      .set({ estado: "processando", erro: null, atualizadoEm: agora })
      .where(and(eq(pesquisas.investigacaoId, id), eq(pesquisas.estado, "erro")))
      .returning({ id: pesquisas.id });
    if (!retomada.length) return resposta({ erro: "Esta investigação já possui uma pesquisa em andamento ou concluída." }, 409);
  }

  const periodo = `tavily-gemini:${agora.slice(0, 7)}`;
  const quota = await db.insert(cotasPesquisa).values({ periodo, quantidade: 1 })
    .onConflictDoUpdate({
      target: cotasPesquisa.periodo,
      set: { quantidade: sql`${cotasPesquisa.quantidade} + 1` },
      setWhere: lt(cotasPesquisa.quantidade, LIMITE_MENSAL),
    }).returning({ quantidade: cotasPesquisa.quantidade });

  if (!quota.length) {
    await db.update(pesquisas).set({ estado: "erro", erro: "Limite mensal de 10 pesquisas atingido.", atualizadoEm: agora }).where(eq(pesquisas.investigacaoId, id));
    return resposta({ erro: "Limite mensal de 10 pesquisas atingido. Nenhuma nova chamada foi enviada." }, 429);
  }

  await db.batch([
    db.update(investigacoes).set({ etapa: "pesquisa", atualizadoEm: agora }).where(eq(investigacoes.id, id)),
    db.insert(atividades).values({
      id: crypto.randomUUID(), investigacaoId: id, agente: "gerente",
      descricao: `Maya encaminhou ${investigacao.restaurante} para pesquisa real do Theo.`, criadoEm: agora,
    }),
  ]);

  try {
    const resultado = await pesquisarRestaurante(chaveGemini, chaveTavily, investigacao.restaurante, investigacao.cidade);
    const concluidoEm = new Date().toISOString();
    await db.batch([
      db.update(pesquisas).set({
        estado: "concluido", resumo: resultado.resumo, localizacao: resultado.localizacao, unidades: JSON.stringify(resultado.unidades),
        cardapio: resultado.cardapio, sugestoesBusca: resultado.sugestoesBusca, pontosPositivos: JSON.stringify(resultado.pontosPositivos),
        pontosAtencao: JSON.stringify(resultado.pontosAtencao), referencias: JSON.stringify(resultado.referencias),
        erro: null, atualizadoEm: concluidoEm,
      }).where(eq(pesquisas.investigacaoId, id)),
      db.insert(atividades).values({
        id: crypto.randomUUID(), investigacaoId: id, agente: "pesquisa",
        descricao: `Theo concluiu a pesquisa web com ${resultado.referencias.length} fontes para revisão humana.`, criadoEm: concluidoEm,
      }),
    ]);
    return resposta({ concluido: true, fontes: resultado.referencias.length });
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : "Falha inesperada durante a pesquisa.";
    const falhaEm = new Date().toISOString();
    await db.batch([
      db.update(pesquisas).set({ estado: "erro", erro: mensagem, atualizadoEm: falhaEm }).where(eq(pesquisas.investigacaoId, id)),
      db.insert(atividades).values({
        id: crypto.randomUUID(), investigacaoId: id, agente: "pesquisa",
        descricao: `Theo não concluiu a pesquisa. Verifique o erro no dossiê.`, criadoEm: falhaEm,
      }),
    ]);
    return resposta({ erro: mensagem }, 502);
  }
}
