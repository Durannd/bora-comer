"use client";

// Plano do negócio na tela: o que aparece no lugar do app sem plano ativo, a seção de Ajustes e o aviso de prazo.
import { useAuthActions } from "@convex-dev/auth/react";
import { useMutation, useQuery } from "convex/react";
import { Check } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { Campo } from "@/components/app/campo";
import { Section } from "@/components/app/ui-bits";
import { BigButton, QuietButton, StepShell } from "@/components/first-post/shell";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { can } from "@/convex/lib/permissions";
import { itensDoPlano, NOS_DOIS_PLANOS, ORDEM_PLANOS, PLANOS } from "@/convex/lib/planos";
import { selectBusiness, useMembership, useMyBusinesses, type Membership } from "@/hooks/use-business";
import { codigoDeAcessoInteiro, mascaraCodigoDeAcesso, problemaCodigoDeAcesso } from "@/lib/campos";
import { UserError } from "@/lib/errors";
import { PLAN_CONTACT } from "@/lib/site";

const DIA = 86400000;
const dataBr = (ms: number) => new Date(ms).toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });

function Precos() {
  return (
    <div className="space-y-4 text-base">
      <ul className="grid gap-3 sm:grid-cols-2">
        {ORDEM_PLANOS.map((p) => (
          <li key={p} className="bg-card rounded-2xl border p-4">
            <p className="font-medium">{PLANOS[p].nome}</p>
            <p className="font-display mt-1 text-3xl tracking-tight">{`R$ ${PLANOS[p].precoMes}`}</p>
            <p className="text-muted-foreground text-sm">por mês</p>
            <ul className="mt-3 space-y-2">
              {itensDoPlano(p).map((item) => (
                <li key={item} className="flex gap-2">
                  <Check className="text-basil mt-1 size-4 shrink-0" aria-hidden="true" /> {item}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <div>
        <p className="font-medium">Nos dois planos</p>
        <ul className="mt-2 space-y-2">
          {NOS_DOIS_PLANOS.map((item) => (
            <li key={item} className="flex gap-2">
              <Check className="text-basil mt-1 size-4 shrink-0" aria-hidden="true" /> {item}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function ParaAssinar() {
  return (
    <p className="text-base">
      Para assinar, escreva para{" "}
      <a href={PLAN_CONTACT.href} className="font-medium break-words underline underline-offset-4">
        {PLAN_CONTACT.label}
      </a>
      . Ainda não há pagamento pelo site.
    </p>
  );
}

function CodigoForm({ businessId }: { businessId: Id<"businesses"> }) {
  const resgatar = useMutation(api.acesso.resgatar);
  const [codigo, setCodigo] = useState("");
  const { falha, falhou, limpar, deuCerto } = useFalha();
  const [busy, setBusy] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    if (busy || !codigo.trim()) return;
    setBusy(true);
    limpar();
    try {
      const r = await resgatar({ businessId, codigo: codigoDeAcessoInteiro(codigo) });
      if (r.ok) {
        setCodigo("");
        deuCerto();
        toast.success(`Código aceito. Você tem acesso até ${dataBr(r.ate)}.`);
      } else falhou(new UserError(r.motivo));
    } catch (error) {
      falhou(error, "Não consegui conferir o código agora. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <Campo
        id="codigo-acesso"
        rotulo={<span className="text-base font-medium">Tem um código?</span>}
        ajuda="Pode colar a mensagem inteira: eu acho o código dentro dela."
        mascara={mascaraCodigoDeAcesso}
        problema={problemaCodigoDeAcesso}
        valor={codigo}
        onValor={setCodigo}
        placeholder="RAVI-XXXX-XXXX-XXXX"
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        className="h-14 rounded-2xl px-4 uppercase"
      />
      <AvisoDeErro falha={falha} assunto="usar meu código" guardado={falha?.tipo === "pedido" ? undefined : "O código continua no campo."} />
      <BigButton type="submit" busy={busy} disabled={!codigo.trim()}>
        Usar código
      </BigButton>
    </form>
  );
}

function DesconectarInstagram({ businessId }: { businessId: Id<"businesses"> }) {
  const conectado = useQuery(api.acesso.instagramConectado, { businessId });
  const disconnect = useMutation(api.integrations.disconnect);
  const [busy, setBusy] = useState(false);
  const { falha, falhou, limpar } = useFalha();
  if (!conectado) return null;
  return (
    <>
      <QuietButton
        disabled={busy}
        onClick={() => {
          setBusy(true);
          limpar();
          void disconnect({ businessId, provider: "instagram" })
            .then(() => toast.success("Instagram desconectado."))
            .catch((error) => falhou(error, "Não consegui desconectar agora. Tente de novo."))
            .finally(() => setBusy(false));
        }}
      >
        Desconectar o Instagram
      </QuietButton>
      <AvisoDeErro falha={falha} assunto="desconectar o Instagram" guardado="O Instagram continua conectado." />
    </>
  );
}

/** No lugar do app quando o negócio está sem plano ativo. */
export function SemPlano({ membership }: { membership: Membership }) {
  const { business, role, acesso } = membership;
  const { signOut } = useAuthActions();
  const outros = useMyBusinesses()?.filter((m) => m.business._id !== business._id) ?? [];
  const cuida = can(role, "plano_gerir");
  return (
    <StepShell title={acesso.ate === null ? "Escolha o plano para começar" : "Seu plano acabou"}>
      <p className="break-words">
        {acesso.ate === null
          ? `${business.name} ainda não tem um plano ativo.`
          : `O plano de ${business.name} foi até ${dataBr(acesso.ate)}. Nada foi apagado: com um plano ativo, tudo volta como estava.`}
      </p>
      {!cuida && <p>Só o dono do negócio pode cuidar do plano. Fale com ele.</p>}
      {cuida && <QuietButton onClick={() => document.getElementById("codigo-acesso")?.focus()}>Já tenho um código</QuietButton>}
      <Precos />
      {cuida && (
        <>
          <ParaAssinar />
          <CodigoForm businessId={business._id} />
        </>
      )}
      <div className="space-y-1">
        {outros.map((m) => (
          <QuietButton key={m.business._id} onClick={() => selectBusiness(m.business._id)}>
            {`Ir para ${m.business.name}`}
          </QuietButton>
        ))}
        {can(role, "integracoes_gerir") && <DesconectarInstagram businessId={business._id} />}
        <QuietButton
          onClick={() => {
            selectBusiness(null);
            void signOut().catch(() => undefined);
          }}
        >
          Sair da conta
        </QuietButton>
        <p className="text-center text-base">
          <Link href="/excluir-dados" className="inline-flex min-h-11 items-center underline underline-offset-4">
            Pedir a exclusão dos meus dados
          </Link>
        </p>
      </div>
    </StepShell>
  );
}

/** Ajustes: plano atual, prazo, código e preços. A demo não tem plano. */
export function PlanoSection() {
  const membership = useMembership();
  const uso = useQuery(api.acesso.usoDoMes, membership && !membership.business.isDemo ? { businessId: membership.business._id } : "skip");
  if (!membership || membership.business.isDemo) return null;
  const { business, role, acesso } = membership;
  return (
    <div id="plano" className="scroll-mt-20">
      <Section title="Seu plano">
        <div className="space-y-5">
          <p className="text-base">
            {acesso.plano && acesso.ate !== null ? (
              <>
                <strong>{PLANOS[acesso.plano].nome}</strong>
                {acesso.depois
                  ? ` até ${dataBr(acesso.depois.em)}. Depois, ${PLANOS[acesso.depois.plano].nome} até ${dataBr(acesso.ate)}.`
                  : `, com acesso até ${dataBr(acesso.ate)}.`}
              </>
            ) : (
              "Este negócio ainda não tem um plano."
            )}
          </p>
          {uso && <p className="text-base">{`Posts aprovados neste mês: ${uso.posts} de ${uso.limite}.`}</p>}
          {uso && <p className="text-base">{`Stories avulsos aprovados neste mês: ${uso.stories} de ${uso.limiteStories}.`}</p>}
          {can(role, "plano_gerir") ? (
            <>
              <CodigoForm businessId={business._id} />
              <Precos />
              <ParaAssinar />
            </>
          ) : (
            <p className="text-muted-foreground text-sm">Só o dono do negócio pode cuidar do plano.</p>
          )}
        </div>
      </Section>
    </div>
  );
}

/** Na aba Personagem, para quem está num plano sem ele. */
export function PersonagemNoPremium() {
  return (
    <div className="mx-auto max-w-md space-y-4 py-8 text-center text-lg">
      <p>{`O personagem com voz faz parte do plano ${PLANOS.premium.nome}. Ele apresenta o seu negócio nos vídeos, sem você precisar gravar.`}</p>
      <Button asChild size="lg">
        <Link href="/configuracoes#plano">Ver os planos</Link>
      </Button>
    </div>
  );
}

/** Uma linha no topo na última semana, só para o dono. */
export function AvisoDoPlano({ membership }: { membership: Membership }) {
  const { acesso, role } = membership;
  const [agora, setAgora] = useState<number | null>(null);
  useEffect(() => {
    const ler = () => setAgora(Date.now());
    const primeiro = setTimeout(ler, 0);
    const timer = setInterval(ler, 3600000);
    return () => {
      clearTimeout(primeiro);
      clearInterval(timer);
    };
  }, []);
  if (!acesso.exige || acesso.ate === null || agora === null || !can(role, "plano_gerir") || acesso.ate - agora > 7 * DIA) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 border-b px-4 py-1 text-sm">
      <span>{`Seu plano vai até ${dataBr(acesso.ate)}.`}</span>
      <Button asChild variant="link" className="min-h-11 px-0">
        <Link href="/configuracoes#plano">Ver plano</Link>
      </Button>
    </div>
  );
}
