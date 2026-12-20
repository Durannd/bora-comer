// Do cadastro ao primeiro post: qual é a próxima tela. Puro (sem React nem Convex), para testar.
// O passo sai do estado real do servidor; no aparelho fica só o "Fazer depois" de cada conexão.

export type FirstPostStep = "telegram" | "instagram" | "foto" | "post" | "fim";

/** O que a pessoa deixou para depois (ou encerrou) neste aparelho. */
export type Skipped = { telegram?: boolean; instagram?: boolean; fim?: boolean };

export type FirstPostFacts = {
  /** O Telegram está ligado neste ambiente (sem isso a tela não tem o que oferecer). */
  telegramAvailable: boolean;
  telegramLinked: boolean;
  instagramConnected: boolean;
  posts: ReadonlyArray<{ _id: string; status: string; createdAt: number }>;
};

/** Estados de um post que o dono já aprovou. "aprovado" = pronto para guardar, sem Instagram. */
const APPROVED = new Set(["aprovado", "agendado", "publicando", "publicado"]);

/** O post mais novo que espera o "Gostei". */
export function waitingPost<P extends { status: string; createdAt: number }>(posts: readonly P[]): P | null {
  return posts.filter((p) => p.status === "aprovacao").reduce<P | null>((best, p) => (!best || p.createdAt > best.createdAt ? p : best), null);
}

export function firstPostStep(facts: FirstPostFacts, skipped: Skipped = {}): FirstPostStep {
  if (skipped.fim || facts.posts.some((p) => APPROVED.has(p.status))) return "fim";
  // Já tem post esperando: ver o resultado vale mais que voltar às conexões.
  if (waitingPost(facts.posts)) return "post";
  if (facts.telegramAvailable && !facts.telegramLinked && !skipped.telegram) return "telegram";
  if (!facts.instagramConnected && !skipped.instagram) return "instagram";
  return "foto";
}

/** Por que o post não saiu: limite do dia, limite do mês, muito trabalho ou a própria foto. */
export type PhotoProblem = "limite" | "plano" | "ocupado" | "foto";
export function photoProblem(message: string | undefined | null): PhotoProblem {
  const m = (message ?? "").toLowerCase();
  if (/limite di[áa]rio|limite de hoje|por hoje já fiz/.test(m)) return "limite";
  if (/por m[êe]s e todos|neste m[êe]s|plano acabou|sem plano ativo/.test(m)) return "plano";
  if (/grande demais|sumiu|formato|acima de|apenas fotos|heic/.test(m)) return "foto";
  return "ocupado";
}

/** Volta da autorização do Instagram: o que dizer, sem culpar a pessoa. */
export function instagramHelp(code: string | null | undefined): string {
  switch (code) {
    case "ig_denied":
      return "O Instagram não foi conectado. Tudo bem, dá para fazer isso depois.";
    case "ig_sessao":
    case "ig_outra_pessoa":
      return "Não deu para confirmar que foi você quem começou. Tente de novo por aqui, sem trocar de navegador.";
    case "ig_expired":
    case "ig_state":
    case "ig_code":
      return "Passou do tempo para conectar. É só tentar de novo, ou deixar para depois.";
    case "ig_sem_conta":
      return "O Instagram só deixa conectar conta profissional. É grátis e você muda no próprio aplicativo do Instagram. Se quiser, siga em frente e faça isso depois.";
    case "ig_varias_contas":
      return "Você tem mais de uma conta no Instagram. Tente de novo e escolha só a conta deste negócio.";
    default:
      return "O Instagram ainda não liberou a sua conta para o Ravi. Não é nada que você fez. Nesta fase, a equipe do Ravi libera cada conta e ajuda nesse passo. Pode seguir: seu post fica pronto do mesmo jeito.";
  }
}

// ---------- Guardado no aparelho ----------

const SKIP_KEY = "ravi:primeiro-post:";
const IG_KEY = "ravi:primeiro-post-instagram";
/** A autorização do Instagram vale 10 min; depois disso a volta não é mais deste cadastro. */
const IG_TTL_MS = 15 * 60 * 1000;

function read<T>(key: string): T | null {
  try {
    return JSON.parse(window.localStorage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Aba privada: só não lembra do "Fazer depois".
  }
}

export const readSkipped = (businessId: string): Skipped => read<Skipped>(SKIP_KEY + businessId) ?? {};
export function skip(businessId: string, what: keyof Skipped): Skipped {
  const next = { ...readSkipped(businessId), [what]: true };
  write(SKIP_KEY + businessId, next);
  return next;
}

export const markInstagramTrip = () => write(IG_KEY, Date.now());
export const clearInstagramTrip = () => write(IG_KEY, null);
/** A pessoa saiu daqui para o Instagram há pouco e ainda não voltou pela porta certa? */
export const onInstagramTrip = (): boolean => Date.now() - (read<number>(IG_KEY) ?? 0) < IG_TTL_MS;

/** Respostas do cadastro ainda sem negócio criado (fechar no meio não apaga o que ela escreveu). */
export type Draft = { name: string; niche: string; city: string };
const DRAFT_KEY = "ravi:cadastro";
export const readDraft = (): Draft => ({ name: "", niche: "", city: "", ...read<Partial<Draft>>(DRAFT_KEY) });
export const writeDraft = (draft: Draft | null) => write(DRAFT_KEY, draft);
/** Primeira pergunta sem resposta (todas respondidas: a última, para ela tocar em Continuar). */
export function nextQuestion(draft: Draft): keyof Draft {
  return !draft.name.trim() ? "name" : !draft.niche.trim() ? "niche" : "city";
}
