import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { atividades, investigacoes } from "@/db/schema";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

const etapas = ["fila", "pesquisa", "redes", "dados", "video", "revisao"];
const descricoes: Record<string, string> = {
  pesquisa: "Pesquisa de mercado iniciada manualmente.",
  redes: "Pesquisa de mercado concluída. Triagem de redes sociais iniciada.",
  dados: "Coleta de redes concluída. Estruturação de dados iniciada.",
  video: "Dados organizados. Produção do roteiro e vídeo iniciada.",
  revisao: "Produção concluída. Aguardando revisão humana, direitos e autorização.",
};

export async function PATCH(
  requisicao: Request,
  contexto: { params: Promise<{ id: string }> },
) {
  if (!(await getChatGPTUser())) return Response.json({ erro: "Sem acesso." }, { status: 401 });
  const { id } = await contexto.params;
  const corpo = (await requisicao.json().catch(() => ({}))) as { acao?: string };
  if (corpo.acao !== "avancar") return Response.json({ erro: "Ação inválida." }, { status: 400 });

  const db = getDb();
  const [trabalho] = await db.select().from(investigacoes).where(eq(investigacoes.id, id)).limit(1);
  if (!trabalho) return Response.json({ erro: "Investigação não encontrada." }, { status: 404 });
  const indice = etapas.indexOf(trabalho.etapa);
  if (indice < 0 || indice >= etapas.length - 1) {
    return Response.json({ erro: "A etapa final exige revisão e publicação manual." }, { status: 409 });
  }
  const etapa = etapas[indice + 1];
  const agora = new Date().toISOString();
  await db.batch([
    db.update(investigacoes).set({ etapa, atualizadoEm: agora }).where(eq(investigacoes.id, id)),
    db.insert(atividades).values({
      id: crypto.randomUUID(),
      investigacaoId: id,
      agente: etapa === "revisao" ? "gerente" : etapa,
      descricao: descricoes[etapa],
      criadoEm: agora,
    }),
  ]);
  return Response.json({ etapa }, { headers: { "Cache-Control": "no-store" } });
}
