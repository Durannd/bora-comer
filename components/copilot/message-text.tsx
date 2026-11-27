"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";

/** Negrito com **texto**; o resto é texto puro (sem HTML vindo do modelo). */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((chunk, i) =>
    chunk.startsWith("**") && chunk.endsWith("**") && chunk.length > 4 ? (
      <strong key={i} className="font-semibold">
        {chunk.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={i}>{chunk.replace(/`([^`]+)`/g, "$1")}</Fragment>
    ),
  );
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

/**
 * Revela a resposta aos poucos quando ela chega durante a sessão (efeito de streaming).
 * Mensagens antigas aparecem inteiras.
 */
export function RevealText({ text, live }: { text: string; live: boolean }) {
  const [shown, setShown] = useState(live ? 0 : Number.POSITIVE_INFINITY);
  useEffect(() => {
    if (!live || shown >= text.length) return;
    const step = Math.max(3, Math.ceil(text.length / 90));
    const frame = requestAnimationFrame(() => setShown((s) => s + step));
    return () => cancelAnimationFrame(frame);
  }, [live, shown, text.length]);
  const done = shown >= text.length;
  return (
    <div aria-live="polite">
      <RichText text={done ? text : text.slice(0, shown)} />
      {!done && <span className="bg-foreground/60 ml-0.5 inline-block h-4 w-1.5 animate-pulse align-middle" aria-hidden="true" />}
    </div>
  );
}
