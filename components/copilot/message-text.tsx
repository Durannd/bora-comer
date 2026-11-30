"use client";

import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { stripInternalMarkup } from "@/lib/internalMarkup";

// **negrito** primeiro; depois *itálico* (precisa de letra colada nos dois asteriscos, então "4 * 5" não casa).
const INLINE = /(\*\*[^*\n]+?\*\*|\*[^*\s](?:[^*\n]*?[^*\s])?\*)/g;

/** Texto puro sem asteriscos soltos (marcação incompleta durante a revelação ou mal fechada) nem crases. */
const plain = (chunk: string) => chunk.replace(/`([^`]+)`/g, "$1").replace(/\*+/g, "");

/** Negrito com **texto** e itálico com *texto*; o resto é texto puro (sem HTML vindo do modelo). */
export function inline(text: string): ReactNode[] {
  return text.split(INLINE).map((chunk, i) => {
    if (chunk.length > 4 && chunk.startsWith("**") && chunk.endsWith("**")) {
      return (
        <strong key={i} className="font-semibold">
          {plain(chunk.slice(2, -2))}
        </strong>
      );
    }
    if (chunk.length > 2 && chunk.startsWith("*") && chunk.endsWith("*") && !chunk.startsWith("**")) {
      return <em key={i}>{plain(chunk.slice(1, -1))}</em>;
    }
    return <Fragment key={i}>{plain(chunk)}</Fragment>;
  });
}

/** Markdown mínimo: parágrafos, listas com "-"/"*"/"1." e negrito. */
export function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={blocks.length} className={list.ordered ? "list-decimal space-y-1 pl-5" : "list-disc space-y-1 pl-5"}>
        {list.items.map((item, i) => (
          <li key={i}>{inline(item)}</li>
        ))}
      </Tag>,
    );
    list = null;
  };
  // T10: marcação interna do modelo (<cartao_confirmacao>…) nunca aparece, nem em mensagem antiga gravada.
  for (const raw of stripInternalMarkup(text).split("\n")) {
    const line = raw.trim();
    const bullet = line.match(/^[-*•]\s+(.*)$/);
    const ordered = line.match(/^\d+[.)]\s+(.*)$/);
    if (bullet || ordered) {
      const isOrdered = Boolean(ordered);
      if (list && list.ordered !== isOrdered) flush();
      list ??= { ordered: isOrdered, items: [] };
      list.items.push((bullet ?? ordered)![1]);
      continue;
    }
    flush();
    if (line) blocks.push(<p key={blocks.length}>{inline(line.replace(/^#+\s*/, ""))}</p>);
  }
  flush();
  return <div className="space-y-2 leading-relaxed">{blocks}</div>;
}

function subscribeVisibility(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

const REDUCED = "(prefers-reduced-motion: reduce)";
function subscribeReducedMotion(onChange: () => void) {
  const mql = window.matchMedia(REDUCED);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

/** Tempo total da revelação: a resposta inteira aparece em no máximo ~1,5 s, qualquer que seja o tamanho. */
export const REVEAL_MS = 1500;
const TICK_MS = 30;

/**
 * Revela a resposta aos poucos quando ela chega durante a sessão (efeito de streaming), por TEMPO e não
 * por quadro: com o requestAnimationFrame estrangulado (aba lenta, economia de bateria) uma resposta longa
 * levava mais de um minuto. Mensagens antigas aparecem inteiras; com a aba em segundo plano ou com
 * "reduzir movimento", mostra tudo de uma vez. `done` diz quando o texto terminou (para mostrar as
 * sugestões só depois).
 */
export function useReveal(text: string, live: boolean): { visible: string; done: boolean } {
  const [shown, setShown] = useState(live ? 0 : Number.POSITIVE_INFINITY);
  const start = useRef<number | null>(null);
  const hidden = useSyncExternalStore(
    subscribeVisibility,
    () => document.hidden,
    () => false,
  );
  const reduced = useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
  const skip = hidden || reduced;
  useEffect(() => {
    if (!live || shown >= text.length) return;
    // setState só dentro do timer (nunca no corpo do efeito); o relógio é performance.now().
    const timer = setTimeout(
      () => {
        if (skip) {
          // Encerra a animação de vez: ao voltar para a aba o texto não "encolhe" e recomeça.
          setShown(Number.POSITIVE_INFINITY);
          return;
        }
        const now = performance.now();
        if (start.current === null) start.current = now;
        const elapsed = now - start.current;
        setShown((s) =>
          elapsed >= REVEAL_MS ? Number.POSITIVE_INFINITY : Math.max(s + 1, Math.ceil((text.length * elapsed) / REVEAL_MS)),
        );
      },
      skip ? 0 : TICK_MS,
    );
    return () => clearTimeout(timer);
  }, [live, shown, text.length, skip]);
  const done = !live || skip || shown >= text.length;
  return { visible: done ? text : text.slice(0, shown), done };
}

/** Texto já revelado + cursor enquanto a revelação não termina. */
export function RevealView({ text, typing }: { text: string; typing: boolean }) {
  return (
    <div aria-live="polite">
      <RichText text={text} />
      {typing && <span className="bg-foreground/60 ml-0.5 inline-block h-4 w-1.5 animate-pulse align-middle" aria-hidden="true" />}
    </div>
  );
}

export function RevealText({ text, live }: { text: string; live: boolean }) {
  const { visible, done } = useReveal(text, live);
  return <RevealView text={visible} typing={!done} />;
}
