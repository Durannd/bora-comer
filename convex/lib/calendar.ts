// Calendário comercial e de nicho semeado (Brasil). Datas no fuso de Brasília.
export type CalendarEntry = { date: string; label: string; niches: string[]; angle: string };

export const CALENDAR: CalendarEntry[] = [
  {
    date: "2026-11-27",
    label: "Black Friday",
    niches: ["*"],
    angle: "Contra o desconto fake: mostrar o produto de sempre feito na hora (oferta só se o dono definir)",
  },
  {
    date: "2026-11-30",
    label: "Fim de mês / dia do pagamento",
    niches: ["*"],
    angle: "Recompensa do mês: 'você merece' com prato-assinatura",
  },
  {
    date: "2026-12-04",
    label: "Dia Mundial do Pão (antecipado: fornadas de fim de ano)",
    niches: ["padaria", "cafe"],
    angle: "Bastidores da fornada",
  },
  {
    date: "2026-12-13",
    label: "Confraternizações de fim de ano",
    niches: ["restaurante", "bar", "hamburgueria", "pizzaria"],
    angle: "Reserva para grupos e cardápio de confra",
  },
  { date: "2026-12-24", label: "Véspera de Natal", niches: ["*"], angle: "Encomendas e horário especial" },
  { date: "2026-12-31", label: "Réveillon", niches: ["*"], angle: "Horário de funcionamento e pedidos antecipados" },
  { date: "2027-02-08", label: "Carnaval", niches: ["*"], angle: "Ressaca/energia: pratos para depois do bloco" },
  {
    date: "2027-05-28",
    label: "Dia do Hambúrguer",
    niches: ["hamburgueria", "restaurante", "lanchonete"],
    angle: "Ritual da chapa: vídeo do smash sendo feito",
  },
  { date: "2027-06-12", label: "Dia dos Namorados", niches: ["*"], angle: "Jantar a dois / kit para casal" },
  { date: "2027-07-10", label: "Dia da Pizza", niches: ["pizzaria", "restaurante"], angle: "Puxa-queijo real gravado na cozinha" },
];

type VerticalKey = "alimentacao" | "produtos_fisicos" | "servicos";

/** Ângulos universais, trocando o vocabulário de restaurante pelo da vertical. */
function adaptAngle(e: CalendarEntry, type: VerticalKey): string {
  if (type === "alimentacao") {
    if (e.label === "Black Friday") return "Contra o desconto fake: mostrar o prato de sempre feito na hora (oferta só se o dono definir)";
    return e.angle;
  }
  if (type === "produtos_fisicos") {
    if (e.label === "Black Friday") return "Contra o desconto fake: mostrar produto real, disponível e com preço claro (oferta só se o dono definir)";
    if (e.label.includes("Fim de mês")) return "Recompensa do mês: 'você merece' com produto em destaque";
    if (e.label === "Véspera de Natal") return "Presentes, retirada e horário especial";
    if (e.label === "Réveillon") return "Horário de funcionamento e compras antecipadas";
    if (e.label === "Carnaval") return "Movimento de carnaval: itens úteis, presentes e clima leve";
    if (e.label === "Dia dos Namorados") return "Kit de presente para casal e empacotamento especial";
  }
  if (type === "servicos") {
    if (e.label === "Black Friday") return "Contra o desconto fake: mostrar serviço real, agenda e condições claras (oferta só se o dono definir)";
    if (e.label.includes("Fim de mês")) return "Recompensa do mês: 'você merece' com serviço em destaque";
    if (e.label === "Véspera de Natal") return "Agenda de fim de ano e horário especial";
    if (e.label === "Réveillon") return "Agenda, horário de funcionamento e reservas antecipadas";
    if (e.label === "Carnaval") return "Antes/depois do carnaval: agenda de preparação ou recuperação";
    if (e.label === "Dia dos Namorados") return "Experiência a dois ou presente em formato de serviço";
  }
  return e.angle;
}

export function upcomingDates(
  niche: string,
  now = Date.now(),
  horizonDays = 21,
  type: VerticalKey = "alimentacao",
): Array<CalendarEntry & { at: number }> {
  const n = niche.toLowerCase();
  return CALENDAR.map((e) => ({ ...e, angle: adaptAngle(e, type), at: new Date(`${e.date}T12:00:00-03:00`).getTime() }))
    .filter((e) => e.at >= now - 12 * 3600000 && e.at <= now + horizonDays * 86400000)
    .filter((e) => e.niches.includes("*") || (type === "alimentacao" && e.niches.some((x) => n.includes(x))));
}
