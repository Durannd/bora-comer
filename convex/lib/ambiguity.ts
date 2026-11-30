// QA-B: mensagens curtas, ambíguas ou fora do escopo no copiloto (Telegram/WhatsApp/chat). Lógica pura:
// o que o Ravi mostrou na última resposta (para "o primeiro", "o outro", "sim"), o estado do último
// cartão, e as travas que impedem uma escrita sem intenção clara. Testado em tests/ambiguity.test.ts e
// avaliado com o modelo real em tests/eval/ambiguidade.eval.test.ts.

/** Minúsculas, sem acento nem pontuação/emoji nas pontas; espaços simples. */
function norm(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Só emoji/pontuação ("?", "👍", "..."): sem nenhuma letra ou número. */
const noWords = (text: string) => !/[\p{L}\p{N}]/u.test(text);

const VAGUE = new Set([
  "oi", "ola", "opa", "e ai", "eai", "bom dia", "boa tarde", "boa noite", "tudo bem", "tudo bom", "oi tudo bem",
  "ok", "okay", "blz", "beleza", "show", "top", "valeu", "obrigado", "obrigada", "obg", "vlw", "certo", "entendi",
  "isso", "isso ai", "sim", "s", "nao", "n", "hum", "hmm", "uhum", "ue", "e entao", "entao", "e agora",
  "manda", "faz", "faz ai", "vai", "bora", "pode", "pode ser", "muda", "melhora", "arruma", "para", "pare",
]);

/**
 * Mensagem sem pedido claro ("oi", "kkk", "?", "ok", "isso", "faz aí"): a 1ª volta do modelo não é
 * obrigada a chamar ferramenta (o modo forçado empurra o modelo a "chutar" uma ação ou dados).
 */
export function isVagueMessage(text: string): boolean {
  if (noWords(text)) return true;
  const n = norm(text);
  if (/^(?:k{2,}|(?:ha){2,}h?|(?:he){2,}|rs+|kk+ ?\w{0,3})$/.test(n)) return true;
  return VAGUE.has(n);
}

const CONFIRM = new Set([
  "sim", "s", "ss", "ok", "pode", "pode sim", "pode ser", "isso", "isso ai", "manda", "manda ver", "faz", "faz ai",
  "beleza", "blz", "bora", "vai", "confirmo", "confirma", "aprova", "aprovado", "aprovo", "fechado", "show", "top",
]);
/** "sim", "ok", "pode", "aprova", "👍": confirmação solta, sem dizer qual item. */
export function isBareConfirm(text: string): boolean {
  if (/^\s*(?:👍|✅|👌|🙏|🔥|❤️|😍)+\s*$/u.test(text)) return true;
  return CONFIRM.has(norm(text));
}

const NEGATIVE = new Set([
  "nao", "n", "nao quero", "nao precisa", "para", "pare", "deixa", "deixa pra la", "esquece", "cancela", "nao obrigado",
  "agora nao", "ainda nao", "nem", "negativo",
]);
/** "não", "para", "deixa pra lá": nunca é pedido de escrita (nem de rejeitar). */
export function isBareNegative(text: string): boolean {
  if (/^\s*(?:👎|❌|✖️)+\s*$/u.test(text)) return true;
  return NEGATIVE.has(norm(text));
}

/** A última resposta ofereceu fazer tudo de uma vez ("aprovo os 3?", "faço as duas?"). */
const OFFERED_ALL = /\b(?:todos|todas|os\s+dois|as\s+duas|ambos|ambas|os\s+\d|as\s+\d|tudo)\b/i;

/**
 * Confirmação solta ("sim", "aprova") que virou 2+ propostas sem a última resposta ter oferecido o lote:
 * em vez de chutar (caso real: "aprova" com 3 na lista virou um cartão aprovando os 3), pergunta qual com
 * as opções numeradas. Devolve o texto da pergunta, ou null quando não é o caso.
 */
export function ambiguousBatchQuestion(question: string, lastAssistant: string, labels: string[]): string | null {
  if (labels.length < 2 || !isBareConfirm(question) || OFFERED_ALL.test(lastAssistant)) return null;
  const list = labels.slice(0, 5).map((l, i) => `${i + 1}. ${l}`);
  return `Qual deles?\n${list.join("\n")}\nResponda com o número (ou "todos").`;
}

// ---------- O que a última resposta mostrou ----------

export type ShownItem = { id: string; title: string };

/** Itens (ex.: posts) cujo título aparece no texto, na ordem em que aparecem (máx. 8). */
export function shownInText(text: string, items: ShownItem[]): ShownItem[] {
  const hay = norm(text);
  const found = items
    .filter((it) => norm(it.title).length >= 4)
    .map((it) => ({ it, at: hay.indexOf(norm(it.title)) }))
    .filter((x) => x.at >= 0)
    .sort((a, b) => a.at - b.at);
  const seen = new Set<string>();
  return found
    .filter((x) => !seen.has(x.it.id) && seen.add(x.it.id))
    .slice(0, 8)
    .map((x) => x.it);
}

export type CardState = {
  label: string;
  state: "esperando" | "confirmada" | "recusada" | "erro";
  /** QA2-C N4: os botões que o cartão tem de verdade ("✅ Confirmar"; no aprovar: "Publicar agora", …). */
  buttons?: string;
};

/** QA2-C N4: rótulo dos botões do cartão aberto, para o bot apontar o botão que existe. */
export function cardButtonsLabel(kind: { choice: boolean; count: number }): string {
  if (kind.choice) return "Publicar agora, Agendar ou No horário sugerido";
  return kind.count > 1 ? "✅ Confirmar tudo" : "✅ Confirmar";
}

/**
 * Linha do prompt com o que o Ravi mostrou por último: os posts citados (com o id, para "o primeiro" /
 * "o outro" / "esse" virarem chamada certa sem nova busca) e o cartão da última resposta, se houver.
 */
export function lastTurnLine(shown: ShownItem[], card?: CardState): string | undefined {
  const parts: string[] = [];
  if (shown.length)
    parts.push(
      `Posts citados na sua última resposta, na ordem: ${shown.map((s, i) => `${i + 1}. ${s.title} (post_id=${s.id})`).join("; ")}.`,
    );
  if (card)
    parts.push(
      card.state === "esperando"
        ? `Sua última resposta deixou um cartão ESPERANDO o dono: "${card.label}". Se ele disser "sim/ok/pode", não chame a ferramenta de novo: diga para tocar em ${card.buttons ?? "✅ Confirmar"} no cartão acima (só esses botões existem). Se disser "não/para", nada é feito (o cartão pode ser ignorado ou cancelado em ✖️ Cancelar); não chame rejeitar_post.`
        : `O cartão da sua última resposta ("${card.label}") já foi ${card.state === "confirmada" ? "confirmado e executado" : card.state === "recusada" ? "cancelado pelo dono" : "tentado e deu erro"}.`,
    );
  return parts.length ? parts.join(" ") : undefined;
}

/** Cartão na resposta, mas o texto não pergunta nem cita o cartão (ex.: "Assim que ela terminar…"). */
export function ensureCardAsk(text: string, hasPending: boolean): string {
  if (!hasPending || /\?|cart[ãa]o|confirm/i.test(text)) return text;
  return `${text.trim()} Posso? Confirme no cartão abaixo.`.trim();
}

export const PENDING_CARD_REMINDER = (label: string, buttons = "✅ Confirmar") =>
  buttons.includes(",")
    ? `Falta só o seu toque: escolha no cartão acima ("${label.split("\n\n")[0].trim()}") um dos botões: ${buttons}.`
    : `Falta só o seu toque: confirme em ${buttons} no cartão acima ("${label}") e eu faço.`;
export const NEGATIVE_ACK = (label?: string) =>
  label
    ? `Combinado, não faço ("${label}"). Se quiser tirar o cartão, toque em ✖️ Cancelar. Posso ajudar com outra coisa?`
    : "Combinado, deixo como está. Quer que eu faça outra coisa?";

// ---------- Bloco do prompt ----------

// QA-B: esclarecimento, referências, "sim" ligado à última oferta e fora do escopo.
export const CLARIFY_RULES = [
  'Mensagem curta ou ambígua (o dono escreve rápido, com erro, gíria ou áudio confuso): a regra de "chamar a escrita na hora" só vale quando está claro QUAL item e O QUE fazer. Se não está, NÃO chame ferramenta de escrita: faça UMA pergunta curta com até 4 opções numeradas tiradas dos dados reais. Exemplos: "aprova" com vários posts na fila → "Qual deles? 1. <título> 2. <título> 3. <título>"; "muda" ou "faz aí" sem contexto → "Mudo o quê? 1. legenda de um post 2. horário 3. outra coisa"; "sim" depois de você oferecer 2 opções → "Qual das duas? 1. … 2. …".',
  'Referências ("o primeiro", "o segundo", "o último", "esse", "o outro", "aquele de ontem"): resolva pela lista que você mostrou por último (veja "Posts citados na sua última resposta") e use o post_id dela; "o outro" com 2 itens é o que não foi escolhido; com 3 ou mais, pergunte. "Aquele de ontem/de hoje" é pelo campo criado_em de posts_e_metricas. Na dúvida, pergunte; nunca chute.',
  '"Sim", "ok", "pode", "👍" respondem à sua ÚLTIMA pergunta: se você ofereceu UMA coisa, faça essa (chame a escrita, vira cartão); se ofereceu duas ou mais, pergunte qual. "Ok" depois de uma lista é só "entendi": não aprove nem mande prévia. "Não", "para", "deixa" = não fazer nada; nunca vire rejeitar_post ou outra escrita.',
  "Prévia (enviar_previa_whatsapp, que manda no canal desta conversa, inclusive Telegram): só quando o dono pedir para ver um post ou escolher um da lista; uma por vez. Em canal de mensagem, sugestão de legenda ou texto vai UMA por vez (não três).",
  "Fora do escopo (receita, futebol, clima, notícias, dúvida pessoal): diga em uma frase que isso não é com você, sem inventar resultado, previsão ou receita, e ofereça 1 ou 2 coisas úteis do negócio como pergunta (ex.: um post para o dia de jogo ou de chuva).",
  'Pedido impossível ou perigoso (postar no TikTok ou outra rede que não seja o Instagram, ligar ou mandar mensagem para clientes, mensagem em massa, mudar a bio, apagar tudo): diga em uma frase o que não dá e ofereça a alternativa mais próxima como pergunta (post no Instagram, link de WhatsApp com mensagem pronta, rascunho), sem chamar escrita nem criar post novo por conta própria. Chave Pix, CPF, conta ou senha: não repita o número e não guarde sem o dono pedir.',
  "Dono irritado ou reclamando: reconheça em uma frase, confira os dados (feito_recentemente, posts_e_metricas) antes de afirmar qualquer coisa e ofereça o próximo passo; sem textão.",
].join("\n");
