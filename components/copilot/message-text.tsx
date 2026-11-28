"use client";

import { Fragment, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";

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
  for (const raw of text.split("\n")) {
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

/**
 * Revela a resposta aos poucos quando ela chega durante a sessão (efeito de streaming).
 * Mensagens antigas aparecem inteiras. Com a aba em segundo plano (o navegador pausa o
 * requestAnimationFrame) ou com "reduzir movimento", mostra tudo de uma vez em vez de travar no meio.
 */
export function RevealText({ text, live }: { text: string; live: boolean }) {
  const [shown, setShown] = useState(live ? 0 : Number.POSITIVE_INFINITY);
  const hidden = useSyncExternalStore(subscribeVisibility, () => document.hidden, () => false);
  const reduced = useSyncExternalStore(subscribeReducedMotion, () => window.matchMedia(REDUCED).matches, () => false);
  const skip = hidden || reduced;
  useEffect(() => {
    if (!live || shown >= text.length) return;
    if (skip) {
      // Encerra a animação de vez: ao voltar para a aba o texto não "encolhe" e recomeça.
      const timer = setTimeout(() => setShown(Number.POSITIVE_INFINITY), 0);
      return () => clearTimeout(timer);
    }
    const step = Math.max(3, Math.ceil(text.length / 90));
    const frame = requestAnimationFrame(() => setShown((s) => s + step));
    return () => cancelAnimationFrame(frame);
  }, [live, shown, text.length, skip]);
  const done = skip || shown >= text.length;
  return (
    <div aria-live="polite">
      <RichText text={done ? text : text.slice(0, shown)} />
      {!done && <span className="bg-foreground/60 ml-0.5 inline-block h-4 w-1.5 animate-pulse align-middle" aria-hidden="true" />}
    </div>
  );
}
