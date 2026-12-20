"use client";

import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, CircleDashed, Loader2, MessageCircleHeart, Save } from "lucide-react";
import Link from "next/link";
import { use, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Campo } from "@/components/app/campo";
import { AppShell } from "@/components/app/app-shell";
import { IntegrationsConnect } from "@/components/app/integrations-connect";
import { AlertSettings } from "@/components/app/alert-settings";
import { AutonomySettings } from "@/components/app/autonomy-settings";
import { StorySetting } from "@/components/app/story-setting";
import { ChannelSettings } from "@/components/app/channel-settings";
import { KnowledgeSection } from "@/components/app/knowledge-section";
import { OperationsSection } from "@/components/app/operations-section";
import { PlanoSection } from "@/components/app/planos";
import { ProfileTalkSettings } from "@/components/app/profile-talk-settings";
import { RoleNote } from "@/components/app/role-note";
import { SimpleSettings } from "@/components/app/simple-settings";
import { useCan, useFeature } from "@/hooks/use-business";
import { useRaviVoice } from "@/hooks/use-ravi-voice";
import { AgentesPage } from "@/components/sections/agentes";
import { EquipePage } from "@/components/sections/equipe";
import { Section } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/convex/_generated/api";
import { isFoodNiche } from "@/convex/lib/niche";
import type { Doc } from "@/convex/_generated/dataModel";
import { mascaraTelefone, mostrarTelefone, problemaEmail, problemaTelefone, telefoneParaGuardar } from "@/lib/campos";

/** Ajustes = Negócio + as abas Equipe e Agentes (`?aba=`). */
export default function ConfigPage({ searchParams }: { searchParams: Promise<{ aba?: string | string[] }> }) {
  const { aba } = use(searchParams);
  const advanced = useFeature("ajustes_avancados");
  if (aba === "equipe") return <EquipePage />;
  if (aba === "agentes") return <AgentesPage />;
  if (aba === "perfil") {
    return (
      <AppShell title="Atualizar o perfil conversando" subtitle="Conte o que mudou do seu jeito. A gente atualiza o cartão do negócio e você confere antes de salvar.">
        {(business) => <ProfileTalkSettings business={business} />}
      </AppShell>
    );
  }
  if (!advanced) {
    return (
      <AppShell title="Ajustes" subtitle="Instagram, Telegram, dados do negócio e avisos.">
        {(business) => <SimpleSettings key={business._id} business={business} profile={<ProfileForm business={business} />} />}
      </AppShell>
    );
  }
  return (
    <AppShell title="Meu negócio" subtitle="Informações do negócio, contas conectadas, ações automáticas e avisos.">
      {(business) => <Config business={business} />}
    </AppShell>
  );
}

/** Conectores em linguagem de dono: o que cada um faz pelo negócio. */
const CONNECTOR_COPY: Record<string, { label: string; what: string }> = {
  gemini: { label: "Gemini", what: "o cérebro dos agentes: lê avaliações, escreve respostas e assiste seus vídeos" },
  firecrawl: { label: "Pesquisa na web", what: "descobre concorrentes novos e lê páginas públicas inteiras (Firecrawl). Sem ele, a busca do Google cobre eventos e novidades" },
  google_search: { label: "Busca do Google", what: "procura o que saiu nos últimos 30 dias sobre o seu ramo, a sua cidade e os concorrentes, sempre com o link da fonte" },
  resend: { label: "Resend", what: "manda o resumo da semana para o seu e-mail" },
  trends: { label: "Google Trends", what: "mostra o que o Brasil está buscando agora" },
  meteo: { label: "Open-Meteo", what: "previsão do tempo da sua cidade (chuva e frio mudam o movimento)" },
  youtube: { label: "YouTube", what: "vídeos em alta para inspirar seus posts" },
  shotstack: { label: "Shotstack", what: "transforma o roteiro da Nina num vídeo pronto (MP4)" },
  instagram: { label: "Instagram", what: "publica seus posts direto no perfil da casa" },
  google_places: { label: "Google (Perfil da Empresa)", what: "traz avaliações públicas do Google e o checklist de SEO local. A resposta fica pronta para você copiar e colar lá" },
  ifood: { label: "iFood", what: "traz as avaliações da sua loja no iFood. A resposta fica pronta para você copiar e colar lá" },
};

/** Blocos da página, na ordem: o índice (no topo no celular, à esquerda no computador) leva a cada um. */
const BLOCKS = [
  { id: "perfil", label: "Perfil" },
  { id: "conhecimento", label: "O que os agentes sabem" },
  { id: "integracoes", label: "Integrações" },
  { id: "publicacao", label: "Publicação" },
  { id: "alertas", label: "Alertas" },
] as const;

function Config({ business }: { business: Doc<"businesses"> }) {
  const integrations = useQuery(api.integrations.status, { businessId: business._id });
  // Comércio que não é de comida não vê iFood, a menos que já tenha cadastrado a loja.
  const food = isFoodNiche(business.niche);
  const showIfood = food || Boolean(business.ctas.ifood);

  return (
    // grid-cols-1 = minmax(0, 1fr): sem ele a coluna implícita crescia com o conteúdo e cortava a tela no celular.
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[190px_1fr]">
      {/* Âncoras, não abas: o formulário do perfil guarda edições não salvas e não pode desmontar. */}
      <nav
        aria-label="Partes desta página"
        className="bg-background sticky top-0 z-10 -mx-4 px-4 py-2 sm:-mx-6 sm:px-6 lg:top-6 lg:mx-0 lg:self-start lg:px-0 lg:py-0"
      >
        <ul className="max-sm:scrollbar-none scrollbar-thin flex gap-1.5 overflow-x-auto lg:flex-col lg:gap-0.5">
          {BLOCKS.map((b) => (
            <li key={b.id} className="shrink-0">
              <a
                href={`#${b.id}`}
                className="hover:bg-muted focus-visible:ring-ring/50 flex min-h-11 items-center rounded-full border px-3 text-sm whitespace-nowrap focus-visible:ring-3 focus-visible:outline-none lg:min-h-9 lg:rounded-lg lg:border-0"
              >
                {b.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0 space-y-10">
        <Block id="perfil" title="Perfil" hint="Nome, nicho, público e tom: o contexto que todos os agentes usam.">
          <ProfileForm business={business} />
        </Block>

        <Block id="conhecimento" title="O que os agentes sabem" hint="Fatos, ofertas e limites que a Lia, a Nina e a Maya respeitam.">
          <OperationsSection businessId={business._id} />
          <KnowledgeSection businessId={business._id} />
        </Block>

        <Block id="integracoes" title="Integrações" hint="De onde chegam as avaliações e o que já está ligado.">
          <Section
            title="O que já está ligado"
            hint="Serviços que alimentam avaliações, posts e avisos. Nada é conectado sem autorização."
          >
            {integrations === undefined && (
              <div className="space-y-3" aria-busy="true">
                {Array.from({ length: 6 }, (_, i) => (
                  <Skeleton key={i} className="h-9 w-full" />
                ))}
              </div>
            )}
            <ul className="space-y-3">
              {integrations
                ?.filter((i) => i.key !== "ifood" || showIfood || i.connected)
                .map((i) => {
                  const copy = CONNECTOR_COPY[i.key];
                  return (
                    <li key={i.key} className="flex gap-2.5 text-sm">
                      {i.connected ? (
                        <CheckCircle2 className="text-basil mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      ) : (
                        <CircleDashed className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-medium">{copy?.label ?? i.label}</span>
                          {i.connected ? (
                            <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-800">Conectado</span>
                          ) : (
                            <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] text-stone-700">Não conectado</span>
                          )}
                        </p>
                        <p className="text-muted-foreground text-xs">{copy ? copy.what : i.note}</p>
                      </div>
                    </li>
                  );
                })}
            </ul>
          </Section>

          <IntegrationsConnect businessId={business._id} showIfood={showIfood} />
        </Block>

        <Block
          id="publicacao"
          title="Autonomia e avisos"
          hint="O que o Ravi faz sozinho (posts e respostas) e como ele te avisa no WhatsApp ou no Telegram."
        >
          <AutonomySettings businessId={business._id} />
          {!business.isDemo && (
            <Section title="Stories">
              <StorySetting business={business} />
            </Section>
          )}
          <ChannelSettings businessId={business._id} />
        </Block>

        <Block id="alertas" title="Alertas e notificações" hint="Quando avisar você e de quanto em quanto tempo buscar avaliações novas.">
          <AlertSettings business={business} />
        </Block>

        <PlanoSection />
      </div>
    </div>
  );
}

/** Dados do negócio: o mesmo formulário na tela completa e na simples. */
function ProfileForm({ business }: { business: Doc<"businesses"> }) {
  const say = useRaviVoice();
  const food = isFoodNiche(business.niche);
  const update = useMutation(api.businesses.update);
  const canEdit = useCan("negocio_editar");
  const { falha, falhou, limpar, deuCerto } = useFalha();
  /** Como o número guardado aparece: sem mexer nele, vai de volta igual (a conferência de promessas usa o texto exato). */
  const guardado = business.ctas.whatsapp ?? "";
  const [form, setForm] = useState({
    name: business.name,
    niche: business.niche,
    neighborhood: business.neighborhood,
    audience: business.audience,
    tone: business.tone,
    goal: business.goal,
    reportEmail: business.reportEmail ?? "",
    menu: business.menuHighlights.join(", "),
    whatsapp: mostrarTelefone(guardado),
  });
  const [saving, setSaving] = useState(false);
  const muda = (k: keyof typeof form) => (valor: string) => setForm((f) => ({ ...f, [k]: valor }));
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => muda(k)(e.target.value);
  const mesmoNumero = form.whatsapp === mostrarTelefone(guardado);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    limpar();
    try {
      await update({
        businessId: business._id,
        patch: {
          name: form.name,
          niche: form.niche,
          neighborhood: form.neighborhood,
          audience: form.audience,
          tone: form.tone,
          goal: form.goal,
          reportEmail: form.reportEmail.trim() || undefined,
          menuHighlights: form.menu
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          ctas: { ...business.ctas, whatsapp: (mesmoNumero ? guardado : telefoneParaGuardar(form.whatsapp)) || undefined },
        },
      });
      deuCerto();
      toast.success(say("Dados salvos. Os agentes usam na próxima atualização", "Dados salvos."));
    } catch (error) {
      falhou(error, "Não consegui salvar agora. Tente de novo.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Section title="Perfil do negócio">
      {canEdit && (
        <Link
          href="/configuracoes?aba=perfil"
          className="hover:border-ember/50 bg-ember-soft/40 mb-5 flex items-center gap-3 rounded-2xl border p-4 text-sm transition-colors"
        >
          <MessageCircleHeart className="text-ember size-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <b className="block">Atualizar o perfil conversando</b>
            <span className="text-muted-foreground">Fale ou escreva do seu jeito e cole links. A gente preenche e você só confere.</span>
          </span>
        </Link>
      )}
      <form onSubmit={(e) => void salvar(e)}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Nome" autoComplete="organization" valor={form.name} onValor={muda("name")} />
          <Campo rotulo={say("Nicho (tipo de comércio)", "Tipo de negócio")} valor={form.niche} onValor={muda("niche")} placeholder="Ex.: padaria, pet shop, salão de beleza" />
          <Campo rotulo="Bairro" valor={form.neighborhood} onValor={muda("neighborhood")} />
          <Campo
            rotulo="WhatsApp de atendimento"
            type="tel"
            autoComplete="tel"
            placeholder="(11) 95271-9041"
            mascara={mascaraTelefone}
            problema={mesmoNumero ? undefined : problemaTelefone}
            valor={form.whatsapp}
            onValor={muda("whatsapp")}
          />
          <Field label={say("Público", "Quem compra de você")}>
            <Textarea value={form.audience} onChange={set("audience")} rows={2} />
          </Field>
          <Field label={say("Tom de voz", "Jeito de falar com os clientes")}>
            <Textarea value={form.tone} onChange={set("tone")} rows={2} />
          </Field>
          <Campo
            rotulo={food ? "Destaques do cardápio (separados por vírgula)" : "Produtos ou serviços em destaque (separados por vírgula)"}
            bloco="sm:col-span-2"
            valor={form.menu}
            onValor={muda("menu")}
          />
          <Campo rotulo={say("Objetivo principal", "O que você mais quer agora")} bloco="sm:col-span-2" valor={form.goal} onValor={muda("goal")} />
          <Campo
            rotulo={say("E-mail do relatório semanal", "E-mail para o resumo da semana")}
            bloco="sm:col-span-2"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="ana@exemplo.com"
            problema={problemaEmail}
            valor={form.reportEmail}
            onValor={muda("reportEmail")}
          />
        </div>
        <AvisoDeErro falha={falha} assunto="salvar os dados do negócio" guardado="O que você escreveu continua aqui." className="mt-5" />
        <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button type="submit" className="min-h-11" disabled={saving || !canEdit}>
            {saving ? <Loader2 className="animate-spin" /> : <Save />} Salvar
          </Button>
          {!canEdit && <RoleNote cap="negocio_editar" />}
        </div>
      </form>
    </Section>
  );
}

function Block({ id, title, hint, children }: { id: string; title: string; hint: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className="scroll-mt-20 space-y-4 lg:scroll-mt-6">
      <div>
        <h2 id={`${id}-titulo`} className="font-display text-2xl tracking-tight">
          {title}
        </h2>
        <p className="text-muted-foreground text-sm">{hint}</p>
      </div>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="sm:col-span-2">
      <span className="mb-1 block text-sm">{label}</span>
      {children}
    </label>
  );
}
