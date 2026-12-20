// O que o resultado real de cada post ensina sobre ESTA página: cruza curtidas e comentários com assunto, dia,
// horário, preço, abertura, tamanho do texto e gente na capa. Puro: quem coleta é convex/instagram.ts, quem cita é
// lib/dossie.ts e quem decide o próximo post é convex/nina.ts.
// Um achado descreve o que aconteceu, nunca a causa, e só existe com amostra mínima e diferença que o acaso
// dificilmente explicaria.
import { corta } from "./text";
import { ratioLabel } from "./ratio";
import { mentionsTheme, themeWords } from "./theme";
import type { Format } from "./formatPlan";

const DAY = 86400000;
const TZ = -3 * 3600000;
/** Post novo ainda está recebendo curtidas: só entra na conta depois de dois dias. */
const MADURO_MS = 2 * DAY;
export const MIN_POSTS = 8;
export const MIN_GRUPO = 3;
/** Com dois ou três likes por post, "o dobro" não quer dizer nada. */
const MIN_BASE = 3;
const RAZAO_ALTA = 1.3;
const RAZAO_BAIXA = 0.7;
/** São dezenas de comparações por página: com 2,6, uma página de 25 posts sem padrão nenhum rende achado em menos de 1 a cada 10 vezes. */
const MIN_DESVIOS = 2.6;
/** Formato é uma comparação só. */
const MIN_DESVIOS_FORMATO = 2;
const MAX_ASSUNTOS = 30;
export const MAX_POSTS = 40;

export type PostMedido = {
  id: string;
  at: number;
  format: Format;
  /** Curtidas + comentários. */
  reacoes: number;
  /** Ausente quando o Instagram não informou: desconhecido, não zero. */
  alcance?: number;
  texto: string;
  assuntos: string[];
  preco: boolean;
  pergunta: boolean;
  tamanho: number;
  /** Só de posts feitos pelo Ravi, que conhece a foto da capa. */
  gente?: boolean;
  ravi?: boolean;
};
export type Conteudo = { assuntos: string[]; posts: PostMedido[] };

export type Dimensao = "assunto" | "dia" | "periodo" | "preco" | "abertura" | "tamanho" | "gente" | "formato";
export type Caracteristica = { dimensao: Dimensao; valor: string };
export type Achado = Caracteristica & { posts: number; razao: number; hora?: number };
export type MelhorFormato = {
  format: Format;
  vs: Format;
  ratio: number;
  metric: "alcance" | "engajamento";
  posts: number;
  postsVs: number;
};
export type Analise = {
  medidos: number;
  /** Mediana de curtidas + comentários por post. */
  comum: number;
  /** Há posts suficientes para comparar? */
  basta: boolean;
  achados: Achado[];
  melhorFormato: MelhorFormato | null;
  formatos: Array<{ format: Format; posts: number; reacoes: number; alcance: number | null }>;
  /** Assuntos do negócio com menos posts do que o mínimo para concluir. */
  poucoTestados: Array<{ nome: string; posts: number }>;
  destaques: Array<{ texto: string; razao: number; tracos: string }>;
  ultimosDoRavi: Array<{ texto: string; razao: number; tracos: string }>;
};

const GENERICAS = new Set([
  "mini",
  "super",
  "combo",
  "kit",
  "caixa",
  "copo",
  "porcao",
  "prato",
  "item",
  "produto",
  "produtos",
  "lanche",
  "servico",
  "servicos",
  "meia",
  "meio",
]);
const DIAS = ["no domingo", "na segunda", "na terça", "na quarta", "na quinta", "na sexta", "no sábado"];

export function vocabulario(itens: string[]): string[] {
  const limpos = itens.map((i) => corta(i.replace(/\s+/g, " ").trim().toLowerCase(), 60)).filter((i) => themeWords(i).length > 0);
  return [...new Set(limpos)].slice(0, MAX_ASSUNTOS);
}

/** "brownie recheado de ninho" também é um post de "brownie". */
function comNucleo(assuntos: string[]): string[] {
  const nucleos = assuntos.flatMap((a) => {
    const n = themeWords(a)[0];
    const original = a.split(/[^\p{L}\p{N}]+/u).find((w) => themeWords(w)[0] === n);
    return original && !GENERICAS.has(n) ? [original] : [];
  });
  return [...new Set([...assuntos, ...nucleos])];
}

export const temPreco = (t: string) => /R\$\s?\d|\b\d+(?:,\d{2})?\s?reais\b/i.test(t);
const primeiraFrase = (t: string) => /^[^.!?\n]*[.!?]?/.exec(t.trim())?.[0] ?? "";

export function medirPost(
  p: {
    id: string;
    at: number;
    format: Format;
    reacoes: number;
    alcance?: number;
    legenda: string;
    gancho?: string;
    titulo?: string;
    itens?: string[];
    gente?: boolean;
    ravi?: boolean;
  },
  assuntos: string[],
): PostMedido {
  const dito = [p.titulo, p.gancho, p.itens?.join(", "), p.legenda].filter(Boolean).join(" . ");
  const semTags = p.legenda
    .replace(/#[\p{L}\p{N}_]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  return {
    id: p.id,
    at: p.at,
    format: p.format,
    reacoes: p.reacoes,
    ...(p.alcance ? { alcance: p.alcance } : {}),
    texto: corta(p.titulo || semTags, 60),
    assuntos: comNucleo(assuntos).filter((a) => mentionsTheme(dito, a)),
    preco: temPreco(dito),
    pergunta: primeiraFrase(p.legenda).endsWith("?") || Boolean(p.gancho?.trim().endsWith("?")),
    tamanho: semTags.length,
    ...(p.gente === undefined ? {} : { gente: p.gente }),
    ...(p.ravi ? { ravi: true } : {}),
  };
}

const local = (at: number) => new Date(at + TZ);
export const periodoDe = (at: number) => {
  const h = local(at).getUTCHours();
  return h < 5 ? "de madrugada" : h < 11 ? "de manhã" : h < 14 ? "na hora do almoço" : h < 18 ? "à tarde" : "à noite";
};
export const diaDe = (at: number) => DIAS[local(at).getUTCDay()];
export const diaDaSemana = (dia: string) => DIAS.indexOf(dia);

/** null = não dá para saber neste post (fica fora da comparação). */
const VALORES: Record<Dimensao, (p: PostMedido) => string[] | null> = {
  assunto: (p) => p.assuntos,
  dia: (p) => [diaDe(p.at)],
  periodo: (p) => [periodoDe(p.at)],
  preco: (p) => [p.preco ? "com preço no texto" : "sem preço no texto"],
  abertura: (p) => [p.pergunta ? "que começam com uma pergunta" : "que não começam com pergunta"],
  tamanho: (p) => [p.tamanho <= 150 ? "com texto curto" : p.tamanho >= 400 ? "com texto longo" : "com texto médio"],
  gente: (p) => (p.gente === undefined ? null : [p.gente ? "com gente na foto de capa" : "sem gente na foto de capa"]),
  formato: (p) => [p.format],
};
export const combina = (c: Caracteristica, p: PostMedido) => VALORES[c.dimensao](p)?.includes(c.valor) ?? false;

const COMPARADAS: Dimensao[] = ["assunto", "dia", "periodo", "preco", "abertura", "tamanho", "gente"];

export function mediana(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Distância, em desvios, entre o grupo e o resto pela ORDEM dos resultados (Mann-Whitney): um post que viralizou
 * conta como "um acima", não como cem.
 */
export function desvios(grupo: number[], resto: number[]): number {
  if (!grupo.length || !resto.length) return 0;
  let u = 0;
  for (const g of grupo) for (const r of resto) u += g > r ? 1 : g === r ? 0.5 : 0;
  const pares = grupo.length * resto.length;
  return (u - pares / 2) / Math.sqrt((pares * (grupo.length + resto.length + 1)) / 12);
}

const umaCasa = (n: number) => Math.round(n * 10) / 10;

/** Formato que rende mais contra o que rende menos, pela mediana. Alcance só entre posts em que ele é conhecido. */
function compararFormatos(posts: PostMedido[]): MelhorFormato | null {
  for (const metric of ["alcance", "engajamento"] as const) {
    const grupos = (["reel", "carrossel", "foto"] as Format[])
      .map((format) => ({
        format,
        xs: posts
          .filter((p) => p.format === format)
          .flatMap((p) => (metric === "engajamento" ? [p.reacoes] : p.alcance === undefined ? [] : [p.alcance])),
      }))
      .filter((g) => g.xs.length >= MIN_GRUPO && mediana(g.xs) > 0)
      .sort((a, b) => mediana(b.xs) - mediana(a.xs));
    if (grupos.length < 2) continue;
    const a = grupos[0];
    const b = grupos[grupos.length - 1];
    const ratio = umaCasa(mediana(a.xs) / mediana(b.xs));
    return ratio >= RAZAO_ALTA && desvios(a.xs, b.xs) >= MIN_DESVIOS_FORMATO
      ? { format: a.format, vs: b.format, ratio, metric, posts: a.xs.length, postsVs: b.xs.length }
      : null;
  }
  return null;
}

function procurar(posts: PostMedido[], comum: number): Achado[] {
  const achados: Array<Achado & { ids: Set<string>; forca: number }> = [];
  for (const dimensao of COMPARADAS) {
    const conhecidos = posts.flatMap((p) => {
      const valores = VALORES[dimensao](p);
      return valores ? [{ p, valores }] : [];
    });
    for (const valor of new Set(conhecidos.flatMap((c) => c.valores))) {
      const grupo = conhecidos.filter((c) => c.valores.includes(valor)).map((c) => c.p);
      const resto = conhecidos.filter((c) => !c.valores.includes(valor)).map((c) => c.p);
      if (grupo.length < MIN_GRUPO || resto.length < MIN_GRUPO) continue;
      const razao = umaCasa(mediana(grupo.map((p) => p.reacoes)) / comum);
      const forca = desvios(
        grupo.map((p) => p.reacoes),
        resto.map((p) => p.reacoes),
      );
      const sobe = razao >= RAZAO_ALTA && forca >= MIN_DESVIOS;
      // "Rende menos" só ajuda quando diz o que trocar: no assunto. Nas outras, o lado bom já diz.
      const desce = dimensao === "assunto" && razao <= RAZAO_BAIXA && forca <= -MIN_DESVIOS;
      if (!sobe && !desce) continue;
      const horas = grupo.map((p) => local(p.at).getUTCHours());
      achados.push({
        dimensao,
        valor,
        posts: grupo.length,
        razao,
        ...(dimensao === "periodo" ? { hora: Math.floor(mediana(horas)) } : {}),
        ids: new Set(grupo.map((p) => p.id)),
        forca: Math.abs(forca),
      });
    }
  }
  // Dois achados sobre quase os mesmos posts são um só ("brownie" e "sábado", quando todo brownie saiu no
  // sábado): fica o assunto, que é o que a pessoa reconhece; entre iguais, o mais claro.
  achados.sort(
    (a, b) => Number(b.dimensao === "assunto") - Number(a.dimensao === "assunto") || b.forca - a.forca || b.valor.length - a.valor.length,
  );
  const unicos: typeof achados = [];
  for (const a of achados) {
    const repete = unicos.some((u) => {
      const juntos = [...a.ids].filter((id) => u.ids.has(id)).length;
      return juntos / (a.ids.size + u.ids.size - juntos) >= 0.7;
    });
    if (!repete) unicos.push(a);
  }
  const limpo = ({ ids: _ids, forca: _forca, ...a }: (typeof achados)[number]): Achado => (void _ids, void _forca, a);
  return [...unicos.filter((a) => a.razao > 1).slice(0, 5), ...unicos.filter((a) => a.razao < 1).slice(0, 2)].map(limpo);
}

const NOME_FORMATO: Record<Format, string> = { reel: "Reel", carrossel: "carrossel", foto: "foto" };
const tracos = (p: PostMedido) =>
  [
    NOME_FORMATO[p.format],
    p.assuntos[0],
    `${diaDe(p.at)} ${periodoDe(p.at)}`,
    p.preco ? "com preço" : "",
    p.pergunta ? "abre com pergunta" : "",
    p.gente ? "gente na capa" : "",
  ]
    .filter(Boolean)
    .join(", ");

export function analisarConteudo(conteudo: Conteudo, medidoEm: number): Analise {
  const posts = conteudo.posts.filter((p) => p.at > 0 && p.at <= medidoEm - MADURO_MS);
  const comum = mediana(posts.map((p) => p.reacoes));
  const basta = posts.length >= MIN_POSTS && comum >= MIN_BASE;
  const achados = basta ? procurar(posts, comum) : [];
  const resumo = (p: PostMedido) => ({ texto: p.texto, razao: umaCasa(p.reacoes / comum), tracos: tracos(p) });
  return {
    medidos: posts.length,
    comum,
    basta,
    achados,
    melhorFormato: basta ? compararFormatos(posts) : null,
    formatos: (["reel", "carrossel", "foto"] as Format[]).flatMap((format) => {
      const g = posts.filter((p) => p.format === format);
      const alcances = g.flatMap((p) => (p.alcance === undefined ? [] : [p.alcance]));
      return g.length
        ? [{ format, posts: g.length, reacoes: mediana(g.map((p) => p.reacoes)), alcance: alcances.length ? mediana(alcances) : null }]
        : [];
    }),
    // Perto do mínimo primeiro: cada assunto testado chega a uma resposta em vez de todos ficarem pela metade.
    poucoTestados: conteudo.assuntos
      .map((nome) => ({ nome, posts: conteudo.posts.filter((p) => p.assuntos.includes(nome)).length }))
      .filter((a) => a.posts < MIN_GRUPO && !achados.some((x) => x.dimensao === "assunto" && mentionsTheme(a.nome, x.valor)))
      .sort((a, b) => b.posts - a.posts),
    destaques: basta
      ? [...posts]
          .sort((a, b) => b.reacoes - a.reacoes)
          .slice(0, 3)
          .map(resumo)
      : [],
    ultimosDoRavi: basta
      ? posts
          .filter((p) => p.ravi)
          .sort((a, b) => b.at - a.at)
          .slice(0, 3)
          .map(resumo)
      : [],
  };
}

const quais = (a: Caracteristica) =>
  a.dimensao === "assunto" ? `de ${a.valor}` : a.dimensao === "dia" || a.dimensao === "periodo" ? `publicados ${a.valor}` : a.valor;

/** lib/postReason lê este texto para dizer o motivo à pessoa: mudou aqui, muda lá. */
export const achadoTexto = (a: Achado) =>
  `posts ${quais(a)} tiveram ${ratioLabel(a.razao)}x as curtidas e comentários de um post comum da página (${a.posts} posts)`;
export const testeTexto = (a: { nome: string; posts: number }) =>
  `ainda não dá para saber se ${a.nome} agrada na sua página (${a.posts === 1 ? "1 post medido" : `${a.posts} posts medidos`})`;

// ---------- O que fazer no próximo post ----------

export type PostRecente = { texto: string; gancho: string; format: Format };
export type Passo = {
  /** Assunto do post quando ninguém pediu um. */
  assunto?: { nome: string; teste: boolean; dado: string };
  repetirFormato: boolean;
  /** Os dois últimos posts saíram neste formato: hora de variar. */
  formatoCansado?: Format;
  notas: string[];
};

/**
 * Repete o que rendeu sem virar a mesma página todo dia: um assunto que rende não volta nos dois posts seguintes
 * e, depois de dois posts de assuntos que rendem, o próximo testa um pouco usado. Sem nada que se destaque, testa.
 */
export function proximoPasso(input: {
  analise: Analise;
  recentes: PostRecente[];
  livre: boolean;
  serve: (assunto: string) => boolean;
}): Passo {
  const { analise, recentes, livre, serve } = input;
  const dois = recentes.slice(0, 2);
  const rendem = analise.achados.filter((a) => a.razao > 1);
  const achado = (d: Dimensao) => rendem.find((a) => a.dimensao === d);
  const passo: Passo = { repetirFormato: true, notas: [] };

  if (livre) {
    const bons = rendem.filter((a) => a.dimensao === "assunto");
    const fala = (p: PostRecente, assunto: string) => mentionsTheme(p.texto, assunto);
    const testarAgora = dois.length === 2 && dois.every((p) => bons.some((a) => fala(p, a.valor)));
    const repetir = bons.find((a) => serve(a.valor) && !dois.some((p) => fala(p, a.valor)));
    const testar = analise.poucoTestados.find((a) => serve(a.nome) && !recentes.slice(0, 5).some((p) => fala(p, a.nome)));
    if (repetir && !(testarAgora && testar)) passo.assunto = { nome: repetir.valor, teste: false, dado: achadoTexto(repetir) };
    else if (testar) passo.assunto = { nome: testar.nome, teste: true, dado: testeTexto(testar) };
  }
  if (passo.assunto)
    passo.notas.push(
      `Assunto deste post: ${passo.assunto.nome}${passo.assunto.teste ? " (teste de um assunto pouco usado; não diga no post que é teste)" : ""}. Use as fotos que mostram isso.`,
    );
  const fracos = analise.achados.filter((a) => a.razao < 1);
  if (livre && fracos.length) passo.notas.push(`Evite como assunto principal: ${fracos.map((a) => a.valor).join(", ")}.`);

  if (dois.length === 2 && dois[0].format === dois[1].format) {
    passo.formatoCansado = dois[0].format;
    passo.repetirFormato = analise.melhorFormato?.format !== dois[0].format;
  }

  const abertura = achado("abertura");
  if (abertura) {
    const pergunta = abertura.valor === "que começam com uma pergunta";
    const jaForam = dois.length === 2 && dois.every((p) => p.gancho.trim().endsWith("?") === pergunta);
    passo.notas.push(
      `${pergunta !== jaForam ? "Comece a legenda com uma pergunta" : "Comece a legenda sem pergunta"}${jaForam ? " (para variar dos dois últimos posts)" : ""}.`,
    );
  }
  if (achado("preco")?.valor === "com preço no texto") passo.notas.push("Mostre o preço, se ele estiver na ficha de fatos.");
  const tamanho = achado("tamanho")?.valor;
  if (tamanho)
    passo.notas.push(
      tamanho === "com texto curto"
        ? "Legenda curta, até 150 letras."
        : tamanho === "com texto longo"
          ? "Legenda mais completa, perto de 400 letras, só com fatos da ficha."
          : "Legenda de tamanho médio.",
    );
  const gente = achado("gente")?.valor;
  if (gente)
    passo.notas.push(
      gente.startsWith("com")
        ? "Na capa, prefira uma foto com gente (gente: true), se houver do assunto."
        : "Na capa, prefira a foto do produto ou serviço, sem gente.",
    );
  return passo;
}
