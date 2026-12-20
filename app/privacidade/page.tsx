import type { Metadata } from "next";
import Link from "next/link";
import { LegalList, LegalPage, LegalSection } from "@/components/app/legal-page";
import { LEGAL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Política de privacidade",
  description: "Quais dados o Ravi usa, para quê, com quem compartilha e como apagar.",
  alternates: { canonical: "/privacidade" },
};

export default function PrivacidadePage() {
  return (
    <LegalPage title="Política de privacidade" updatedAt={LEGAL.updatedAt}>
      <p>
        O Ravi ajuda pequenos negócios a criar posts e responder avaliações. Esta página explica quais dados usamos e o que você pode
        fazer com eles. Quem responde por esses dados é a {LEGAL.owner}. Seguimos a Lei Geral de Proteção de Dados (LGPD).
      </p>

      <LegalSection title="O que guardamos">
        <LegalList
          items={[
            <><b>Sua conta:</b> o e-mail que você usa para entrar e, se você informar, seu telefone.</>,
            <><b>Seu negócio:</b> nome, cidade, o que você vende, horários, ofertas e outras informações que você contar.</>,
            <><b>Seu conteúdo:</b> fotos, vídeos e logo que você envia, e os posts feitos com eles.</>,
            <><b>Suas conversas com o Ravi:</b> mensagens, fotos e áudios enviados pelo site, Telegram ou WhatsApp, e a identificação da sua conta nesses aplicativos.</>,
            <><b>Avaliações e comentários públicos</b> sobre o seu negócio, com o nome que a pessoa mostra publicamente.</>,
            <><b>Uso do serviço:</b> registros das tarefas feitas e cliques nos links do seu negócio.</>,
            <><b>Vendas pela loja:</b> se você usar essa função, os pedidos e o endereço público para receber. Nunca pedimos chave privada nem frase secreta.</>,
          ]}
        />
      </LegalSection>

      <LegalSection title="Dados do Instagram">
        <p>Só acessamos seu Instagram se você tocar em conectar e autorizar na tela da Meta. Com isso, o Ravi pode:</p>
        <LegalList
          items={[
            "ver o nome, o identificador e os posts da sua conta profissional;",
            "publicar os posts que você aprovou, ou que você escolheu deixar no automático;",
            "ver resultados, como alcance, número de curtidas, comentários e salvamentos, para melhorar os próximos posts.",
          ]}
        />
        <p>
          Nunca recebemos sua senha do Instagram. A chave de acesso fica guardada com criptografia. Não vendemos esses dados e não
          usamos para anunciar para você.
        </p>
      </LegalSection>

      <LegalSection title="Para que usamos">
        <LegalList
          items={[
            "Criar posts e sugestões de resposta com a cara do seu negócio.",
            "Publicar o que você autorizou e mostrar os resultados.",
            "Enviar avisos, códigos de entrada e relatórios.",
            "Manter o serviço seguro e corrigir erros.",
          ]}
        />
      </LegalSection>

      <LegalSection title="Uso de inteligência artificial">
        <p>
          Os textos e sugestões são feitos com ajuda de inteligência artificial. Para isso, enviamos ao modelo o necessário para a tarefa,
          como a foto, informações do negócio e a mensagem. A IA pode errar, por isso vale conferir antes de publicar.
        </p>
      </LegalSection>

      <LegalSection title="Com quem compartilhamos">
        <p>Não vendemos seus dados. Usamos empresas que fazem o Ravi funcionar, cada uma com a sua parte:</p>
        <LegalList
          items={[
            <><b>Convex e Vercel:</b> hospedagem do site, dos dados e dos arquivos.</>,
            <><b>Google:</b> inteligência artificial e informações públicas do seu negócio no Google.</>,
            <><b>Anthropic:</b> inteligência artificial, quando a do Google não responde.</>,
            <><b>Meta:</b> Instagram e WhatsApp, quando você usa.</>,
            <><b>Telegram:</b> conversas com o Ravi, quando você conecta.</>,
            <><b>Resend:</b> envio de e-mails.</>,
            <><b>Outros serviços de apoio:</b> busca de informações públicas na internet e montagem de vídeos.</>,
          ]}
        />
        <p>Algumas dessas empresas guardam ou tratam dados fora do Brasil. Também podemos entregar dados quando a lei obrigar.</p>
      </LegalSection>

      <LegalSection title="Por quanto tempo guardamos">
        <p>
          Guardamos os dados enquanto você usa o Ravi. Registros individuais de cliques são apagados depois de 90 dias. Quando você
          desconecta o Instagram, apagamos a chave de acesso. Os posts e resultados já salvos ficam até você pedir a exclusão.
        </p>
      </LegalSection>

      <LegalSection title="Seus direitos">
        <p>
          Você pode pedir para ver, corrigir, copiar ou apagar seus dados, e pode retirar uma autorização quando quiser. Fale com a gente
          por <Contact />. Para apagar, veja <Link href="/excluir-dados" className="underline underline-offset-4">como excluir seus dados</Link>.
        </p>
      </LegalSection>

      <LegalSection title="Se esta política mudar">
        <p>Atualizamos a data no topo. Se a mudança for importante, avisamos você antes.</p>
      </LegalSection>
    </LegalPage>
  );
}

function Contact() {
  return (
    <a href={LEGAL.contactHref} className="underline underline-offset-4">
      {LEGAL.contactLabel}
    </a>
  );
}
