import { getChatGPTUser } from "@/app/chatgpt-auth";
import { getDb } from "@/db";
import { atividades, cotasPesquisa, fontes, investigacoes, pesquisas } from "@/db/schema";
import { env } from "cloudflare:workers";
import { desc, eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

const resposta = (dados: unknown, status = 200) =>
  Response.json(dados, { status, headers: { "Cache-Control": "no-store" } });

export async function GET() {
  const usuario = await getChatGPTUser();
  if (!usuario) return resposta({ erro: "Acesso não autenticado." }, 401);
  try {
    const db = getDb();
    const periodo = `tavily-gemini:${new Date().toISOString().slice(0, 7)}`;
    const [trabalhos, historico, referencias, pesquisasRealizadas, cota] = await Promise.all([
      db.select().from(investigacoes).orderBy(desc(investigacoes.criadoEm)).limit(50),
      db.select().from(atividades).orderBy(desc(atividades.criadoEm)).limit(60),
      db.select().from(fontes).orderBy(desc(fontes.criadoEm)).limit(100),
      db.select().from(pesquisas).orderBy(desc(pesquisas.criadoEm)).limit(50),
      db.select().from(cotasPesquisa).where(eq(cotasPesquisa.periodo, periodo)).limit(1),
    ]);
    const geminiConfigurado = Boolean((env as { GEMINI_API_KEY?: string }).GEMINI_API_KEY);
    const tavilyConfigurada = Boolean((env as { TAVILY_API_KEY?: string }).TAVILY_API_KEY);
    return resposta({
      trabalhos, historico, referencias, pesquisas: pesquisasRealizadas,
      conexao: { geminiConfigurado, tavilyConfigurada, limiteMensal: 10, usadasNoMes: cota[0]?.quantidade ?? 0 },
    });
  } catch {
    return resposta({ erro: "O banco de dados ainda não está disponível." }, 503);
  }
}

export async function POST(requisicao: Request) {
  if (!(await getChatGPTUser())) return resposta({ erro: "Acesso não autenticado." }, 401);
  let corpo: { restaurante?: unknown; cidade?: unknown };
  try {
    corpo = await requisicao.json();
  } catch {
    return resposta({ erro: "Dados inválidos." }, 400);
  }
  const restaurante = String(corpo.restaurante ?? "").trim().slice(0, 120);
  const cidade = String(corpo.cidade ?? "Curitiba, PR").trim().slice(0, 100);
  if (restaurante.length < 3 || cidade.length < 2) {
    return resposta({ erro: "Informe o restaurante e a cidade." }, 400);
  }
  const agora = new Date().toISOString();
  const trabalho = {
    id: crypto.randomUUID(),
    restaurante,
    cidade,
    etapa: "fila",
    criadoEm: agora,
    atualizadoEm: agora,
  };
  try {
    const db = getDb();
    await db.batch([
      db.insert(investigacoes).values(trabalho),
      db.insert(atividades).values({
        id: crypto.randomUUID(),
        investigacaoId: trabalho.id,
        agente: "gerente",
        descricao: `Investigação de ${restaurante} recebida. Aguardando pesquisa autorizada.`,
        criadoEm: agora,
      }),
    ]);
    return resposta({ trabalho }, 201);
  } catch {
    return resposta({ erro: "Não foi possível salvar a investigação." }, 503);
  }
}
