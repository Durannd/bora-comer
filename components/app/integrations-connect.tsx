"use client";

// "Conectar fontes": OAuth quando disponível (Instagram) ou chaves coladas pelo dono, sempre cifradas no servidor.
import { useAction, useMutation, useQuery } from "convex/react";
import { CheckCircle2, CircleDashed, KeyRound, Loader2, RefreshCw, Save, TriangleAlert, Unplug } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { RoleNote } from "@/components/app/role-note";
import { Section } from "@/components/app/ui-bits";
import { InstagramConnect } from "@/components/first-post/instagram-connect";
import { hasFeature } from "@/convex/lib/features";
import { useBusiness, useCan } from "@/hooks/use-business";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { relativeTime } from "@/lib/agents";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/lib/errors";

type Provider = "google_places" | "apify" | "instagram" | "instagram_fb";
type IngestProvider = "google_places" | "apify_google_maps" | "apify_reclameaqui" | "apify_ifood" | "instagram";
type ConfigKey = "placeId" | "igUserId" | "igUsername" | "reclameAquiSlug" | "ifoodUrl";

const CARDS: Array<{
  provider: Provider;
  title: string;
  method: string;
  what: string;
  secretLabel: string;
  help: string;
  /** Detalhe técnico para quem configura (fica recolhido em "Detalhes técnicos"). */
  tech?: string;
  fields: Array<{ key: ConfigKey; label: string; placeholder: string }>;
  syncs: Array<{ provider: IngestProvider; label: string }>;
}> = [
  {
    provider: "google_places",
    title: "Google (Perfil da Empresa)",
    method: "API oficial",
    what: "Nota, total de avaliações, as 5 avaliações mais relevantes e o checklist de SEO local.",
    secretLabel: "Chave de acesso do Google",
    help: "Uma chave gratuita do Google Cloud. 1.000 consultas grátis por mês; depois ~US$ 25 a cada 1.000.",
    tech: "No Google Cloud: ative “Places API (New)” e “PageSpeed Insights API”; crie uma chave de API restrita a essas duas.",
    fields: [{ key: "placeId", label: "Place ID (opcional, achamos pelo nome)", placeholder: "ChIJ..." }],
    syncs: [{ provider: "google_places", label: "Google + SEO" }],
  },
  {
    provider: "apify",
    title: "Apify (coleta automática)",
    method: "coleta automática",
    what: "Mais avaliações do Google Maps, reclamações do Reclame Aqui e avaliações do iFood.",
    secretLabel: "Token da API da Apify",
    help: "Crie uma conta na Apify e cole o token. O plano grátis costuma bastar para começar.",
    tech: "apify.com → Settings → API & Integrations. O plano grátis dá US$ 5/mês. Preço aprox.: Maps US$ 0,30 por 1.000 reviews; Reclame Aqui US$ 10 por 1.000 reclamações; iFood ~US$ 0,02 por loja.",
    fields: [
      { key: "reclameAquiSlug", label: "Nome ou link da empresa no Reclame Aqui", placeholder: "bora-comer" },
      { key: "ifoodUrl", label: "Link da loja no iFood", placeholder: "https://www.ifood.com.br/delivery/..." },
    ],
    syncs: [
      { provider: "apify_google_maps", label: "Google Maps" },
      { provider: "apify_reclameaqui", label: "Reclame Aqui" },
      { provider: "apify_ifood", label: "iFood" },
    ],
  },
  {
    provider: "instagram",
    title: "Instagram",
    method: "API oficial",
    what: "Comentários dos clientes e publicação real, dentro das permissões que a Meta conceder.",
    secretLabel: "Token de acesso do Instagram (Meta Business)",
    help: "Use “Conectar com Instagram” quando ele aparecer. Se não aparecer, a equipe ainda não configurou o app da Meta; o token manual continua disponível.",
    tech: "Unified Login é o fluxo atual para apps Meta novos: as permissões ficam na configuração (config_id) e o token é de sistema do portfólio do cliente. A Meta sempre inclui instagram_basic e instagram_manage_messages nessa configuração; o Ravi não usa mensagens diretas. Remova permissões de anúncios e só adicione insights se precisar. Apps antigos podem usar Instagram Login com escopos instagram_business_*; os dois tokens ficam cifrados no servidor. Para clientes fora do app, a Meta pode exigir acesso avançado/App Review. Também aceita token manual (IGAA… ou token da Graph API).",
    fields: [{ key: "igUserId", label: "ID da conta do Instagram", placeholder: "17841400000000000" }],
    syncs: [{ provider: "instagram", label: "Comentários" }],
  },
  {
    provider: "instagram_fb",
    title: "Músicas do Instagram",
    method: "API oficial",
    what: "Música em alta nos Reels: a Nina sugere 3 e você escolhe na prévia. Sem esta conexão, o Reel sai com o som original.",
    secretLabel: "Token da Página do Facebook (longa duração)",
    help: "Precisa de uma Página do Facebook ligada ao seu @. O passo a passo está no guia de músicas do Instagram.",
    tech: "Instagram API com Login do Facebook (graph.facebook.com, token EAA…). Permissões: instagram_basic e instagram_content_publish (e pages_show_list para achar o ID). O ID aqui é o da conta Instagram ligada à Página.",
    fields: [{ key: "igUserId", label: "ID da conta do Instagram ligada à Página", placeholder: "17841400000000000" }],
    syncs: [],
  },
];

const PROVIDER_LABEL: Record<string, string> = {
  google_places: "Google · API oficial",
  apify_google_maps: "Google Maps · coleta automática",
  apify_reclameaqui: "Reclame Aqui · coleta automática",
  apify_ifood: "iFood · coleta automática",
  instagram: "Instagram · API oficial",
  instagram_analytics: "Instagram · métricas da conta",
};

// Códigos curtos e fixos emitidos pelo callback OAuth (nunca refletimos texto do provedor na tela).
const OAUTH_ERROR_TEXT: Record<string, string> = {
  ig_state: "A conexão com o Instagram não foi reconhecida. Comece de novo pelo botão Conectar.",
  ig_expired: "A autorização do Instagram expirou. Comece de novo: ela vale poucos minutos.",
  ig_denied: "O Instagram não autorizou a conexão. Nada foi salvo.",
  ig_code: "O Instagram voltou sem o código de autorização. Tente conectar de novo.",
  ig_exchange: "Não deu para concluir a conexão com a Meta agora. Nada foi salvo.",
  ig_sem_conta: "Nenhuma conta profissional do Instagram foi escolhida na autorização. Refaça a conexão e selecione seu @.",
  ig_varias_contas: "Você autorizou mais de uma conta do Instagram. Refaça a conexão e, na tela da Meta, escolha só o @ deste negócio.",
  ig_config: "A conexão em um clique ainda não está configurada no servidor. Use o token manual ou avise a equipe.",
};

/** Sem iFood (nicho que não vende por app de delivery): tira o link da loja e o botão de sincronizar do iFood. */
function withoutIfood(card: (typeof CARDS)[number]): (typeof CARDS)[number] {
  if (card.provider !== "apify") return card;
  return {
    ...card,
    what: "Mais avaliações do Google Maps e reclamações do Reclame Aqui.",
    help: "Crie uma conta na Apify e cole o token. O plano grátis costuma bastar para começar.",
    tech: "apify.com → Settings → API & Integrations. O plano grátis dá US$ 5/mês. Preço aprox.: Maps US$ 0,30 por 1.000 reviews; Reclame Aqui US$ 10 por 1.000 reclamações.",
    fields: card.fields.filter((f) => f.key !== "ifoodUrl"),
    syncs: card.syncs.filter((s) => s.provider !== "apify_ifood"),
  };
}

type ConnectProps = {
  businessId: Id<"businesses">;
  className?: string;
  /** iFood só aparece para nicho de comida, ou quando o negócio já tem link/conexão do iFood. */
  showIfood?: boolean;
};

export function IntegrationsConnect(props: ConnectProps) {
  const business = useBusiness();
  if (!business) return <Skeleton className="h-40 w-full rounded-xl" />;
  return hasFeature(business, "ajustes_avancados") ? <AllConnections {...props} /> : <SimpleInstagram {...props} />;
}

/** Só o Instagram, com um botão. As outras fontes seguem trabalhando por trás. */
function SimpleInstagram({ businessId, className }: ConnectProps) {
  const connections = useQuery(api.integrations.connections, { businessId });
  const disconnect = useMutation(api.integrations.disconnect);
  const canManage = useCan("integracoes_gerir");
  const [busy, setBusy] = useState(false);
  const [help] = useState(() => new URLSearchParams(window.location.search).get("erro"));
  const connected = connections?.find((c) => c.provider === "instagram")?.connected;

  // A volta da autorização é lida uma vez só; a URL limpa não repete o aviso ao recarregar.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("conectado") && !params.has("erro")) return;
    params.delete("conectado");
    params.delete("erro");
    const query = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, []);

  return (
    <Section title="Instagram" className={className}>
      <div className="max-w-md space-y-4 text-base">
        {!connected && <p>Conecte para o Ravi postar por você, sempre depois do seu ok.</p>}
        {connected || canManage ? <InstagramConnect businessId={businessId} help={help} /> : <RoleNote cap="integracoes_gerir" />}
        {connected && canManage && (
          <Button
            variant="ghost"
            className="min-h-12 w-full text-base"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await disconnect({ businessId, provider: "instagram" });
                toast.success("Instagram desconectado.");
              } catch (error) {
                toast.error(errorText(error));
              } finally {
                setBusy(false);
              }
            }}
          >
            Desconectar
          </Button>
        )}
      </div>
    </Section>
  );
}

function AllConnections({ businessId, className, showIfood = true }: ConnectProps) {
  const connections = useQuery(api.integrations.connections, { businessId });
  const ifood = showIfood || Boolean(connections?.some((c) => c.config.ifoodUrl || (c.provider === "ifood" && c.connected)));
  const cards = ifood ? CARDS : CARDS.map(withoutIfood);
  const runs = useQuery(api.ingest.store.recentRuns, { businessId });
  const runAll = useAction(api.ingest.sync.runAll);
  const canSync = useCan("coleta_rodar");
  const [syncingAll, setSyncingAll] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const connected = params.get("conectado");
    const oauthError = params.get("erro");
    if (connected !== "instagram" && !oauthError) return;

    if (connected === "instagram") {
      toast.success("Instagram conectado", {
        description: "A conta foi autorizada e o token ficou cifrado no cofre do negócio. Já começamos a ler comentários e os números públicos da conta.",
      });
    } else if (oauthError) {
      toast.error(OAUTH_ERROR_TEXT[oauthError] ?? "Não deu para conectar o Instagram. Nada foi salvo.");
    }

    // O retorno vira feedback uma vez só; a URL limpa evita toast repetido em refresh/compartilhamento.
    params.delete("conectado");
    params.delete("erro");
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, []);

  return (
    <Section
      title="Conectar fontes"
      hint="Use a autorização oficial quando existir. Se a conexão da equipe estiver ativa, é só sincronizar. Chaves ficam cifradas no servidor."
      className={className}
      action={
        canSync ? (
        <Button
          size="sm"
          variant="outline"
          disabled={syncingAll}
          onClick={async () => {
            setSyncingAll(true);
            try {
              const out = await runAll({ businessId });
              toast.success(`Sincronizando: ${out.scheduled.map((provider) => PROVIDER_LABEL[provider] ?? provider).join(", ")}`, {
                description: out.skipped.length
                  ? `Não sincronizadas: ${out.skipped.map((s) => `${s.label} (${s.reason})`).join("; ")}`
                  : undefined,
              });
            } catch (error) {
              toast.error(errorText(error));
            } finally {
              setSyncingAll(false);
            }
          }}
        >
          {syncingAll ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sincronizar tudo
        </Button>
        ) : undefined
      }
    >
      {connections === undefined ? (
        <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3" aria-busy="true">
          {CARDS.map((c) => (
            <Skeleton key={c.provider} className="h-64 w-full rounded-xl" />
          ))}
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3">
          {cards.map((card) => (
            <ProviderCard
              key={card.provider}
              businessId={businessId}
              card={card}
              conn={connections.find((c) => c.provider === card.provider)}
            />
          ))}
        </div>
      )}

      {runs && runs.length > 0 && (
        <div className="mt-4">
          <p className="text-muted-foreground mb-1.5 text-xs font-medium">Últimas coletas</p>
          <ul className="space-y-1 text-xs">
            {runs.slice(0, 5).map((r) => (
              <li key={r._id} className="flex flex-wrap items-center gap-x-2">
                {r.status === "rodando" ? (
                  <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                ) : r.status === "ok" ? (
                  <CheckCircle2 className="text-basil size-3" aria-hidden="true" />
                ) : (
                  <TriangleAlert className="text-destructive size-3" aria-hidden="true" />
                )}
                <span className="font-medium">{PROVIDER_LABEL[r.provider] ?? r.provider}</span>
                <span className="text-muted-foreground">
                  {r.status === "rodando"
                    ? "coletando…"
                    : r.status === "ok"
                      ? `${r.fetched} lidos · ${r.inserted} novos`
                      : "não conseguiu concluir; tente sincronizar de novo"}{" "}
                  · {relativeTime(r.startedAt)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}

type Conn = {
  provider: string;
  connected: boolean;
  serverKey: boolean;
  oauthConfigured: boolean;
  last4: string | null;
  status: string | null;
  lastSyncAt: number | null;
  lastError: string | null;
  config: Record<ConfigKey, string | null>;
};

function ProviderCard({ businessId, card, conn }: { businessId: Id<"businesses">; card: (typeof CARDS)[number]; conn?: Conn }) {
  const save = useAction(api.integrations.saveCredential);
  const disconnect = useMutation(api.integrations.disconnect);
  const runProvider = useAction(api.ingest.sync.runProvider);
  const startInstagramOAuth = useAction(api.oauth.startInstagramOAuth);
  const canManage = useCan("integracoes_gerir");
  const canSync = useCan("coleta_rodar");
  const [secret, setSecret] = useState("");
  const [config, setConfig] = useState<Partial<Record<ConfigKey, string>>>({});
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState<string | null>(null);
  const [startingOAuth, setStartingOAuth] = useState(false);
  const ready = Boolean(conn?.connected || conn?.serverKey);
  const dirty = secret.trim().length > 0 || Object.values(config).some((v) => v !== undefined);
  const oauthAvailable = card.provider === "instagram" && Boolean(conn?.oauthConfigured);

  const secretInput = (
    <label className="block">
      <span className="text-muted-foreground mb-1 block text-xs">{card.secretLabel}</span>
      <Input
        type="password"
        autoComplete="off"
        value={secret}
        onChange={(e) => setSecret(e.target.value)}
        placeholder={conn?.connected ? "Colar nova chave para trocar" : "Cole aqui"}
        disabled={!canManage}
      />
    </label>
  );
  const usesTeamConnection = Boolean(conn?.serverKey && !conn.connected);
  const configInputs = card.fields.map((f) => (
    <label key={f.key} className="block">
      <span className="text-muted-foreground mb-1 block text-xs">{f.label}</span>
      <Input
        value={config[f.key] ?? conn?.config[f.key] ?? ""}
        onChange={(e) => setConfig((c) => ({ ...c, [f.key]: e.target.value }))}
        placeholder={f.placeholder}
        disabled={!canManage}
      />
    </label>
  ));
  const manualForm = usesTeamConnection ? (
    <>
      <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3 text-xs leading-relaxed text-sky-950">
        <p className="font-medium">Pronto para usar.</p>
        <p className="mt-1">A conexão da equipe já está ativa; você não precisa criar conta nem colar chave.</p>
      </div>
      <details className="rounded-lg border border-dashed p-2">
        <summary className="text-foreground/80 flex min-h-11 cursor-pointer items-center text-xs font-medium sm:min-h-0">
          Avançado: ajustar dados ou usar minha própria chave
        </summary>
        <div className="mt-2 space-y-2.5">{secretInput}{configInputs}</div>
      </details>
    </>
  ) : (
    <>
      {!conn?.connected && (
        <p className="rounded-lg bg-stone-50 px-3 py-2 text-[11px] leading-relaxed text-stone-700">
          A conexão simples ainda não está configurada nesta instalação. Se você recebeu uma chave da equipe, abra o avançado.
        </p>
      )}
      <details className="rounded-lg border border-dashed p-3">
        <summary className="text-foreground/80 flex min-h-11 cursor-pointer items-center text-xs font-medium sm:min-h-0">
          {conn?.connected ? "Avançado: ajustar dados ou trocar chave" : "Avançado: colar chave manualmente"}
        </summary>
        <div className="mt-3 space-y-2.5">
          {secretInput}
          {configInputs}
          <p className="text-muted-foreground text-[11px] leading-relaxed">{card.help}</p>
          {card.tech && (
            <details className="text-muted-foreground text-[11px] leading-relaxed">
              <summary className="text-foreground/80 flex min-h-11 cursor-pointer items-center font-medium sm:min-h-0">
                Detalhes técnicos
              </summary>
              <p className="mt-1 break-words">{card.tech}</p>
            </details>
          )}
        </div>
      </details>
    </>
  );

  return (
    <div className="flex min-w-0 flex-col rounded-xl border p-4">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <KeyRound className="text-muted-foreground size-4" aria-hidden="true" />
        <h3 className="text-sm font-semibold">{card.title}</h3>
        <span className="text-muted-foreground rounded-full border px-2 py-0.5 text-[11px]">{card.method}</span>
      </div>
      <p className="text-muted-foreground mb-3 text-xs">{card.what}</p>

      <p className="mb-3 flex flex-wrap items-center gap-1.5 text-[11px]">
        {conn?.connected ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-800">
            <CheckCircle2 className="size-3" aria-hidden="true" /> Conectado · ••••{conn.last4}{conn.config.igUsername ? ` · @${conn.config.igUsername}` : ""}
          </span>
        ) : conn?.serverKey ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-sky-900">
            <CheckCircle2 className="size-3" aria-hidden="true" /> Conexão da equipe ativa
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 text-stone-700">
            <CircleDashed className="size-3" aria-hidden="true" /> Não conectado
          </span>
        )}
        {conn?.lastSyncAt && <span className="text-muted-foreground">sincronizado {relativeTime(conn.lastSyncAt)}</span>}
      </p>
      {conn?.status === "erro" && conn.lastError && (
        <p className="mb-3 rounded-lg bg-red-50 px-2 py-1.5 text-[11px] break-words text-red-800">{conn.lastError}</p>
      )}

      {oauthAvailable ? (
        <>
          <div className="bg-ember-soft/40 mb-3 rounded-xl border border-ember/20 p-3">
            <Button
              size="sm"
              className="h-auto min-h-9 w-full max-w-full max-md:min-h-11 px-3 py-2 whitespace-normal"
              disabled={startingOAuth || !canManage}
              onClick={async () => {
                setStartingOAuth(true);
                try {
                  const out = await startInstagramOAuth({ businessId });
                  window.location.assign(out.authorizationUrl);
                } catch (error) {
                  toast.error(errorText(error));
                  setStartingOAuth(false);
                }
              }}
            >
              {startingOAuth ? <Loader2 className="animate-spin" /> : <KeyRound />} Conectar com Instagram
            </Button>
            <p className="text-muted-foreground mt-2 text-xs">Abre a autorização oficial da Meta. Você entra com Instagram ou Facebook, escolhe a conta e volta para cá.</p>
            <p className="text-muted-foreground mt-1 text-xs">A Meta sempre mostra uma permissão chamada “mensagens diretas”. O Ravi não usa essas mensagens.</p>
          </div>
          <details className="rounded-lg border border-dashed p-3">
            <summary className="text-foreground/80 flex min-h-11 cursor-pointer items-center text-xs font-medium sm:min-h-0">
              Avançado: colar token manualmente
            </summary>
            <div className="mt-3 space-y-2.5">{manualForm}</div>
          </details>
        </>
      ) : (
        <div className="space-y-2.5">{manualForm}</div>
      )}

      <div className="mt-auto flex flex-wrap gap-2 pt-3">
        <Button
          size="sm"
          variant={oauthAvailable ? "outline" : "default"}
          disabled={saving || !dirty || !canManage}
          onClick={async () => {
            setSaving(true);
            try {
              await save({ businessId, provider: card.provider, secret: secret.trim() || undefined, config });
              setSecret("");
              setConfig({});
              toast.success(`${card.title}: salvo`);
            } catch (error) {
              toast.error(errorText(error));
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving ? <Loader2 className="animate-spin" /> : <Save />} Salvar
        </Button>
        {card.syncs.map((s) => (
          <Button
            key={s.provider}
            size="sm"
            variant={usesTeamConnection ? "default" : "outline"}
            disabled={!ready || syncing !== null || !canSync}
            title={!ready ? "Salve uma chave primeiro" : !canSync ? "Seu papel não pode sincronizar fontes" : undefined}
            onClick={async () => {
              setSyncing(s.provider);
              try {
                await runProvider({ businessId, provider: s.provider });
                toast.success(`Sincronizando ${s.label}. Avisamos quando os dados chegarem.`);
              } catch (error) {
                toast.error(errorText(error));
              } finally {
                setSyncing(null);
              }
            }}
          >
            {syncing === s.provider ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {card.syncs.length > 1 ? s.label : "Sincronizar agora"}
          </Button>
        ))}
        {conn?.connected && canManage && (
          <Button
            size="sm"
            variant="ghost"
            className={cn("text-muted-foreground touch-hit")}
            onClick={async () => {
              try {
                await disconnect({ businessId, provider: card.provider });
                toast.success(`${card.title}: chave removida`);
              } catch (error) {
                toast.error(errorText(error));
              }
            }}
          >
            <Unplug /> Remover
          </Button>
        )}
        {!canSync && <RoleNote cap="coleta_rodar" className="w-full" />}
        {!canManage && <RoleNote cap="integracoes_gerir" className="w-full" />}
      </div>
    </div>
  );
}

/** ConvexError traz a mensagem em `data`; erros comuns, em `message`. */
function errorText(error: unknown): string {
  return errorMessage(error);
}
