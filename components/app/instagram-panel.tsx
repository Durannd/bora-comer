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
import { getAdminToken } from "@/lib/admin-token";
import { formatDateTime } from "@/lib/agents";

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
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setBusy(true);
    try {
      await syncNow({ businessId, adminToken: getAdminToken() });
      toast.success("Lendo o Instagram — os números chegam em instantes");
    } catch (error) {
      toast.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const action = data?.connected ? (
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
    return (
      <Section title="Instagram" hint="Seguidores, alcance e o que mais engaja no seu perfil — direto do Instagram." action={action}>
        <div className="flex flex-col gap-3 rounded-xl border border-dashed p-4 text-sm sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            <Camera className="text-muted-foreground mt-0.5 size-5 shrink-0" aria-hidden="true" />
            {data.connected ? (
              <p className="min-w-0 flex-1">
                Instagram conectado. Clique em Atualizar para puxar os primeiros números (depois atualiza todo dia).
              </p>
            ) : (
              <p className="min-w-0 flex-1">
                <span className="font-medium">Conecte o Instagram</span> para ver seguidores, alcance e os melhores horários do seu perfil.
                Sem conexão não mostramos número nenhum aqui.
              </p>
            )}
          </div>
          {!data.connected && (
            <Button asChild variant="outline" className="min-h-11 self-start sm:self-center">
              <Link href="/configuracoes">Conectar agora</Link>
            </Button>
          )}
        </div>
      </Section>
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
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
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
        <Tile label="Contas engajadas (28 dias)" value={s.accountInsightsOk ? n(s.engaged) : "—"} />
        <Tile label="Interações (28 dias)" value={s.accountInsightsOk ? n(s.interactions) : "—"} />
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <div>
          <h3 className="mb-2 text-sm font-medium">Engajamento por formato</h3>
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
                      {n(s.byFormat[f].avgInteractions)} interações · {n(s.byFormat[f].avgReach)} alcance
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
