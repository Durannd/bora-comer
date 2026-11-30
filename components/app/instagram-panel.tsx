"use client";

import { useAction, useQuery } from "convex/react";
import { Camera, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatDateTime } from "@/lib/agents";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Indicator } from "./indicator";
import { useCan } from "@/hooks/use-business";

const FORMAT_LABEL = { reel: "Reels", carrossel: "Carrosséis", foto: "Fotos" } as const;
const n = (x: number) => x.toLocaleString("pt-BR", { maximumFractionDigits: 1 });

function Sparkline({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const w = 96;
  const h = 28;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(max - min, 1);
  const d = points
    .map(
      (p, i) => `${i === 0 ? "M" : "L"}${((i / (points.length - 1)) * w).toFixed(1)},${(h - ((p - min) / span) * (h - 4) - 2).toFixed(1)}`,
    )
    .join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Evolução de seguidores" className="text-ember">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Tile({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  return (
    <div className="bg-muted/60 rounded-xl p-3">
      <p className="text-muted-foreground text-xs">{label}</p>
      <p className="font-display mt-0.5 text-2xl tabular-nums">{value}</p>
      {children}
    </div>
  );
}

/** Analytics REAL do Instagram (Graph API). Sem conta conectada não mostra número nenhum. */
export function InstagramPanel({ businessId }: { businessId: Id<"businesses"> }) {
  const data = useQuery(api.instagram.latest, { businessId });
  const syncNow = useAction(api.instagram.syncNow);
  // M7: sincronizar exige coleta_rodar no servidor.
  const canSync = useCan("coleta_rodar");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setBusy(true);
    try {
      await syncNow({ businessId });
      toast.success("Lendo o Instagram. Os números chegam em instantes");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const action = data?.connected && canSync ? (
    <Button size="sm" variant="outline" onClick={refresh} disabled={busy}>
      {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} Atualizar
    </Button>
  ) : undefined;

  if (data === undefined) {
    return (
      <Section title="Instagram">
        <Skeleton className="h-24 w-full" />
      </Section>
    );
  }

  const s = data.latest;
  if (!s) {
    // Sem números ainda: uma linha só, para não ocupar o Painel com um cartão vazio.
    return (
      <section
        aria-label="Instagram"
        className="bg-card flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-dashed px-4 py-3 text-sm"
      >
        <Camera className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
        <p className="min-w-[min(100%,14rem)] flex-1">
          {data.connected ? (
            <>
              <span className="font-medium">Instagram conectado.</span> Atualize para puxar os primeiros números.
            </>
          ) : (
            <>
              <span className="font-medium">Instagram não conectado:</span> conecte para ver seguidores, alcance e melhores horários.
            </>
          )}
        </p>
        {action ?? (
          <Button asChild variant="outline" size="sm" className="min-h-11 sm:min-h-8">
            <Link href="/configuracoes">Conectar</Link>
          </Button>
        )}
      </section>
    );
  }

  const followers = data.history.map((h) => h.followers);
  const delta = followers.length > 1 ? followers[followers.length - 1] - followers[0] : 0;
  const formats = (["reel", "carrossel", "foto"] as const).filter((f) => s.byFormat[f].count > 0);
  const maxInter = Math.max(1, ...formats.map((f) => s.byFormat[f].avgInteractions));
  const hours = [...s.byHour]
    .filter((h) => h.count >= 2)
    .sort((a, b) => b.avgInteractions - a.avgInteractions)
    .slice(0, 3);

  return (
    <Section
      title={`Instagram${s.username ? ` · @${s.username}` : ""}`}
      hint={`Dados reais do Instagram · atualizado ${formatDateTime(s.at)} · ${s.mediaAnalyzed} posts analisados`}
      action={action}
    >
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Tile label="Seguidores" value={n(s.followers)}>
          <div className="mt-1 flex items-center gap-2">
            <Sparkline points={followers} />
            {followers.length > 1 && (
              <span className={delta >= 0 ? "text-basil text-xs" : "text-destructive text-xs"}>
                {delta >= 0 ? "+" : ""}
                {n(delta)}
              </span>
            )}
          </div>
        </Tile>
        <Tile label="Alcance (28 dias)" value={s.accountInsightsOk ? n(s.reach) : "—"} />
        <Tile label="Pessoas que curtiram ou comentaram (28 dias)" value={s.accountInsightsOk ? n(s.engaged) : "—"} />
        <Tile label="Interações (28 dias)" value={s.accountInsightsOk ? n(s.interactions) : "—"} />
        <Tile label="Visualizações (28 dias)" value={s.accountInsightsOk && s.views !== undefined ? n(s.views) : "—"} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <div>
          <h3 className="mb-2 text-sm font-medium">Curtidas e comentários por tipo de post</h3>
          {formats.length === 0 ? (
            <p className="text-muted-foreground text-xs">Sem posts recentes.</p>
          ) : (
            <ul className="space-y-2">
              {formats.map((f) => (
                <li key={f} className="text-xs">
                  <div className="flex justify-between">
                    <span>
                      {FORMAT_LABEL[f]} <span className="text-muted-foreground">({s.byFormat[f].count})</span>
                    </span>
                    <span className="tabular-nums">
                      {n(s.byFormat[f].avgInteractions)} interações
                      {/* Sem insights o alcance é desconhecido (não zero). */}
                      {s.accountInsightsOk ? ` · ${n(s.byFormat[f].avgReach)} alcance` : ""}
                    </span>
                  </div>
                  <span className="bg-muted mt-1 block h-1.5 overflow-hidden rounded-full">
                    <span
                      className="bg-ember block h-full rounded-full"
                      style={{ width: `${Math.round((s.byFormat[f].avgInteractions / maxInter) * 100)}%` }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-muted-foreground mt-2 text-[11px]">Média por post.</p>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-medium">Melhores horários</h3>
          {hours.length === 0 ? (
            <p className="text-muted-foreground text-xs">Precisa de pelo menos 2 posts no mesmo horário para comparar.</p>
          ) : (
            <ol className="space-y-1.5 text-xs">
              {hours.map((h) => (
                <li key={h.hour} className="flex justify-between">
                  <span className="font-medium">{h.hour}h</span>
                  <span className="text-muted-foreground tabular-nums">
                    {n(h.avgInteractions)} interações · {h.count} posts
                  </span>
                </li>
              ))}
            </ol>
          )}
          <p className="text-muted-foreground mt-2 text-[11px]">
            Horário de Brasília. Com 3+ posts no horário, o agendamento passa a priorizá-lo.
          </p>
        </div>
        <div>
          <h3 className="mb-2 text-sm font-medium">Top posts</h3>
          <ul className="space-y-2">
            {s.topMedia.slice(0, 4).map((m) => (
              <li key={m.id} className="text-xs">
                {m.permalink ? (
                  <a
                    href={m.permalink}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:text-ember line-clamp-2 underline-offset-2 hover:underline"
                  >
                    {m.caption || "(sem legenda)"} <ExternalLink className="inline size-3" aria-hidden="true" />
                  </a>
                ) : (
                  <p className="line-clamp-2">{m.caption || "(sem legenda)"}</p>
                )}
                <p className="text-muted-foreground tabular-nums">
                  {FORMAT_LABEL[m.format]} · {n(m.interactions)} interações{m.reach ? ` · ${n(m.reach)} alcance` : ""}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </div>
      {s.warnings?.length ? (
        <ul className="text-muted-foreground mt-4 space-y-0.5 text-[11px]">
          {s.warnings.map((w) => (
            <li key={w}>Aviso: {w}</li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}

/**
 * Indicador do Painel: seguidores (e a variação) com o detalhe completo a um toque, num diálogo.
 * Só entra com o Instagram conectado: sem conexão o Painel mostra outro indicador no lugar.
 */
export function InstagramIndicator({ businessId }: { businessId: Id<"businesses"> }) {
  const data = useQuery(api.instagram.latest, { businessId });
  const s = data?.latest;
  const followers = data?.history.map((h) => h.followers) ?? [];
  const delta = followers.length > 1 ? followers[followers.length - 1] - followers[0] : 0;
  return (
    <Indicator
      label={s?.username ? `Seguidores · @${s.username}` : "Seguidores no Instagram"}
      icon={<Camera className="size-3.5 shrink-0" aria-hidden="true" />}
      loading={data === undefined}
      value={s ? n(s.followers) : "—"}
      hint={
        s ? (
          <>
            {followers.length > 1 && (
              <span className={cn("font-medium", delta >= 0 ? "text-basil" : "text-destructive")}>
                {delta >= 0 ? "+" : ""}
                {n(delta)} no período ·{" "}
              </span>
            )}
            {s.accountInsightsOk ? `alcance de ${n(s.reach)} em 28 dias` : `atualizado ${formatDateTime(s.at)}`}
          </>
        ) : (
          "Conectado: os números chegam na próxima leitura"
        )
      }
      extra={
        <div className="space-y-2">
          <Sparkline points={followers} />
          <Dialog>
            <DialogTrigger asChild>
              <button className="text-ember focus-visible:ring-ember/50 -mx-1 flex min-h-11 text-left items-center gap-1 rounded-md px-1 text-xs font-medium outline-none focus-visible:ring-2 md:min-h-7">
                Ver detalhes do Instagram
              </button>
            </DialogTrigger>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
              <DialogTitle className="sr-only">Instagram</DialogTitle>
              <DialogDescription className="sr-only">Seguidores, alcance, formatos, melhores horários e top posts</DialogDescription>
              <InstagramPanel businessId={businessId} />
            </DialogContent>
          </Dialog>
        </div>
      }
    />
  );
}
