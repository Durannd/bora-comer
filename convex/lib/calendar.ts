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

export function upcomingDates(niche: string, now = Date.now(), horizonDays = 21): Array<CalendarEntry & { at: number }> {
  const n = niche.toLowerCase();
  return CALENDAR.map((e) => ({ ...e, at: new Date(`${e.date}T12:00:00-03:00`).getTime() }))
    .filter((e) => e.at >= now - 12 * 3600000 && e.at <= now + horizonDays * 86400000)
    .filter((e) => e.niches.includes("*") || e.niches.some((x) => n.includes(x)));
}
