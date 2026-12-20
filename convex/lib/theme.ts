// Tema pedido pelo dono ("quero um post do pão de queijo"): o assunto manda (QA L01). Puro.
// A Nina não troca o tema em silêncio: sem mídia nem item do cardápio que sirva, avisa e pergunta.
import { corta } from "./text";
import { isFoodNiche } from "./niche";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

// Palavras do pedido que não são o assunto.
const STOP = new Set(
  (
    "a o as os um uma uns umas de do da dos das no na nos nas em com sem pra para pro por sobre que e ou " +
    "quero queria faz faca fazer cria crie criar gera gere gerar monta monte montar prepara prepare manda posta postar " +
    "post posts reel reels carrossel carrosseis foto fotos video videos story stories legenda publicacao conteudo " +
    "instagram insta nosso nossa nossos nossas meu minha meus minhas seu sua hoje amanha agora aqui casa favor bem bom boa " +
    "novo nova mais tipo algo coisa ai la isso esse essa este esta " +
    // Intenção de campanha não é o assunto ("promoção de terça do smash" fala do smash).
    "promocao promo promocoes oferta ofertas desconto descontos campanha divulgacao divulgar divulga anuncio anunciar novidade lancamento " +
    // Jeito e dia não são o assunto ("um post bonito pra sexta").
    "bonito bonita legal top especial caprichado caprichada rapido rapida curto curta engracado engracada " +
    "segunda terca quarta quinta sexta sabado domingo semana fim feriado manha tarde " +
    // Pedido livre e instruções de forma não são assunto ("vídeo sobre qualquer coisa, personagem deve aparecer").
    "qualquer qualquercoisa tanto livre voce escolhe escolha escolher decide surpreenda tema assunto ideia " +
    "personagem mascote influencer avatar boneco aparecer aparece apareca deve precisa quero tenha ter usar use com " +
    // Verbos de apresentação dizem COMO o personagem aparece, não o assunto ("personagem apresentando a casa").
    "apresentando apresenta apresentar apresente falando fala falar fale mostrando mostra mostrar mostre contando conta contar conte " +
    "chamando chama chamar chame convidando convida convidar convide explicando explica explicar explique"
  ).split(" "),
);

/**
 * Palavras extras que não são assunto: o nome do negócio ("Bora Comer") e os nomes dos personagens do
 * Estúdio ("Personagem 4", "Seu Bora"). Pedido de "Reel com o personagem 4 apresentando o Bora Comer" fica
 * sem assunto (a Nina escolhe pelo dossiê), em vez de exigir foto de "bora comer".
 */
export function ignoreWords(...names: Array<string | undefined | null>): string[] {
  return [...new Set(names.flatMap((n) => (n ? norm(n).split(" ").filter(Boolean) : [])))];
}

/** O assunto do pedido, sem as notas entre parênteses que o copiloto junta ao brief. */
export function themeCore(asked: string): string {
  return corta(asked.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim(), 120);
}

/** O pedido tem um assunto de verdade? "vídeo sobre qualquer coisa" ou "com o personagem" não têm: a Nina escolhe. */
const FREE_THEME = /\b(qualquer (coisa|assunto|tema|um|uma)|tanto faz|voc[eê] (escolhe|decide)|fica a seu crit[eé]rio|surpreend|tema livre|assunto livre|o que (voc[eê] )?quiser)/i;

export function hasTheme(asked: string | undefined | null, ignore: string[] = []): boolean {
  if (!asked || FREE_THEME.test(asked.normalize("NFC"))) return false;
  return themeWords(asked, ignore).length > 0;
}

/** Palavras de conteúdo do assunto ("pão de queijo" → ["pao", "queijo"]). */
export function themeWords(asked: string, ignore: string[] = []): string[] {
  const skip = new Set(ignoreWords(...ignore));
  // QA-S S-12: "pra sexta à noite" é quando postar ("noite de tecnologia" continua sendo assunto).
  const core = norm(themeCore(asked))
    .replace(/\b(segunda|terca|quarta|quinta|sexta) feira\b/g, "$1")
    .replace(/\b(segunda|terca|quarta|quinta|sexta|sabado|domingo|hoje|amanha)( (a|de|da|na|pela))? (noite|tarde|manha)\b/g, "$1");
  return [...new Set(core.split(" ").filter((w) => w.length >= 3 && !STOP.has(w) && !skip.has(w)))];
}

/** Singular aproximado: "pães"/"pastéis" (sem acento) e "hambúrgueres"/"smashes". */
const singular = (w: string) => {
  if (w.length <= 3) return w;
  if (/(oes|aes)$/.test(w)) return `${w.slice(0, -3)}ao`;
  if (/[rzsh]es$/.test(w) && w.length > 4) return w.slice(0, -2);
  return w.endsWith("s") && w.length > 4 ? w.slice(0, -1) : w;
};

/**
 * O texto fala do assunto? Até 3 palavras: todas, perto umas das outras (janela curta, para "pão de
 * batata… queijo cheddar" não passar por "pão de queijo"). Assunto longo: pelo menos metade das palavras.
 */
// Nome genérico do item ("hambúrguer de costela" ≈ "burger de costela"): opcional quando há palavra específica.
const GENERIC_ITEM = new Set(["hamburguer", "burger", "burguer", "lanche", "sanduiche", "prato", "combo", "porcao", "item", "produto"]);

export function mentionsTheme(text: string, asked: string, ignore: string[] = []): boolean {
  const all = themeWords(asked, ignore).map(singular);
  const specific = all.filter((w) => !GENERIC_ITEM.has(w));
  const words = specific.length ? specific : all;
  if (!words.length) return true;
  const tokens = norm(text).split(" ").map(singular);
  const positions = words.map((w) => tokens.flatMap((t, i) => (t === w ? [i] : [])));
  if (words.length > 3) return positions.filter((p) => p.length).length >= Math.ceil(words.length / 2);
  if (positions.some((p) => !p.length)) return false;
  if (words.length === 1) return true;
  const window = (words.length - 1) * 2;
  return positions[0].some((start) => positions.slice(1).every((ps) => ps.some((p) => Math.abs(p - start) <= window)));
}

/** Pergunta ao dono quando não há mídia nem item do cardápio do assunto pedido. */
export function themeAskText(asked: string, niche?: string): string {
  const core = themeCore(asked).replace(/^(?:quero|queria|faz|faça|cria|crie)\s+(?:um|uma)?\s*(?:post|reel|carrossel|story)?\s*(?:d[oa]s?|sobre)?\s*/i, "");
  const subject = core || "esse assunto";
  // M5: "cardápio" só para comida (sem nicho, o texto de comida de sempre).
  const item = niche === undefined || isFoodNiche(niche) ? "item do cardápio" : "item cadastrado";
  return `Não achei foto nem ${item} de ${subject} na biblioteca, então não vou trocar por outro tema. Quer mandar uma foto de ${subject} (Posts → Fotos e vídeos) ou prefere outro assunto?`;
}
