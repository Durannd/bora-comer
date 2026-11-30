import { describe, expect, it } from "vitest";
import {
  brtDay,
  dropFailedClaims,
  emptyAnswerFallback,
  failedActionLine,
  nextOpenDay,
  NOT_DONE_YET,
  openingHoursNote,
  ownerError,
  summarizeResult,
} from "../convex/lib/copilot";
import { openingHoursFromFacts } from "../convex/lib/openingHours";
import { deniedMessage } from "../convex/lib/permissions";

// QA 30/11 (gaps do chat): A1, A5, M9, M10.

describe("A1 · pedido de mudança sem nenhuma ferramenta de escrita", () => {
  const reads = [{ name: "detalhe_post", status: "ok" }];

  it("'Coloquei na legenda' sem ferramenta sai e entra o aviso honesto", () => {
    const out = dropFailedClaims("Pronto! Coloquei na legenda que abrimos domingo.", reads, false, "coloca na legenda que abrimos domingo");
    expect(out).toBe(NOT_DONE_YET);
  });

  it("'Respondi a avaliação do João' sem ferramenta: a parte útil fica, o 'feito' sai", () => {
    const out = dropFailedClaims(
      "Respondi a avaliação do João agradecendo a visita. Ele deu 5 estrelas para o atendimento.",
      [],
      false,
      "responde a avaliação do João",
    );
    expect(out).not.toMatch(/Respondi/);
    expect(out).toMatch(/Ele deu 5 estrelas/);
    expect(out).toMatch(/Ainda não fiz isso\. Quer que eu faça\?$/);
  });

  it("pedido educado com infinitivo também conta", () => {
    for (const q of ["pode colocar na legenda que abrimos domingo?", "consegue trocar o título?", "quero mudar a legenda", "dá pra responder o João?"])
      expect(dropFailedClaims("Pronto! Troquei.", [], false, q), q).toBe(NOT_DONE_YET);
  });

  it("foto com legenda (guardada pelo servidor): 'Guardei' não vira alegação", () => {
    const t = "Guardei o vídeo na sua galeria.";
    expect(dropFailedClaims(t, [], false, "Mandei um vídeo pela biblioteca do WhatsApp com esta legenda: coloca no post de sexta")).toBe(t);
  });

  it("já termina perguntando: o aviso vem antes, sem 2ª pergunta", () => {
    const out = dropFailedClaims("Anotei que a casa abre domingo. Quer que eu avise a Nina?", [], false, "anota que abrimos domingo");
    expect(out).toBe("Ainda não fiz isso.\n\nQuer que eu avise a Nina?");
  });

  it("com escrita feita, cartão ou proposta, nada muda", () => {
    const t = "Coloquei na legenda que abrimos domingo.";
    const q = "coloca na legenda que abrimos domingo";
    expect(dropFailedClaims(t, [{ name: "editar_legenda", status: "confirmada" }], false, q)).toBe(t);
    expect(dropFailedClaims(t, [{ name: "editar_legenda", status: "aguardando_confirmacao" }], false, q)).toBe(t);
    expect(dropFailedClaims(t, [], true, q)).toBe(t);
  });

  it("consulta não é cortada: pergunta, relato do passado, particípio de estado, negação", () => {
    const q = "coloca na legenda que abrimos domingo";
    for (const t of [
      "O post da pizza está agendado para sexta às 19h.",
      "Ontem respondi 3 avaliações pela autonomia.",
      "Não coloquei nada ainda: quer que eu mude a legenda?",
      "Quer que eu coloque isso na legenda?",
    ])
      expect(dropFailedClaims(t, reads, false, q), t).toBe(t);
    // Pergunta de leitura (sem imperativo): fica como está, mesmo com "respondi".
    const answer = "Respondi 12 avaliações esta semana.";
    expect(dropFailedClaims(answer, reads, false, "quantas avaliações você respondeu?")).toBe(answer);
    // Sem a pergunta (chamadas antigas): comportamento anterior.
    expect(dropFailedClaims("Coloquei na legenda.", reads)).toBe("Coloquei na legenda.");
  });
});

describe("A5 · erro da ferramenta em texto de dono", () => {
  it("corta a dica para o modelo", () => {
    expect(ownerError("esse post ainda não foi aprovado; pergunte para quando ele quer agendar")).toBe("esse post ainda não foi aprovado");
    expect(ownerError("tendência não encontrada; use um id de tendencias")).toBe("tendência não encontrada");
    expect(ownerError("essa avaliação não tem rascunho; proponha o texto da resposta")).toBe("essa avaliação não tem rascunho");
    expect(ownerError("texto vazio: anote só o que o dono contou")).toBe("texto vazio");
    expect(ownerError("para publicar já, chame publicar_agora")).toBe("");
    expect(ownerError("o dono pediu o link do post, não o link de WhatsApp: se publicado, mande o link")).toBe("");
  });

  it("status vira palavra e o motivo do dono fica inteiro", () => {
    expect(ownerError("esse post não está aguardando aprovação (status: publicado)")).toBe(
      "esse post não está aguardando aprovação: ele já foi publicado",
    );
    expect(ownerError("a Nina ainda está escolhendo as músicas deste Reel; tente de novo em instantes")).toBe(
      "a Nina ainda está escolhendo as músicas deste Reel; tente de novo em instantes",
    );
    expect(ownerError("hora inválida (0 a 23)")).toBe("hora inválida (0 a 23)");
    // Recusa de papel continua inteira (não vira "tente de novo").
    for (const role of ["atendimento", "operacao", "leitura"] as const)
      for (const cap of ["conteudo_criar", "avaliacoes_responder"] as const) {
        const msg = deniedMessage(role, cap);
        expect(ownerError(msg), msg).toBe(msg.replace(/[.!\s]+$/, ""));
      }
    expect(ownerError("Só o dono do negócio pode fazer isso.")).toBe("Só o dono do negócio pode fazer isso");
  });

  it("texto de reserva e linha de falha sem instrução", () => {
    expect(emptyAnswerFallback(false, { tool: "reagendar_post", erro: "esse post ainda não foi aprovado; pergunte para quando ele quer agendar" })).toBe(
      "Não consegui reagendar o post: esse post ainda não foi aprovado.",
    );
    expect(emptyAnswerFallback(false, { tool: "reagendar_post", erro: "para publicar já, chame publicar_agora" })).toBe(
      "Não consegui reagendar o post agora, nada mudou.",
    );
    expect(failedActionLine("aprovar_resposta", "essa avaliação não tem rascunho; proponha o texto da resposta")).toBe(
      "Não consegui preparar a resposta: essa avaliação não tem rascunho.",
    );
  });
});

describe("M9 · datas do chat em Brasília", () => {
  it("23:59 de sexta em Brasília (02:59Z de sábado) continua sexta", () => {
    expect(brtDay(Date.parse("2026-12-05T02:59:00Z"))).toBe("2026-12-04");
    expect(brtDay(Date.parse("2026-12-05T03:00:00Z"))).toBe("2026-12-05");
  });
});

describe("M10 · horário de funcionamento no agendamento pelo chat", () => {
  const hours = openingHoursFromFacts(["Abre de terça a domingo, 18h às 23h. Fechado às segundas."]);
  // Segunda, 30/11/2026, 18h BRT.
  const monday18 = Date.parse("2026-11-30T21:00:00Z");

  it("dia fechado sem hora vai para o próximo dia aberto, e o cartão diz", () => {
    expect(hours).not.toBeNull();
    const next = nextOpenDay(monday18, hours);
    expect(next).toBe(monday18 + 86400000);
    expect(openingHoursNote(next, hours, monday18)).toMatch(/segunda a casa não abre/);
    // Sem horário lido: o próprio dia, sem aviso.
    expect(nextOpenDay(monday18, null)).toBe(monday18);
    expect(openingHoursNote(monday18, null)).toBe("");
  });

  it("horário explícito com a casa fechada só avisa", () => {
    expect(openingHoursNote(monday18, hours)).toMatch(/a casa está fechada nesse horário/);
    expect(openingHoursNote(monday18 + 86400000, hours)).toBe("");
  });
});

describe("chips do chat sem 'olhou 1 concorrentes'", () => {
  it("plural certo e sem 'insights'", () => {
    expect(summarizeResult("concorrentes", { itens: [{}] })).toBe("olhou 1 concorrente");
    expect(summarizeResult("insights", { itens: [{}, {}] })).toBe("leu 2 análises");
  });
});
