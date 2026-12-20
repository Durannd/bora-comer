// Fatos operacionais públicos do negócio para o agente do comprador.
// A lista é deliberadamente restrita: prefixos públicos conhecidos, horário/ofertas já filtrados
// pela página pública e dados do cadastro. Fatos livres internos nunca entram por inferência.
import { publicKnowledge } from "./publicPage";
import { ctaPhone, isPlaceholderPhone, scrubPersonalData, corta } from "./text";
import { noDashes } from "./writingStyle";

export type OperationsKnowledgeRow = {
  kind: "oferta" | "fato" | "nao_fazer" | "historia";
  text: string;
  audience?: "publico" | "atendimento";
};

export type OperationsFacts = {
  hours: string[];
  offers: string[];
  menuHighlights: string[];
  differentials: string[];
  policies: string[];
  about?: string;
  address?: string;
  phone?: string;
  site?: string;
  neighborhood?: string;
  city?: string;
  whatsapp?: string;
};

const clean = (text: string, max = 280): string => corta(noDashes(scrubPersonalData(text.replace(/\s+/g, " ").trim())), max);

function publicFactRows(rows: OperationsKnowledgeRow[]): OperationsKnowledgeRow[] {
  return rows.filter((row) => row.kind === "fato" && row.audience !== "atendimento");
}

function factValue(rows: OperationsKnowledgeRow[], prefix: string): string | undefined {
  const row = publicFactRows(rows).find((candidate) => candidate.text.trim().toLowerCase().startsWith(prefix.toLowerCase()));
  if (!row) return undefined;
  const value = clean(row.text.trim().slice(prefix.length), 220);
  return value || undefined;
}

/** Telefone com prefixo explícito é dado de contato do negócio, não fragmento capturado em avaliação. */
function publicPhoneFact(rows: OperationsKnowledgeRow[]): string | undefined {
  const row = publicFactRows(rows).find((candidate) => candidate.text.trim().toLowerCase().startsWith("telefone:"));
  if (!row) return undefined;
  const value = corta(noDashes(row.text.trim().slice("Telefone:".length).replace(/\s+/g, " ").trim()), 80);
  return value && !isPlaceholderPhone(value) ? value : undefined;
}

function policyFacts(rows: OperationsKnowledgeRow[]): string[] {
  return publicFactRows(rows)
    .filter((row) => /^pol[ií]tica(?:\s+de|\s+da|\s+do|\s*:)/i.test(row.text.trim()))
    .map((row) => clean(row.text, 260))
    .filter(Boolean)
    .slice(0, 5);
}

function differentialFacts(rows: OperationsKnowledgeRow[]): string[] {
  const prefix = "Diferencial da casa:";
  return publicFactRows(rows)
    .filter((row) => row.text.trim().toLowerCase().startsWith(prefix.toLowerCase()))
    .map((row) => clean(row.text.trim().slice(prefix.length), 180))
    .filter(Boolean)
    .slice(0, 4);
}

/** Fatos que podem ser citados ao comprador. Ausência de campo significa "não informado", nunca brecha para deduzir. */
export function operationsFacts(
  rows: OperationsKnowledgeRow[],
  business: { menuHighlights?: string[]; neighborhood?: string; city?: string; ctas?: { whatsapp?: string } },
): OperationsFacts {
  const pub = publicKnowledge(rows);
  const whatsapp = ctaPhone(business.ctas?.whatsapp) ?? undefined;
  return {
    hours: pub.hours.map((hour) => clean(hour.replace(/^Horário de funcionamento:\s*/i, ""), 220)).filter(Boolean),
    offers: pub.offers,
    menuHighlights: (business.menuHighlights ?? []).map((item) => clean(item, 120)).filter(Boolean).slice(0, 8),
    differentials: differentialFacts(rows),
    policies: policyFacts(rows),
    about: pub.about ?? undefined,
    address: factValue(rows, "Endereço:"),
    phone: publicPhoneFact(rows),
    site: factValue(rows, "Site oficial:"),
    neighborhood: business.neighborhood ? clean(business.neighborhood, 80) : undefined,
    city: business.city ? clean(business.city, 80) : undefined,
    whatsapp,
  };
}

/** Bloco curto para prompt. Tudo ausente fica explicitamente fora do conhecimento do agente. */
export function operationsPrompt(facts: OperationsFacts): string {
  const lines = [
    facts.hours.length ? `Horário confirmado: ${facts.hours.join("; ")}` : "Horário: NÃO INFORMADO",
    facts.address ? `Endereço confirmado: ${facts.address}` : "Endereço exato: NÃO INFORMADO",
    [facts.neighborhood, facts.city].filter(Boolean).length ? `Região: ${[facts.neighborhood, facts.city].filter(Boolean).join(", ")}` : "Região: NÃO INFORMADA",
    facts.phone || facts.whatsapp ? `Contato confirmado: ${facts.phone ?? facts.whatsapp}` : "Contato: NÃO INFORMADO",
    facts.site ? `Site oficial: ${facts.site}` : "Site oficial: NÃO INFORMADO",
    facts.menuHighlights.length ? `Destaques do cadastro: ${facts.menuHighlights.join("; ")}` : "Destaques do cadastro: NÃO INFORMADOS",
    facts.offers.length ? `Ofertas públicas vigentes: ${facts.offers.join("; ")}` : "Ofertas públicas: NÃO INFORMADAS",
    facts.policies.length ? `Políticas confirmadas: ${facts.policies.join("; ")}` : "Políticas de troca, entrega e cancelamento: NÃO INFORMADAS",
    facts.differentials.length ? `Diferenciais confirmados: ${facts.differentials.join("; ")}` : "Diferenciais: NÃO INFORMADOS",
    facts.about ? `História pública: ${facts.about}` : "História pública: NÃO INFORMADA",
  ];
  return lines.join("\n");
}
