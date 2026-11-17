import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { atividades, fontes, investigacoes } from "@/db/schema";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function POST(
  requisicao: Request,
  contexto: { params: Promise<{ id: string }> },
) {
  if (!(await getChatGPTUser())) return Response.json({ erro: "Sem acesso." }, { status: 401 });
  const { id } = await contexto.params;
  const corpo = (await requisicao.json().catch(() => ({}))) as Record<string, unknown>;
  const url = String(corpo.url ?? "").trim().slice(0, 800);
  const observacao = String(corpo.observacao ?? "").trim().slice(0, 600);
  const plataforma = String(corpo.plataforma ?? "Outra fonte").slice(0, 60);
  const sentimento = String(corpo.sentimento ?? "neutro");
  const permissao = String(corpo.permissao ?? "link");
  if (!/^https:\/\/[^\s]+$/i.test(url) || observacao.length < 5) {
    return Response.json({ erro: "Informe um link HTTPS e uma observação original." }, { status: 400 });
  }
  if (!["positivo", "negativo", "neutro"].includes(sentimento) || !["link", "autorizado"].includes(permissao)) {
    return Response.json({ erro: "Classificação inválida." }, { status: 400 });
  }
  const db = getDb();
  const [trabalho] = await db.select({ id: investigacoes.id }).from(investigacoes).where(eq(investigacoes.id, id)).limit(1);
  if (!trabalho) return Response.json({ erro: "Investigação não encontrada." }, { status: 404 });
  const agora = new Date().toISOString();
  const fonte = { id: crypto.randomUUID(), investigacaoId: id, plataforma, url, observacao, sentimento, permissao, criadoEm: agora };
  await db.batch([
    db.insert(fontes).values(fonte),
    db.insert(atividades).values({
      id: crypto.randomUUID(),
      investigacaoId: id,
      agente: "dados",
      descricao: `Referência de ${plataforma} adicionada manualmente.`,
      criadoEm: agora,
    }),
  ]);
  return Response.json({ fonte }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
