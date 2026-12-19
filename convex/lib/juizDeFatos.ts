// Conferência dos textos contra a ficha (lib/ficha): uma chamada curta para conferir, no máximo uma para corrigir.
import { geminiJson, hasGemini } from "./gemini";
import { dropUnproven } from "./factGuard";
import { coberta, cortar, formaForte, frasesDe, juizPedido, JUIZ_SCHEMA, JUIZ_SYSTEM, lerJuiz, pecasDoErro, REESCREVE_SYSTEM, reescrevePedido, semProvaPelaForma, trocarFrases, type Fato, type Frase, type PecaDeTexto, type SemProva } from "./ficha";
import { applyRewrite, REWRITE_SCHEMA } from "./promiseGuard";
import { noDashes } from "./writingStyle";

export type Conferencia = { pecas: PecaDeTexto[]; corrigidas: string[]; porIa: boolean };
type Opcoes = {
  postAt?: number;
  /** Frases já aprovadas nesta geração: não pagam outra conferência. */
  aprovadas?: Set<string>;
  /** Falso: o que não tem prova é cortado direto. */
  reescrever?: boolean;
};

/** null: a IA não respondeu direito. */
async function julgar(frases: Frase[], fatos: Fato[], postAt?: number): Promise<SemProva[] | null> {
  if (!hasGemini()) return null;
  try {
    const raw = await geminiJson<unknown>({
      system: JUIZ_SYSTEM,
      parts: [{ text: juizPedido(frases, fatos) }],
      schema: JUIZ_SCHEMA,
      temperature: 0,
      maxOutputTokens: 2000,
      timeoutMs: 25_000,
      retries: 0,
      label: "fatos",
    });
    return lerJuiz(raw, frases, fatos, postAt);
  } catch {
    return null;
  }
}

/** Sem a IA: número solto, forma de afirmação forte e a lista antiga de palavras. Na dúvida, corta. */
function reserva(frases: Frase[], fatos: Fato[], postAt?: number): SemProva[] {
  const fontes = { texts: fatos.map((f) => f.texto), hasReviews: fatos.some((f) => f.fonte === "cliente") };
  return [
    ...semProvaPelaForma(frases, fatos, postAt),
    ...frases.flatMap((f) => {
      const forma = formaForte(f.texto) ?? (dropUnproven(f.texto, fontes) !== f.texto ? "algo que não está no cadastro" : null);
      return forma ? [{ peca: f.peca, frase: f.texto, afirma: forma }] : [];
    }),
  ];
}

/** Confere sem mexer no texto. */
export async function afirmacoesSemProva(pecas: PecaDeTexto[], fatos: Fato[], o: Opcoes = {}): Promise<{ erros: SemProva[]; porIa: boolean }> {
  const frases = frasesDe(pecas).filter((f) => !o.aprovadas?.has(f.texto) && (!coberta(f.texto, fatos) || semProvaPelaForma([f], fatos, o.postAt).length)).map((f, i) => ({ ...f, n: i + 1 }));
  if (!frases.length) return { erros: [], porIa: true };
  const julgado = await julgar(frases, fatos, o.postAt);
  const erros = julgado ?? reserva(frases, fatos, o.postAt);
  for (const f of frases) if (!erros.some((e) => e.frase === f.texto)) o.aprovadas?.add(f.texto);
  return { erros, porIa: julgado !== null };
}

/** Confere, corrige uma vez e corta o que sobrar. O texto que sai daqui só afirma o que a ficha sustenta. */
export async function conferirFatos(pecas: PecaDeTexto[], fatos: Fato[], o: Opcoes = {}): Promise<Conferencia> {
  const opcoes = { ...o, aprovadas: o.aprovadas ?? new Set<string>() };
  const { erros, porIa } = await afirmacoesSemProva(pecas, fatos, opcoes);
  if (!erros.length) return { pecas, corrigidas: [], porIa };
  const corrigidas = [...new Set(erros.map((e) => e.afirma))];
  let atual = pecas;
  let restam = erros;
  if (o.reescrever !== false && porIa) {
    try {
      const novas = applyRewrite(
        pecasDoErro(erros),
        await geminiJson<unknown>({
          system: REESCREVE_SYSTEM,
          parts: [{ text: reescrevePedido(pecas, erros, fatos) }],
          schema: REWRITE_SCHEMA as unknown as Record<string, unknown>,
          temperature: 0.3,
          maxOutputTokens: 1500,
          timeoutMs: 25_000,
          retries: 0,
          label: "fatos-correcao",
        }),
      );
      if (novas) {
        atual = trocarFrases(pecas, erros, novas.map((n, i) => ({ id: n.id, text: noDashes(/[.]$/.test(erros[i].frase) ? n.text : n.text.replace(/(?<!\.)\.$/, "")) })));
        restam = (await afirmacoesSemProva(atual, fatos, opcoes)).erros;
      }
    } catch {
      // Sem a correção, o corte resolve.
    }
  }
  return { pecas: cortar(atual, restam), corrigidas, porIa };
}
