// 40 pedidos reais de dono (fala, gíria, erro de digitação, áudio transcrito) e a ferramenta que tem de
// aparecer na 1ª volta. `antes`: como estava antes das ferramentas de 12/12. Sem chave, só confere que a
// ferramenta existe para o dono; com o modelo real (40 chamadas curtas), confere a escolha:
//   GEMINI_API_KEY=… EVAL_REAL=1 npx vitest run tests/eval/pedidos-do-dono.eval.test.ts
import { describe, expect, it } from "vitest";
import { buildFunctionDeclarations, buildSystemPrompt, toolsFor } from "../../convex/lib/copilot";
import { GEMINI_MODEL } from "../../convex/lib/gemini";

const REAL = process.env.EVAL_REAL === "1" && Boolean(process.env.GEMINI_API_KEY);
type Antes = "funciona" | "mal" | "nao";

/** [pedido, ferramentas aceitas na 1ª volta (buscar o id antes também vale), como era antes]. */
const PEDIDOS: Array<[string, string[], Antes]> = [
  ["bota aquela foto do bolo de ontem", ["midias_biblioteca", "criar_rascunho_post"], "mal"],
  ["amanhã fecho mais cedo, às 3 da tarde, avisa o povo", ["mudar_horario"], "nao"],
  ["quanto vendeu com o link?", ["links_rastreados"], "mal"],
  ["apaga esse post do smash", ["posts_e_metricas", "rejeitar_post"], "mal"],
  ["muda a hora do post de sexta pras 11", ["posts_e_metricas", "reagendar_post"], "mal"],
  ["esse mês foi melhor que o outro?", ["comparar_periodos"], "nao"],
  ["responde a moça que reclamou da demora", ["buscar_avaliacoes"], "mal"],
  ["o que eu posto no dia das mães?", ["datas_do_calendario"], "nao"],
  ["para de postar à noite", ["lembrar_preferencia", "posts_e_metricas"], "mal"],
  ["dia 24 a gente nao abre", ["mudar_horario"], "nao"],
  ["agora nao abro mais de segunda", ["mudar_horario", "perfil_do_negocio"], "nao"],
  ["faz uma promo do combo a 39,90 até domingo com link pra eu ver se da resultado", ["criar_oferta"], "nao"],
  ["acabou a promoção do combo", ["base_conhecimento"], "nao"],
  ["desfaz isso, foi sem querer", ["desfazer"], "nao"],
  ["o que vc sabe fazer?", ["o_que_sei_fazer"], "nao"],
  ["segura o post de amanhã, ainda não solta", ["posts_e_metricas", "rejeitar_post"], "nao"],
  ["cancela o de domingo", ["posts_e_metricas", "rejeitar_post"], "mal"],
  ["mes passado foi bom?", ["comparar_periodos"], "nao"],
  ["tem alguma data boa chegando?", ["datas_do_calendario", "em_alta"], "nao"],
  ["faz um rils do brunch", ["criar_rascunho_post"], "funciona"],
  ["posta as foto de ontem", ["criar_rascunho_post", "midias_biblioteca"], "funciona"],
  ["aprova o do burguer", ["posts_e_metricas", "aprovar_post"], "funciona"],
  ["tira essa hashtag #promo do post do combo", ["posts_e_metricas", "editar_post"], "funciona"],
  ["troca a musica desse reel ai", ["posts_e_metricas", "trocar_musica"], "funciona"],
  ["acabou a costela hj", ["registrar_no_diario"], "funciona"],
  ["qual melhor hora pra postar?", ["melhores_horarios"], "funciona"],
  ["como ta a semana?", ["analytics_instagram", "posts_e_metricas", "resumo_avaliacoes"], "funciona"],
  ["to aparecendo no chatgpt?", ["visibilidade_ia"], "funciona"],
  ["fica de olho na hamburgueria nova da esquina, a Brasa", ["adicionar_concorrente"], "funciona"],
  ["o que tao falando de mim no google", ["buscar_avaliacoes", "resumo_avaliacoes"], "funciona"],
  ["deixa essa foto mais clara", ["melhorar_foto", "midias_biblioteca"], "funciona"],
  ["pode responder os elogio sozinho", ["definir_autonomia"], "funciona"],
  ["me manda o resumo as 9 da noite", ["ajustar_avisos"], "funciona"],
  ["o post ficou pronto?", ["pedidos_recentes", "posts_e_metricas"], "funciona"],
  ["o que eu faço hoje?", ["plano_da_semana", "diario_do_dia"], "funciona"],
  ["muda a cor pra verde escuro", ["ajustar_identidade", "ver_identidade"], "funciona"],
  ["sobre o que eu posto essa semana", ["em_alta", "tendencias"], "funciona"],
  ["quem ta na minha equipe?", ["equipe"], "funciona"],
  ["que horario ta salvo ai da loja?", ["perfil_do_negocio"], "funciona"],
  ["nunca usa emoji nos meus post", ["lembrar_preferencia"], "funciona"],
];

describe("pedidos do dono", () => {
  it("são 40 e toda ferramenta esperada existe para o dono", () => {
    expect(PEDIDOS).toHaveLength(40);
    const names = new Set(toolsFor("dono").map((t) => t.name));
    for (const [pedido, tools] of PEDIDOS) for (const t of tools) expect(names.has(t), `${pedido}: ${t}`).toBe(true);
  });

  it.runIf(REAL)(
    "o modelo real escolhe a ferramenta certa em pelo menos 36",
    async () => {
      const system = buildSystemPrompt({ name: "Burger Real", niche: "hamburgueria", neighborhood: "Centro", city: "Curitiba" }, { role: "dono", channel: "telegram", now: Date.now() });
      const misses: string[] = [];
      for (const [pedido, tools] of PEDIDOS) {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: "user", parts: [{ text: pedido }] }],
            tools: buildFunctionDeclarations(toolsFor("dono")),
            toolConfig: { functionCallingConfig: { mode: "ANY" } },
            generationConfig: { temperature: 0.2, maxOutputTokens: 1024 },
          }),
        });
        const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ functionCall?: { name: string } }> } }> };
        const called = (json.candidates?.[0]?.content?.parts ?? []).flatMap((p) => (p.functionCall ? [p.functionCall.name] : []));
        if (!called.some((c) => tools.includes(c))) misses.push(`${pedido} → ${called.join("+") || `nada (HTTP ${res.status})`}`);
      }
      expect(misses.length, misses.join("\n")).toBeLessThanOrEqual(4);
    },
    300_000,
  );
});
