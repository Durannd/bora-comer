// De qual negócio a pessoa está falando, quando ela cuida de mais de um. Tudo aqui é puro (sem banco e sem
// IA): recebe a mensagem, os negócios DELA e o estado da conversa, e devolve "segue", "troca" ou "pergunta".
// Quem tem um negócio só nunca passa por aqui. O que é do banco fica em convex/qualNegocio.ts.
import { hashKey } from "../promiseGuard";
import { clip, replyId } from "../whatsapp";
import { LIMITS, type OutButton, type OutMsg, type Provider } from "./types";

const MIN = 60000;

/** As medidas da regra, todas aqui. */
export const REGRA = {
  /** Até aqui o assunto da conversa ainda vale sem perguntar. */
  ASSUNTO_RECENTE_MS: 30 * MIN,
  /** Citou outro negócio há menos que isto: foto sem dono vira pergunta (quem tocou no nome já escolheu). */
  TROCA_RECENTE_MS: 5 * MIN,
  /** Por quanto tempo uma resposta ainda pode ser para um aviso que chegou sozinho. */
  AVISO_VALE_MS: 6 * 60 * MIN,
  /** Foto espera isto antes de decidir, para o álbum chegar inteiro (a legenda vem numa foto só). */
  ALBUM_ESPERA_MS: 2500,
  /** Fotos soltas com esta diferença de chegada são do mesmo envio. */
  ENVIO_JUNTO_MS: 5000,
  /** Foto que chega até aqui depois da anterior segue a decisão dela, sem outro recado. */
  ALBUM_JANELA_MS: MIN,
  /** Mensagem que cruzou com a pergunta no caminho: entra na espera sem perguntar de novo. */
  PERGUNTA_CRUZADA_MS: 20000,
  /** Mais fotos com a pergunta aberta: só depois disto a pergunta se repete. */
  REPERGUNTA_MIDIA_MS: 2 * MIN,
  /** O que espera a resposta vale até aqui. */
  ESPERA_RESPOSTA_MS: 6 * 60 * MIN,
  /** Disse "agora não" para ligar um negócio: por este tempo, o que ela mandar de novo fica no assunto da conversa. */
  RECUSA_VALE_MS: 10 * MIN,
  /** "Não, essas são do X": até quando mexe nas últimas fotos. */
  CORRECAO_MS: 15 * MIN,
  /** Foto guardada sem a pessoa dizer de quem é: o post automático espera a chance de corrigir. */
  ROTINA_ESPERA_MS: 3 * MIN,
} as const;

// ---------- Palavras ----------

const conjunto = (s: string) => new Set(s.trim().split(/\s+/));

const ARTIGOS = conjunto("o a os as um uma uns umas e de do da dos das d");
/** Tipos de comércio: sozinhos só apontam um negócio quando só ele é daquele tipo. */
const TIPOS = conjunto(
  "pizzaria restaurante lanchonete hamburgueria padaria confeitaria doceria cafeteria bar bistro cantina sorveteria acaiteria churrascaria pastelaria " +
    "emporio mercearia mercado pet petshop shop salao barbearia otica floricultura academia oficina clinica papelaria farmacia boutique brecho atelie",
);
/** Palavras do dia a dia que aparecem em nome de negócio: sozinhas não querem dizer o negócio. */
const COMUNS = conjunto(
  "loja lojas negocio negocios empresa casa bora comer sabor sabores doce doces vida bom boa bons bem bella bela belo flor flores sol lua mar rio norte sul centro vila " +
    "novo nova premium gourmet express delivery food foods burger burguer pizza pizzas cafe lanche lanches bolo bolos pao paes carne massa massas arte artes moda modas " +
    "estilo beleza mundo ponto canto cantinho espaco rei rainha grande mini super top prime gold vip plus mix max brasil curitiba familia amigo amigos amor feito mao " +
    "natural verde azul rosa preto branco fit saude tudo hoje dia noite festa festas presente presentes kids baby store comercio servicos servico ltda me dona seu senhor " +
    "cozinha sal fogo brasa forno mesa prato pratos delicia delicias gostoso original tradicional oficial artesanal caseiro caseira",
);
const LUGAR = conjunto("de do da dos das pro pra pros pras para por pelo pela pelos pelas no na nos nas em ao");
const DEFINIDO = conjunto("do da dos das pro pra no na pelo pela");
const OBJETO = conjunto("post posts foto fotos video videos story stories storie reel reels carrossel arte legenda album imagem imagens");
const PULA = conjunto("o a os as minha meu minhas meus nossa nosso loja negocio empresa la");
/** Antes do nome, sugerem uma PESSOA com o mesmo nome do negócio ("a avaliação da Tina"). */
const PESSOA = conjunto(
  "cliente clientes avaliacao comentario mensagem recado moca senhora dona amiga amigo vendedora funcionaria aniversario nome chamada chama irma filha mae",
);
/** Sobrou só isto além do nome: a pessoa está dizendo o negócio, não pedindo outra coisa. */
const ENCHIMENTO = conjunto(
  "o a os as e eh era eram sao ser foi nao sim agora isso isto essa essas esse esses esta estas este estes ai aqui la foto fotos video videos imagem imagens album " +
    "pro pra pros pras para por do da dos das de no na nos nas em ao com sobre quero queria falar fala falando vamos vou muda mudar troca trocar mude troque " +
    "loja negocio empresa minha meu favor ops opa errei errado errada desculpa certo ok tudo todas todos e sera seria",
);

/** Minúsculas e sem acento, com o MESMO tamanho do texto (os índices continuam valendo). */
const dobra = (t: string) => t.normalize("NFC").replace(/[\u00c0-\u024f]/g, (c) => c.normalize("NFD")[0]).toLowerCase();

type Palavra = { t: string; ini: number; fim: number };
const palavras = (texto: string): Palavra[] =>
  [...dobra(texto).matchAll(/[a-z0-9]+/g)].map((m) => ({ t: m[0], ini: m.index, fim: m.index + m[0].length }));

/** Como a palavra soa: "kimie" e "quimie", "thina" e "tina", "tinna" e "tina". */
const som = (t: string) =>
  t
    .replace(/qu(?=[ei])/g, "k")
    .replace(/c(?=[aour])/g, "k")
    .replace(/ph/g, "f")
    .replace(/th/g, "t")
    .replace(/w/g, "u")
    .replace(/y/g, "i")
    .replace(/ee/g, "i")
    .replace(/(.)\1+/g, "$1");

/** Distância de digitação (troca de vizinhas conta como um erro). */
function distancia(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** 2 = igual; 1 = escrito errado, mas é ele; 0 = outra palavra. */
function parecida(dita: string, nome: string): 0 | 1 | 2 {
  if (dita === nome) return 2;
  if (nome.length < 4 || dita.length < 3 || COMUNS.has(dita) || TIPOS.has(dita) || ENCHIMENTO.has(dita)) return 0;
  if (som(dita) === som(nome)) return 1;
  // Nome curto erra fácil para outra palavra ("tina" e "tinha"): só letras vizinhas trocadas.
  if (nome.length === 4) return dita.length === 4 && [...dita].sort().join("") === [...nome].sort().join("") && distancia(dita, nome) === 1 ? 1 : 0;
  if (dita[0] !== nome[0]) return 0;
  return distancia(dita, nome) <= (nome.length >= 8 ? 2 : 1) ? 1 : 0;
}

// ---------- Quem foi citado ----------

export type Candidato = { id: string; nome: string; ramo?: string; podeEnviar?: boolean };
/** `ids` com mais de um: o nome serve a mais de um negócio. `certo`: é ele mesmo; falso: pode ser outra coisa. */
export type Citacao = { ids: string[]; certo: boolean; negado: boolean; ini: number; fim: number };

/** `proprio`: casou com uma palavra que só existe no nome; `tipo`: só com o ramo ("a pizzaria"). */
type Achado = { id: string; s: number; e: number; peso: number; exato: boolean; inteiro: boolean; proprio: boolean; tipo?: boolean };

const perfil = (c: Candidato) => {
  const nome = palavras(c.nome).map((p) => p.t);
  return {
    nome,
    proprias: nome.filter((t) => t.length >= 3 && !ARTIGOS.has(t) && !TIPOS.has(t) && !COMUNS.has(t)),
    tipos: new Set([...nome, ...palavras(c.ramo ?? "").map((p) => p.t)].filter((t) => TIPOS.has(t) && t !== "shop")),
    junto: nome.join(""),
  };
};

export function citados(bruto: string, candidatos: Candidato[]): Citacao[] {
  const texto = bruto.normalize("NFC");
  const ps = palavras(texto);
  if (!ps.length) return [];
  const perfis = candidatos.map((c) => ({ c, p: perfil(c) }));
  const achados: Achado[] = [];
  for (const { c, p } of perfis) {
    for (let i = 0; i < ps.length; i++) {
      // O nome inteiro, na ordem.
      if (p.nome.length && p.nome.every((t, k) => ps[i + k]?.t === t)) {
        achados.push({ id: c.id, s: i, e: i + p.nome.length, peso: p.nome.length + 1, exato: true, inteiro: true, proprio: p.proprias.length > 0 });
        continue;
      }
      if (p.nome.length > 1 && p.junto.length >= 6 && ps[i].t === p.junto) {
        achados.push({ id: c.id, s: i, e: i + 1, peso: p.nome.length + 1, exato: true, inteiro: true, proprio: true });
        continue;
      }
      const melhor = Math.max(0, ...p.proprias.map((t) => parecida(ps[i].t, t)));
      if (!melhor) continue;
      // Cresce para os lados com o resto do nome ("sweet premium", "pizzaria da tina").
      const doNome = (k: number) => Boolean(ps[k]) && !ARTIGOS.has(ps[k].t) && p.nome.some((t) => parecida(ps[k].t, t) > 0);
      let s = i;
      let e = i + 1;
      while (doNome(s - 1)) s--;
      while (doNome(e)) e++;
      achados.push({ id: c.id, s, e, peso: e - s, exato: melhor === 2, inteiro: false, proprio: true });
    }
  }
  // Tipo do negócio ("o post da pizzaria"), só com "da/do/pra a" antes ("post de pizza" e "ração para pet" não são).
  for (let i = 1; i < ps.length; i++) {
    if (!TIPOS.has(ps[i].t) || ps[i].t === "shop" || achados.some((a) => i >= a.s && i < a.e)) continue;
    if (ps[i].t === "pet" && ps[i + 1]?.t !== "shop") continue;
    let k = i - 1;
    while (k > 0 && PULA.has(ps[k].t)) k--;
    if (!(k === i - 1 ? DEFINIDO : LUGAR).has(ps[k].t)) continue;
    const e = ps[i + 1]?.t === "shop" ? i + 2 : i + 1;
    // "pizzaria tina": quem manda é o nome logo depois.
    if (achados.some((a) => a.s >= e && a.s <= e + 1)) continue;
    for (const { c, p } of perfis) if (p.tipos.has(ps[i].t)) achados.push({ id: c.id, s: i, e, peso: 1, exato: true, inteiro: false, proprio: true, tipo: true });
  }
  // No mesmo trecho vale quem casou mais; empate = o nome serve aos dois.
  const valor = (a: Achado) => a.peso * 2 + (a.exato ? 1 : 0);
  const resta = [...achados].sort((a, b) => valor(b) - valor(a) || a.s - b.s);
  const out: Citacao[] = [];
  while (resta.length) {
    const a = resta[0];
    const juntos = resta.filter((b) => b.s < a.e && b.e > a.s);
    for (const b of juntos) resta.splice(resta.indexOf(b), 1);
    const iguais = juntos.filter((b) => valor(b) === valor(a));
    const ids = [...new Set(iguais.map((b) => b.id))];
    const { certo, negado, vale } = contexto(ps, texto, a);
    if (vale) out.push({ ids, certo, negado, ini: ps[a.s].ini, fim: ps[a.e - 1].fim });
  }
  return out.sort((a, b) => a.ini - b.ini);
}

function contexto(ps: Palavra[], texto: string, a: Achado): { certo: boolean; negado: boolean; vale: boolean } {
  let k = a.s - 1;
  while (k >= 0 && (PULA.has(ps[k].t) || TIPOS.has(ps[k].t))) k--;
  const apontado = k >= 0 && (LUGAR.has(ps[k].t) || OBJETO.has(ps[k].t));
  const sozinho = ps.every((p, i) => (i >= a.s && i < a.e) || ENCHIMENTO.has(p.t) || TIPOS.has(p.t));
  const chamando = a.s === 0 && /^\s*[,:]/.test(texto.slice(ps[a.e - 1].fim));
  const pessoa = ps.slice(Math.max(0, a.s - 4), a.s).some((p) => PESSOA.has(p.t));
  const nomeRaro = a.inteiro && a.proprio && a.e - a.s >= 2;
  // "não é da Tina": volta até o "não" passando só por palavras de ligação. "Não, é da Tina" não nega.
  let n = k >= 0 && LUGAR.has(ps[k].t) ? k - 1 : a.s - 1;
  while (n >= 0 && /^(e|eh|era|eram|sao|foi|quero|essa|essas|esse|esses|isso|foto|fotos|o|a)$/.test(ps[n].t)) n--;
  const negado = n >= 0 && /^(nao|nem)$/.test(ps[n].t) && !/[,.;:!?]/.test(texto.slice(ps[n].fim, ps[n + 1]?.ini ?? ps[n].fim));
  // Escrito errado e solto no meio da frase: é outra palavra.
  const vale = a.exato || apontado || sozinho || chamando;
  const certo = a.tipo
    ? sozinho || (k > 0 && OBJETO.has(ps[k - 1].t))
    : // Nome feito só de palavra comum ("Bora Comer") precisa do "do/pro" na frente.
      apontado || chamando || nomeRaro || (sozinho && a.proprio);
  return { vale, negado, certo: !pessoa && certo };
}

/** A mensagem só diz o negócio ("é do sweet", "não, essas são da Tina")? */
export function soONome(texto: string, cits: Citacao[]): boolean {
  return cits.length > 0 && palavras(texto).every((p) => ENCHIMENTO.has(p.t) || TIPOS.has(p.t) || cits.some((c) => p.ini >= c.ini && p.fim <= c.fim));
}

// ---------- O que a mensagem pede ----------

const plano = (texto: string) => palavras(texto).map((p) => p.t).join(" ");

/** "posta agora", "publica sexta 19h": fala do cartão que está esperando, não de um post novo. */
const SO_QUANDO = /^(posta|poste|publica|publique|agenda) (ja|agora|hoje|amanha|depois|segunda|terca|quarta|quinta|sexta|sabado|domingo|as|no|esse|essa|isso|sim)\b/;

/** Pedido novo de conteúdo, que precisa de um dono claro. */
export const ehPedido = (texto: string) => {
  const t = plano(texto);
  if (SO_QUANDO.test(t) && t.length <= 40) return false;
  return (
    /\b(faz|faca|fazer|fazendo|cria|crie|criar|posta|poste|postar|publica|publique|publicar|monta|montar|prepara|quero|queria|preciso|manda|agenda|agendar|sobe|bora)\b.*\b(post|posts|postagem|story|stories|storie|reel|reels|carrossel|video|arte|propaganda|anuncio|publicacao|conteudo)\b/.test(t) ||
    /^(posta|poste|publica|publique|divulga)\b.+/.test(t)
  );
};

/** "Pode", "não", "cancela", "aprova": resposta a um cartão, não um assunto. */
export const ehSimOuNao = (texto: string) => {
  const t = plano(texto);
  return t.length <= 40 && !ehPedido(texto) && /^(sim|pode|ok|okay|ta bom|ficou bom|gostei|confirma|confirmo|confirmar|aprova|aprovo|aprovado|aprovar|publica|publique|posta|poste|agenda|manda ver|isso|nao|cancela|cancelar|deixa)\b/.test(t);
};

export const ehCumprimento = (texto: string) =>
  /^((oi+|ola|opa|e ai|bom dia|boa tarde|boa noite|tudo bem|tudo bom|obrigad[oa]|muito|valeu|brigad[oa]|tchau|ate mais|ate logo|show|legal|beleza|blz|ravi|k+|haha+)\s*)+$/.test(plano(texto));

export const ehOutroNegocio = (texto: string) => /\b(outr[oa]) (loja|negocio|restaurante|empresa|estabelecimento|lugar)\b/.test(plano(texto));

/** Resposta por escrito a "Quer cuidar dele por aqui também?". null = é outra coisa. */
export const simOuNao = (texto: string): "sim" | "nao" | null => {
  const t = plano(texto);
  if (/^(sim|s|claro|quero|pode|isso|com certeza)( (sim|quero|pode|claro|por favor|ravi))*$/.test(t)) return "sim";
  return /^(nao|n|agora nao|deixa|deixa pra la|depois)( (quero|obrigad[oa]|agora|precisa|ravi))*$/.test(t) ? "nao" : null;
};

/** "vou mandar umas fotos do sweet": já disse de quem são as próximas. */
export const anunciaFotos = (texto: string) => /\b(mandar|enviar|mando|envio|mandando|subir|upload)\b.*\b(fotos?|videos?|imagens?)\b/.test(plano(texto));

const apontaFotos = (texto: string) => /\b(essas?|esses?|estas?|estes?) (fotos?|videos?|imagens?)\b/.test(plano(texto));

// ---------- Ramo (o que se vende) ----------

const RAMOS: Record<string, RegExp> = {
  comida:
    /^(pizza\w*|hamburgue\w*|burg\w+|lanches?|lanchonete|restaurante|marmita\w*|pastel|pasteis|salgad\w+|batata|calabresa|mussarela|muçarela|churrasc\w+|sushi|comida|sobremesa|bolos?|brigadeiros?|doceria|confeitaria|padaria|cantina)$/,
  pet: /^(pet|petshop|pets|cachorr\w+|caes|cao|gat[oa]s?|racao|racoes|coleiras?|tosa|veterinari\w+|filhotes?|petiscos?)$/,
  moda: /^(roupas?|vestidos?|blusas?|camisetas?|calcas?|saias?|bolsas?|croche|sapatos?|tenis|bijuterias?|moda|boutique)$/,
  beleza: /^(cabelos?|unhas?|manicure|maquiagem|barba|barbearia|salao|sobrancelhas?|cabeleireir\w+)$/,
  flores: /^(buque|buques|rosas|orquideas?|floricultura|arranjos?)$/,
  oculos: /^(oculos|armacao|armacoes|lentes?|otica)$/,
  carro: /^(pneus?|carros?|motor|oficina|mecanic\w+)$/,
};

/** O ramo que aparece no texto, se for um só. */
export function ramoDoTexto(texto: string): string | null {
  const ps = palavras(texto);
  const achou = Object.keys(RAMOS).filter((r) => ps.some((p) => RAMOS[r].test(p.t)));
  return achou.length === 1 ? achou[0] : null;
}

/** A foto ou a legenda combina com outro negócio da pessoa, e não com este? Sem certeza dos dois lados: null. */
export function pareceDeOutro(texto: string, atual: string, candidatos: Candidato[]): string | null {
  const ramo = ramoDoTexto(texto);
  const de = (c: Candidato) => ramoDoTexto(`${c.nome} ${c.ramo ?? ""}`);
  const daqui = candidatos.find((c) => c.id === atual);
  const ramoDaqui = daqui ? de(daqui) : null;
  if (!ramo || !ramoDaqui || ramoDaqui === ramo) return null;
  const outros = candidatos.filter((c) => c.id !== atual && de(c) === ramo);
  return outros.length === 1 ? outros[0].id : null;
}

// ---------- A decisão ----------

export type Entrada = {
  agora: number;
  tipo: "texto" | "midia";
  /** Texto, áudio transcrito ou legenda (de qualquer foto do mesmo álbum). */
  texto: string;
  /** Só negócios em que a pessoa tem vínculo agora. */
  candidatos: Candidato[];
  /** Assunto da conversa, se ainda é dela. */
  atual: string | null;
  assuntoAt?: number;
  /** Quando o assunto mudou por citação ou aviso (não por toque no nome). */
  trocaCitadaAt?: number;
  /** Negócio da mensagem que ela respondeu, quando o aplicativo informa. */
  respondeA?: string | null;
  /** Há uma pergunta "de qual negócio?" sem resposta. */
  perguntaAberta?: boolean;
  /** Negócios com algo esperando o OK (ou a resposta) dela agora. */
  esperando?: string[];
  /** O Ravi acabou de pedir algo neste assunto ("Quando?", "O que você quer mudar?"). */
  fluxoAberto?: boolean;
  avisos?: Array<{ businessId: string; at: number }>;
  ultimasFotos?: { businessId: string; at: number } | null;
};

export type MotivoPergunta = "dois" | "mesmo_nome" | "sera" | "outro" | "ok" | "sem_assunto" | "parado" | "aviso" | "troca_recente" | "ramo";

export type Decisao =
  /** Segue no assunto (`deduzido`: ela não disse, então o Ravi conta qual foi). */
  | { acao: "segue" | "troca"; id: string; porque: "disse" | "respondeu" | "ok" | "aviso" | "assunto" | "unico"; deduzido?: boolean }
  /** Só disse o nome: muda o assunto, sem mais nada a fazer. */
  | { acao: "escolhe"; id: string }
  /** Respondeu a pergunta aberta. `resto`: a mensagem ainda pede alguma coisa. */
  | { acao: "responde"; id: string; resto: boolean }
  /** As últimas fotos são deste. */
  | { acao: "corrige"; id: string; resto: boolean }
  /** Com a pergunta aberta: entra na espera. */
  | { acao: "junta" }
  | { acao: "pergunta"; motivo: MotivoPergunta; opcoes: string[] };

export function decidirNegocio(e: Entrada): Decisao {
  const { agora, atual, candidatos } = e;
  const midia = e.tipo === "midia";
  const ir = (id: string, porque: Extract<Decisao, { porque: string }>["porque"], deduzido = false): Decisao => ({
    acao: id === atual ? "segue" : "troca",
    id,
    porque,
    ...(deduzido ? { deduzido: true } : {}),
  });
  const podem = midia ? candidatos.filter((c) => c.podeEnviar !== false) : candidatos;
  const todos = (podem.length ? podem : candidatos).map((c) => c.id);
  const perguntar = (motivo: MotivoPergunta, primeiro: Array<string | null> = []): Decisao => {
    const opcoes = [...new Set([...primeiro.filter((x): x is string => Boolean(x)), ...todos])];
    return { acao: "pergunta", motivo, opcoes };
  };
  const so = (ids: Array<string | null>, motivo: MotivoPergunta): Decisao => {
    const opcoes = [...new Set(ids.filter((x): x is string => Boolean(x)))];
    return opcoes.length > 1 ? { acao: "pergunta", motivo, opcoes } : perguntar(motivo, opcoes);
  };

  // 1. O que ela disse.
  let cits = citados(e.texto, candidatos);
  const fotosDe = e.ultimasFotos && agora - e.ultimasFotos.at < REGRA.CORRECAO_MS ? e.ultimasFotos.businessId : null;
  if (cits.some((c) => c.negado)) {
    const firmes = cits.filter((c) => !c.negado);
    const negou = cits.find((c) => c.negado)!.ids[0];
    if (firmes.length) cits = firmes;
    else if (negou === atual || negou === fotosDe) {
      const outros = candidatos.filter((c) => c.id !== negou).map((c) => c.id);
      if (outros.length !== 1) return { acao: "pergunta", motivo: "outro", opcoes: outros };
      cits = cits.map((c) => ({ ...c, ids: outros }));
    }
  }
  const certos = [...new Set(cits.filter((c) => c.certo && c.ids.length === 1).map((c) => c.ids[0]))];
  const nomes = [...new Set(cits.flatMap((c) => c.ids))];
  const resto = !midia && !soONome(e.texto, cits);

  if (e.perguntaAberta && !midia) return nomes.length === 1 ? { acao: "responde", id: nomes[0], resto } : { acao: "junta" };
  if (certos.length > 1) return { acao: "pergunta", motivo: "dois", opcoes: certos };
  const repetido = cits.find((c) => c.ids.length > 1 && !c.ids.some((id) => certos.includes(id)));
  if (repetido && !certos.length) return { acao: "pergunta", motivo: "mesmo_nome", opcoes: repetido.ids };
  if (certos.length === 1) {
    const id = certos[0];
    if (midia) return ir(id, "disse");
    if (fotosDe && fotosDe !== id && (!resto || apontaFotos(e.texto))) return { acao: "corrige", id, resto };
    return resto ? ir(id, "disse") : { acao: "escolhe", id };
  }
  if (nomes.length && !(nomes.length === 1 && nomes[0] === atual)) return so([...nomes, atual], "sera");

  // 2. Respondeu em cima de uma mensagem: vale o negócio dela.
  if (e.respondeA && candidatos.some((c) => c.id === e.respondeA)) return ir(e.respondeA, "respondeu");
  if (ehOutroNegocio(e.texto) && atual) {
    const outros = todos.filter((id) => id !== atual);
    if (outros.length === 1) return ir(outros[0], "disse");
    if (outros.length) return { acao: "pergunta", motivo: "outro", opcoes: outros };
  }
  if (e.perguntaAberta) return { acao: "junta" };
  if (midia && todos.length === 1) return ir(todos[0], "unico", true);

  // 3. "Pode" solto vale para o cartão que espera; em mais de um negócio, pergunta.
  if (!midia && ehSimOuNao(e.texto)) {
    const abertos = [...new Set(e.esperando ?? [])].filter((id) => candidatos.some((c) => c.id === id));
    if (abertos.length === 1) return ir(abertos[0], "ok");
    if (abertos.length > 1) return { acao: "pergunta", motivo: "ok", opcoes: abertos };
  }

  // 4. O assunto da conversa, se ainda é recente e claro.
  if (!midia && atual && e.fluxoAberto) return ir(atual, "assunto");
  const assuntoAt = e.assuntoAt ?? 0;
  const novos = (e.avisos ?? []).filter((a) => a.at > assuntoAt && agora - a.at < REGRA.AVISO_VALE_MS && candidatos.some((c) => c.id === a.businessId));
  const deOutros = [...new Set(novos.filter((a) => a.businessId !== atual).map((a) => a.businessId))];
  const recente = agora - Math.max(assuntoAt, ...novos.filter((a) => a.businessId === atual).map((a) => a.at)) < REGRA.ASSUNTO_RECENTE_MS;
  if (!midia && ehCumprimento(e.texto) && atual) return ir(atual, "assunto");
  if (deOutros.length) {
    const pedido = midia || ehPedido(e.texto);
    if (!pedido && deOutros.length === 1 && !(atual && recente)) return ir(deOutros[0], "aviso");
    return so([...deOutros, atual], "aviso");
  }
  if (!atual) return perguntar("sem_assunto");
  if (!recente) return perguntar("parado", [atual]);
  if (midia && e.trocaCitadaAt !== undefined && agora - e.trocaCitadaAt < REGRA.TROCA_RECENTE_MS) return perguntar("troca_recente", [atual]);
  if (midia || ehPedido(e.texto)) {
    const outro = pareceDeOutro(e.texto, atual, candidatos);
    if (outro) return so([outro, atual], "ramo");
  }
  return ir(atual, "assunto", midia);
}

// ---------- Um pedido para cada negócio ----------

/**
 * "faz um post pra Tina e outro pro Sweet" → o pedido de cada um, sem o nome do outro. null = não dá para
 * separar com segurança (os dois nomes no mesmo pedido).
 */
export function separarPedidos(bruto: string, candidatos: Candidato[]): Array<{ id: string; texto: string }> | null {
  const texto = bruto.normalize("NFC");
  const cits = citados(texto, candidatos).filter((c) => c.certo && c.ids.length === 1 && !c.negado);
  if (new Set(cits.map((c) => c.ids[0])).size < 2) return null;
  const partes: Array<{ id: string; texto: string }> = [];
  let ini = 0;
  for (let i = 0; i < cits.length; i++) {
    const prox = cits[i + 1];
    let fim = texto.length;
    if (prox) {
      const meio = dobra(texto).slice(cits[i].fim, prox.ini);
      const cortes = [...meio.matchAll(/,?\s+e\s+|[;.\n]+\s*(?:e\s+)?|,\s*/g)];
      // O último corte que começa um pedido ("e outro pro", ". Faz um", "e " colado no nome).
      const comeca = /^$|^(outr[oa]|uma?|tambem|pr[oa]|para|d[oa]|n[oa]|o|a|faz|faca|cria|posta|publica|monta|manda|quero|muda|responde|agenda)\b/;
      const corte = cortes.findLast((x) => comeca.test(meio.slice(x.index + x[0].length).trim()));
      if (!corte) {
        if (prox.ids[0] === cits[i].ids[0]) continue;
        return null;
      }
      fim = cits[i].fim + corte.index;
      partes.push({ id: cits[i].ids[0], texto: texto.slice(ini, fim).trim() });
      ini = fim + corte[0].length;
    } else partes.push({ id: cits[i].ids[0], texto: texto.slice(ini).trim() });
  }
  // "outro pro Sweet", "Sweet": o que pedir vem do primeiro ("faz um post").
  const base = /^(.*?\b(?:post|posts|story|stories|storie|reel|reels|carrossel|video|arte)\b)/.exec(dobra(partes[0].texto));
  const cabeca = base ? partes[0].texto.slice(0, base[1].length) : null;
  const out: Array<{ id: string; texto: string }> = [];
  for (const [i, p] of partes.entries()) {
    let t = p.texto;
    const faltaVerbo = i > 0 && !/\b(faz|faca|cria|posta|publica|monta|manda|quero|muda|troca|responde|agenda|apaga|coloca|bota)\b/.test(dobra(t));
    if (faltaVerbo) {
      if (!cabeca) return null;
      const semOutro = t.replace(/^\s*(outr[oa]|um[a]?|tamb[eé]m)\b\s*/i, "");
      t = `${cabeca} ${/^\s*(pr[ao]s?|para|d[aeo]s?|n[ao]s?)\b/i.test(semOutro) ? semOutro : `para ${semOutro}`}`;
    }
    const antes = out.find((x) => x.id === p.id);
    if (antes) antes.texto = `${antes.texto}. ${t}`;
    else out.push({ id: p.id, texto: t });
  }
  return out;
}

/**
 * No site o assunto é o negócio aberto na tela. Falou de outro: oferece a troca antes de mandar qualquer coisa.
 * `partes`: os dois no mesmo pedido, um de cada vez. null = segue como está.
 */
export function ofertaNoSite(texto: string, atual: string, candidatos: Candidato[]): { outros: string[]; partes: Array<{ id: string; texto: string }> | null } | null {
  if (candidatos.length < 2) return null;
  const cits = citados(texto, candidatos).filter((c) => !c.negado);
  const ids = [...new Set(cits.flatMap((c) => c.ids))];
  const outros = ids.filter((id) => id !== atual);
  // "Sweet" com o Sweet aberto, quando o nome serve a dois: vale o da tela.
  if (!outros.length || cits.every((c) => c.ids.includes(atual))) return null;
  const partes = separarPedidos(texto, candidatos);
  return { outros, partes: partes?.some((p) => p.id === atual) ? partes : null };
}

// ---------- Mensagens ----------

export const nomeLimpo = (nome: string) => clip(nome.replace(/[*_~`\n]/g, " ").replace(/\s+/g, " ").trim(), 60);

/** Identifica o negócio num botão (o id inteiro não cabe nos 64 bytes do Telegram). Sempre conferido entre os da pessoa. */
export const chaveDoNegocio = (id: string) => hashKey(id);

export const botaoDoLote = (loteId: string, n: { id: string; nome: string }): OutButton => ({
  id: replyId({ kind: "lote", loteId, seen: chaveDoNegocio(n.id) }),
  title: nomeLimpo(n.nome),
});

/** No lugar da chave do negócio: "Agora não" (as chaves têm pelo menos 8 letras). */
export const AGORA_NAO = "nao";

const o = (nome: string) => `*${nomeLimpo(nome)}*`;

const PERGUNTA: Record<MotivoPergunta, string> = {
  dois: "Vou fazer um de cada vez, para não misturar. Por qual eu começo?",
  mesmo_nome: "Você tem mais de um negócio com esse nome. Qual deles?",
  sera: "De qual negócio você está falando?",
  outro: "Qual negócio, então?",
  ok: "Tem coisa esperando a sua resposta em mais de um negócio. Você está respondendo sobre qual?",
  sem_assunto: "De qual negócio você está falando?",
  parado: "De qual negócio você está falando?",
  aviso: "De qual negócio você está falando?",
  troca_recente: "De qual negócio você está falando?",
  ramo: "De qual negócio você está falando?",
};

export type Espera = { pedido: boolean; fotos: number; videos: number };

/** A pergunta, uma vez só, com um botão por negócio. */
export function perguntaDeNegocio(provider: Provider, motivo: MotivoPergunta, loteId: string, opcoes: Array<{ id: string; nome: string }>, espera: Espera): OutMsg {
  const n = espera.fotos + espera.videos;
  const coisa = espera.videos && espera.fotos ? "isso que você mandou" : espera.videos ? (n > 1 ? "esses vídeos" : "esse vídeo") : n > 1 ? "essas fotos" : "essa foto";
  const fotos = n > 0 && motivo !== "dois" && motivo !== "mesmo_nome";
  const base = fotos ? `De qual negócio ${n > 1 && coisa !== "isso que você mandou" ? "são" : "é"} ${coisa}?` : espera.pedido && motivo !== "dois" && motivo !== "mesmo_nome" && motivo !== "ok" ? "Para qual negócio eu faço?" : PERGUNTA[motivo];
  const limite = LIMITS[provider];
  const body = opcoes.length > limite.maxChoices ? `${base}\nSe não estiver aqui embaixo, escreva o nome.` : base;
  const botoes = opcoes.map((x) => botaoDoLote(loteId, x));
  if (opcoes.length <= limite.maxButtons) return { kind: "buttons", body, buttons: botoes };
  return { kind: "list", body, button: "Escolher negócio", rows: botoes.slice(0, limite.maxChoices).map((b) => ({ ...b, ...(b.title.length > 24 ? { description: b.title } : {}) })) };
}

/** Guardou sem ela dizer de quem era: conta onde, com o jeito de corrigir. */
export function avisoDeFotos(provider: Provider, loteId: string, onde: { nome: string }, outros: Array<{ id: string; nome: string }>): OutMsg {
  return {
    kind: "buttons",
    body: `Vou guardar em ${o(onde.nome)}. Se for de outro negócio, ${outros.length > LIMITS[provider].maxButtons ? "toque nele ou escreva o nome" : "toque nele"}:`,
    buttons: outros.slice(0, LIMITS[provider].maxButtons).map((x) => botaoDoLote(loteId, x)),
  };
}

/** Negócio dela que ainda não está neste Telegram: só liga se ela tocar. */
export const ofertaDeLigar = (loteId: string, n: { id: string; nome: string }): OutMsg => ({
  kind: "buttons",
  body: `Você também cuida de ${o(n.nome)}. Quer cuidar dele por aqui também?`,
  buttons: [
    { ...botaoDoLote(loteId, n), title: "Sim" },
    { id: replyId({ kind: "lote", loteId, seen: AGORA_NAO }), title: "Agora não" },
  ],
});

/** O que aparece na foto é do ramo de outro negócio dela: pergunta antes de usar. */
export const perguntaDeFoto = (loteId: string, outro: { id: string; nome: string }, aqui: { id: string; nome: string }): OutMsg => ({
  kind: "buttons",
  body: `Guardei em ${o(aqui.nome)}, mas parece ser de ${o(outro.nome)}. De qual negócio é?`,
  buttons: [botaoDoLote(loteId, outro), botaoDoLote(loteId, aqui)],
});

export const TEXTO = {
  agoraEm: (nome: string) => `Certo, agora é ${o(nome)}.`,
  guardarEm: (nome: string) => `Certo, vou guardar em ${o(nome)}.`,
  falamosDe: (nome: string) => `Pronto, agora falamos de ${o(nome)}. Pode pedir.`,
  jaE: (nome: string) => `Certo, é ${o(nome)} mesmo. Pode pedir.`,
  jaEsta: (nome: string) => `Já está em ${o(nome)}.`,
  jaFoi: (foi: string, agora: string) => `Esse pedido já foi para ${o(foi)}. Agora estamos falando de ${o(agora)}: pode pedir.`,
  ligado: (nome: string) => `Pronto, agora eu cuido de ${o(nome)} por aqui também.`,
  mandeDeNovo: "Pode me pedir de novo o que você queria.",
  toque: "Antes, me diga aqui embaixo:",
  recusou: (fotos: number, aqui: string | null) =>
    `Tudo bem. ${fotos > 1 ? "Não guardei essas fotos" : fotos ? "Não guardei essa foto" : "Não fiz esse pedido"}.${aqui ? ` Se for para ${o(aqui)}, mande de novo.` : ""}`,
  recusouCorrigir: (aqui: string) => `Tudo bem. Ficou como estava, em ${o(aqui)}.`,
  venceu: (nome: string) => `Passou muito tempo e eu não guardei o que você tinha mandado. Pode mandar de novo? Agora estamos falando de ${o(nome)}.`,
  depoisEsse: (nome: string) => `Comecei por esse. Quando quiser o de ${o(nome)}, toque aqui:`,
  ocupado: (nome: string) => `Estou terminando um post de ${o(nome)} e ele pode usar essa foto. Espere uns minutos e toque de novo, ou me mande a foto outra vez dizendo de qual negócio é.`,
  naoAchei: (nome: string) => `Não consegui passar essas fotos. Mande de novo, que eu guardo em ${o(nome)}.`,
  semPermissao: (nome: string) => `Você não pode mandar fotos para ${o(nome)}. Peça ao dono do negócio.`,
  moveu: (n: number, para: string, emPost: number, de: string) =>
    [
      n ? `Pronto, passei ${n > 1 ? `os ${n} arquivos` : "o arquivo"} para ${o(para)}.` : "",
      emPost ? `${emPost > 1 ? `${emPost} já estão` : n ? "1 já está" : "Esse arquivo já está"} em uso em ${o(de)} e ${emPost > 1 ? "ficaram" : "ficou"} lá.` : "",
    ]
      .filter(Boolean)
      .join(" "),
} as const;

/** O nome do negócio em cima da mensagem: no cartão com botões, se houver; senão na primeira (ou na última) de texto. */
export function comNome(msgs: OutMsg[], nome: string | null | undefined, onde: "primeira" | "ultima" = "primeira"): OutMsg[] {
  if (!nome || !msgs.length) return msgs;
  const limpo = nomeLimpo(nome);
  const titulo = `*${limpo}*`;
  const corpo = (m: OutMsg): string | null =>
    m.kind === "text" ? m.text : m.kind === "buttons" || m.kind === "list" ? m.body : (m.kind === "image" || m.kind === "video") && m.buttons?.length ? (m.caption ?? "") : null;
  const cartao = msgs.findLastIndex((m) => m.kind === "buttons" || m.kind === "list" || ((m.kind === "image" || m.kind === "video") && Boolean(m.buttons?.length)));
  const texto = onde === "ultima" ? msgs.findLastIndex((m) => corpo(m) !== null) : msgs.findIndex((m) => corpo(m) !== null);
  const i = cartao >= 0 ? cartao : texto;
  if (i < 0) return [{ kind: "text", text: titulo }, ...msgs];
  const atual = corpo(msgs[i]) ?? "";
  if (atual.split("\n")[0].includes(limpo)) return msgs;
  const novo = atual ? `${titulo}\n${atual}` : titulo;
  // Cartão ou legenda no limite do canal: o nome vai numa mensagem própria, antes.
  if (msgs[i].kind !== "text" && novo.length > 1024) return [...msgs.slice(0, i), { kind: "text", text: titulo }, ...msgs.slice(i)];
  return msgs.map((m, k) => (k !== i ? m : m.kind === "text" ? { ...m, text: novo } : m.kind === "buttons" || m.kind === "list" ? { ...m, body: novo } : { ...m, caption: novo })) as OutMsg[];
}
