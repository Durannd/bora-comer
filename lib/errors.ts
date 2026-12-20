// Mensagem amigável a partir de um erro do Convex. Em produção o Convex esconde a mensagem de
// `Error` comum ("Server Error"); só o `ConvexError.data` chega ao cliente.
import { ConvexError } from "convex/values";

export const GENERIC_ERROR = "Não deu certo agora. Tente de novo em instantes.";

/** Erro do PRÓPRIO navegador com texto já amigável (ex.: falha ao gerar as imagens dos slides). */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}

function fromData(data: unknown): string | null {
  if (typeof data === "string") return data.trim() || null;
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    for (const k of ["message", "mensagem", "erro"])
      if (typeof d[k] === "string" && (d[k] as string).trim()) return (d[k] as string).trim();
  }
  return null;
}

/**
 * O que a pessoa pode fazer com o erro:
 * internet, ocupado: tentar de novo resolve. limite: só amanhã ou no mês que vem. plano: ver o plano. foto: trocar a
 * foto. indisponivel: a função está fora do ar, o resto continua. pedido: o texto já diz o que fazer. falha: não
 * sabemos (pode ser defeito nosso), então a segunda seguida oferece a equipe.
 */
export type TipoDeErro = "internet" | "ocupado" | "limite" | "plano" | "foto" | "indisponivel" | "pedido" | "falha";
export type Problema = { tipo: TipoDeErro; texto: string };

export const SEM_INTERNET = "Você está sem internet. Confira o Wi-Fi ou os dados do celular e tente de novo.";
const CAIU_NO_MEIO = "A internet caiu no meio. Pode ter dado certo mesmo assim: confira antes de tentar de novo.";

/** Textos do servidor, na ordem. Sem `texto`, vale o do servidor; "" troca pelo da tela (o original cita termo interno). */
const REGRAS: Array<{ re: RegExp; tipo: TipoDeErro; texto?: string }> = [
  { re: /sem plano ativo/i, tipo: "plano", texto: "Seu plano acabou. Nada foi apagado: com um plano ativo, tudo volta como estava." },
  { re: /por m[êe]s e tod[ao]s|neste m[êe]s/i, tipo: "plano" },
  { re: /imagens com IA hoje/i, tipo: "limite", texto: "Por hoje acabaram as imagens novas. Amanhã tem mais." },
  { re: /limite di[áa]rio|por hoje já fiz/i, tipo: "limite", texto: "Por hoje já fiz bastante. Amanhã eu continuo." },
  { re: /limite de hoje|acesso hoje/i, tipo: "limite" },
  { re: /biblioteca está vazia/i, tipo: "foto", texto: "Ainda não tenho fotos suas. Mande em Posts uma foto do que você vende." },
  { re: /sendo analisad|não está pronta|ainda está olhando/i, tipo: "ocupado", texto: "Ainda estou olhando as suas fotos. Espere um minuto e tente de novo." },
  { re: /fila cheia|muita coisa agora/i, tipo: "ocupado", texto: "Estou com muito trabalho neste momento. Tente de novo em alguns minutos." },
  { re: /mexeu no produto/i, tipo: "foto", texto: "O produto ficou diferente na foto nova, então não usei. A sua foto continua igual. Tente um fundo mais simples, como uma mesa ou uma parede lisa." },
  { re: /conferir a foto nova/i, tipo: "falha", texto: "Não consegui conferir se a foto nova ficou fiel, então não usei. A sua foto continua igual." },
  { re: /roteiro|m[íi]dia v[áa]lida|servi[çc]o de IA|A IA não está/i, tipo: "falha", texto: "" },
  { re: /não está dispon[íi]vel|precisa do Gemini|ligado neste ambiente|não está configurad/i, tipo: "indisponivel", texto: "" },
  { re: /sumiu|arquivo não encontrado|arquivo dessa foto/i, tipo: "foto", texto: "Não achei mais esse arquivo. Mande a foto de novo." },
  { re: /análise demorou|assistir este arquivo/i, tipo: "falha", texto: "Não consegui ver este arquivo. Tente de novo." },
  { re: /grande demais|acima de \d|apenas fotos|formato|heic|abrir ess[ae] (foto|v[íi]deo)/i, tipo: "foto" },
  { re: /^item não encontrado/i, tipo: "pedido", texto: "Isto mudou ou saiu daqui. Feche e abra de novo." },
  { re: /^não (consegui|deu|foi poss[íi]vel)[^.]*\bagora\b|tente de novo (em (instantes|alguns minutos)|mais tarde)/i, tipo: "falha" },
];

function semConexao(error: unknown): string | null {
  const m = error instanceof Error ? error.message : "";
  if (/connection lost/i.test(m)) return CAIU_NO_MEIO;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return SEM_INTERNET;
  return error instanceof TypeError && /fetch|network|load failed/i.test(m) ? "A conexão falhou. Confira a internet e tente de novo." : null;
}

/** Classifica o erro e devolve o texto para a pessoa; nunca expõe a mensagem técnica do servidor. */
export function entenderErro(error: unknown, fallback = GENERIC_ERROR): Problema {
  // ConvexError atravessando fronteiras de bundle pode perder o protótipo: confere o formato.
  const doServidor = error instanceof ConvexError || (error && typeof error === "object" && "data" in error) ? fromData((error as { data: unknown }).data) : null;
  const dito = doServidor ?? (error instanceof UserError ? error.message : null);
  if (!dito) {
    const rede = semConexao(error);
    return rede ? { tipo: "internet", texto: rede } : { tipo: "falha", texto: fallback };
  }
  const regra = REGRAS.find((r) => r.re.test(dito));
  return { tipo: regra?.tipo ?? "pedido", texto: (regra?.texto ?? dito).replace(/\s*\(não cobrei nada\)/g, "") || fallback };
}

/** Só o texto, para aviso passageiro. */
export const errorMessage = (error: unknown, fallback = GENERIC_ERROR): string => entenderErro(error, fallback).texto;

/** Na segunda falha seguida o convite a tentar sai do texto: quem chegou até aqui precisa de outra saída. */
export const semTenteDeNovo = (texto: string): string => texto.replace(/[.,;:]?\s*tente (de novo|outra vez)[^.]*\.?$/i, ".").replace(/^\.$/, texto);

/** Falha que insiste não se resolve tocando outra vez no mesmo botão. */
export const precisaDeAjuda = (p: Problema, seguidas: number): boolean => (p.tipo === "falha" || p.tipo === "ocupado") && seguidas >= 2;
