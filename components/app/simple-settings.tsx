"use client";

// Ajustes de quem só vê o essencial (flag `ajustes_avancados` desligada): Instagram, Telegram, dados, avisos e sair.
import { useAuthActions } from "@convex-dev/auth/react";
import { useAction, useMutation, useQuery } from "convex/react";
import { AtSign, CheckCircle2, Loader2, LogOut } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AvisoDeErro, useFalha } from "@/components/app/aviso-de-erro";
import { AlertSettings } from "@/components/app/alert-settings";
import { ChannelSettings } from "@/components/app/channel-settings";
import { OperationsSection } from "@/components/app/operations-section";
import { PlanoSection } from "@/components/app/planos";
import { RoleNote } from "@/components/app/role-note";
import { StorySetting } from "@/components/app/story-setting";
import { Section } from "@/components/app/ui-bits";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { selectBusiness, useCan } from "@/hooks/use-business";
import { UserError } from "@/lib/errors";

/** Os ids são os mesmos da tela completa: a volta do Instagram e os links antigos caem no cartão certo. */
export function SimpleSettings({ business, profile }: { business: Doc<"businesses">; profile: ReactNode }) {
  return (
    <div className="max-w-3xl space-y-6">
      <div id="integracoes" className="scroll-mt-20">
        <InstagramCard business={business} />
      </div>
      <div id="publicacao" className="scroll-mt-20 [&_button]:min-h-12 [&_button]:text-base">
        <ChannelSettings businessId={business._id} />
      </div>
      <div id="perfil" className="scroll-mt-20 space-y-6 max-md:[&_button]:min-h-11 max-md:[&_input]:min-h-11">
        {profile}
        <OperationsSection businessId={business._id} />
      </div>
      <div id="alertas" className="scroll-mt-20 max-md:[&_button:not([role=switch])]:min-h-11 max-md:[&_select]:min-h-11">
        <AlertSettings business={business} />
      </div>
      <PlanoSection />
      <SignOut />
    </div>
  );
}

const RETURN_ERROR: Record<string, string> = {
  ig_denied: "O Instagram não autorizou. Nada mudou. Tente de novo quando quiser.",
  ig_expired: "Passou do tempo. Toque em Conectar o Instagram de novo.",
  ig_sessao: "Entre na sua conta neste navegador e toque em Conectar o Instagram de novo.",
  ig_outra_pessoa: "Essa conexão foi começada por outra pessoa. Nada mudou. Se a conta é sua, toque em Conectar o Instagram.",
  ig_sem_conta: "Sua conta precisa ser profissional. Mude no Instagram, é grátis, e tente de novo.",
  ig_varias_contas: "Você marcou mais de uma conta. Tente de novo e escolha só a deste negócio.",
};

function InstagramCard({ business }: { business: Doc<"businesses"> }) {
  const businessId = business._id;
  const connections = useQuery(api.integrations.connections, { businessId });
  const start = useAction(api.oauth.startInstagramOAuth);
  const disconnect = useMutation(api.integrations.disconnect);
  const canManage = useCan("integracoes_gerir");
  const [busy, setBusy] = useState(false);
  const conn = connections?.find((c) => c.provider === "instagram");
  const { falha, falhou, limpar, deuCerto } = useFalha();

  // Volta da autorização: um aviso só, e a URL fica limpa para não repetir ao recarregar.
  useEffect(() => {
    const url = new URL(window.location.href);
    const error = url.searchParams.get("erro");
    if (url.searchParams.get("conectado") === "instagram") toast.success("Instagram conectado.");
    else if (error) falhou(new UserError(RETURN_ERROR[error] ?? "Não consegui conectar o Instagram agora. Tente de novo."));
    else return;
    url.searchParams.delete("conectado");
    url.searchParams.delete("erro");
    window.history.replaceState(window.history.state, "", url);
  }, [falhou]);

  async function connect() {
    setBusy(true);
    limpar();
    try {
      window.location.assign((await start({ businessId })).authorizationUrl);
    } catch (error) {
      falhou(error, "Não consegui abrir o Instagram agora. Tente de novo.");
      setBusy(false);
    }
  }

  if (!conn) return <Skeleton className="h-40 w-full rounded-2xl" />;
  const connected = conn.connected || conn.serverKey;
  const broken = conn.connected && conn.status === "erro";
  return (
    <Section title="Instagram" hint="O Ravi só posta depois do seu OK.">
      <div className="space-y-3 text-sm">
        {connected && !broken && (
          <p className="flex items-center gap-2 text-base font-medium">
            <CheckCircle2 className="text-basil size-5 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">Conectado{conn.config.igUsername ? `: @${conn.config.igUsername}` : ""}</span>
          </p>
        )}
        {broken && <p className="text-destructive text-base">O Instagram parou de responder, e por isso nada está saindo. Seus posts continuam guardados. Conecte de novo.</p>}
        {(!connected || broken) &&
          (!canManage ? (
            <RoleNote cap="integracoes_gerir" />
          ) : conn.oauthConfigured ? (
            <>
              <Button
                className="bg-ember hover:bg-ember/90 min-h-12 w-full text-base text-white sm:w-auto sm:px-6"
                disabled={busy}
                onClick={() => void connect()}
              >
                {busy ? <Loader2 className="animate-spin" /> : <AtSign />} Conectar o Instagram
              </Button>
              <p className="text-muted-foreground">Sua conta precisa ser profissional. É grátis e se muda no próprio Instagram.</p>
              <p className="text-muted-foreground">
                A Meta sempre cita “mensagens diretas” na próxima tela. O Ravi não usa as suas mensagens.
              </p>
            </>
          ) : (
            <p className="text-muted-foreground">Conectar o Instagram não está disponível no momento. Seus posts ficam prontos do mesmo jeito, e você pode baixar e postar.</p>
          ))}
        <AvisoDeErro falha={falha} assunto="conectar o Instagram" guardado="Seus posts continuam guardados." />
        {connected && !broken && <StorySetting business={business} />}
        {conn.connected && canManage && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" className="min-h-11">
                Desconectar
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Desconectar o Instagram?</AlertDialogTitle>
                <AlertDialogDescription>
                  O Ravi deixa de postar no seu perfil. Você pode conectar de novo quando quiser.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Voltar</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() =>
                    void disconnect({ businessId, provider: "instagram" })
                      .then(() => {
                        deuCerto();
                        toast.success("Instagram desconectado.");
                      })
                      .catch((e) => falhou(e, "Não consegui desconectar agora. O Instagram continua conectado. Tente de novo."))
                  }
                >
                  Desconectar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </div>
    </Section>
  );
}

function SignOut() {
  const { signOut } = useAuthActions();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      className="min-h-12 w-full text-base sm:w-auto sm:px-6"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        selectBusiness(null);
        await signOut().catch(() => undefined);
        setBusy(false);
      }}
    >
      {busy ? <Loader2 className="animate-spin" /> : <LogOut />} Sair da conta
    </Button>
  );
}
