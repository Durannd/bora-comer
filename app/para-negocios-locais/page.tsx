import type { Metadata } from "next";
import Link from "next/link";
import { siteUrl } from "@/lib/site-url";

const pageTitle = "Marketing local para restaurantes, lojas e serviços | Boca a Boca";
const pageDescription =
  "Junte avaliações, comentários, tendências e a mídia real do seu negócio. Agentes de IA preparam respostas, plano da semana e posts para você revisar e aprovar.";

const signupHref = "/entrar?utm_source=landing&utm_medium=cta&utm_campaign=negocios-locais";
const demoHref = "/?utm_source=landing&utm_medium=cta&utm_campaign=demo";

export const metadata: Metadata = {
  title: pageTitle,
  description: pageDescription,
  alternates: { canonical: "/para-negocios-locais" },
  openGraph: {
    title: pageTitle,
    description: pageDescription,
    url: "/para-negocios-locais",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: pageTitle,
    description: pageDescription,
  },
};

const pains = [
  "As avaliações ficam espalhadas entre Google, iFood, Reclame Aqui e Instagram.",
  "O concorrente aparece primeiro quando alguém pergunta a uma IA onde comprar ou contratar.",
  "Você sabe que precisa responder cliente e postar com consistência, mas o balcão, a loja ou a agenda vêm primeiro.",
];

const outcomes = [
  {
    title: "Respostas prontas para revisar",
    text: "A Lia lê avaliações e comentários novos, separa urgências e sugere respostas no seu tom. Você aprova, ajusta ou descarta.",
  },
  {
    title: "Um plano da semana que cabe na rotina",
    text: "A Maya cruza reputação, concorrentes, clima, datas e tendências para transformar o problema mais importante em ações pequenas.",
  },
  {
    title: "Posts com a mídia real do negócio",
    text: "A Nina usa suas fotos e vídeos para montar roteiros e posts. Nada de imagem genérica criada do nada passando pelo seu negócio.",
  },
  {
    title: "Sinais de mercado sem relatório inflado",
    text: "Você vê quando sua nota cai, quando um concorrente dispara e quando o seu negócio deixa de aparecer em respostas de IA.",
  },
];

const steps = [
  {
    title: "Conte o básico",
    text: "Nome, bairro, nicho e o que você vende. O produto adapta fontes, temas e sugestões para alimentação, produtos físicos ou serviços.",
  },
  {
    title: "Conecte o que já existe",
    text: "Avaliações públicas e conexões autorizadas entram em um só painel. Se uma fonte ainda não estiver conectada, o sistema mostra o que falta — não inventa número.",
  },
  {
    title: "Aprove a próxima ação",
    text: "Os agentes preparam respostas, plano, posts e alertas. A decisão final continua com você.",
  },
];

const verticals = [
  {
    title: "Restaurantes e bares",
    text: "Pratos, delivery, avaliações do Google e iFood, movimento do bairro e conteúdo para os horários que importam.",
  },
  {
    title: "Lojas e produtos físicos",
    text: "Produtos em destaque, reputação da loja, datas comerciais e posts que mostram o que realmente está à venda.",
  },
  {
    title: "Serviços locais",
    text: "Serviços principais, prova social, objeções de clientes e chamadas para orçamento ou agendamento pelo WhatsApp.",
  },
];

const faqs = [
  {
    question: "É só para restaurante?",
    answer:
      "Não. O produto começou pela alimentação, mas já adapta fontes, vocabulário e sugestões para lojas de produtos físicos e serviços locais.",
  },
  {
    question: "A IA publica ou responde sem mim?",
    answer:
      "Não. Respostas, posts e ações aparecem para revisão. A publicação automática no Instagram é opcional e só funciona depois de autorização explícita do dono.",
  },
  {
    question: "Preciso conectar todas as fontes para começar?",
    answer:
      "Não. Dá para começar pelo básico e conectar aos poucos. O painel deixa claro quando uma fonte ainda não trouxe dados, em vez de preencher a tela com números simulados.",
  },
  {
    question: "A demo usa dados de clientes reais?",
    answer:
      "Não. A demo pública usa um restaurante fictício e marca os dados de exemplo. Quando você cria seu negócio, os agentes trabalham com fontes públicas e conexões autorizadas por você.",
  },
];

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "SoftwareApplication",
      name: "Boca a Boca",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      inLanguage: "pt-BR",
      url: `${siteUrl}/para-negocios-locais`,
      description: pageDescription,
      featureList: [
        "Monitoramento de avaliações e comentários",
        "Sugestões de resposta com aprovação humana",
        "Plano semanal de marketing local",
        "Roteiros e posts com mídia real do negócio",
        "Medição de visibilidade em respostas de IA",
      ],
    },
    {
      "@type": "FAQPage",
      mainEntity: faqs.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: { "@type": "Answer", text: faq.answer },
      })),
    },
  ],
};

export default function ParaNegociosLocaisPage() {
  return (
    <main className="bg-background text-foreground min-h-screen">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />

      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2" aria-label="Ir para a página inicial do Boca a Boca">
          <span className="bg-mustard grid size-9 place-items-center rounded-full text-lg font-bold text-stone-900">“</span>
          <span className="font-display text-2xl tracking-tight">Boca a Boca</span>
        </Link>
        <nav className="flex items-center gap-3 text-sm">
          <Link href={demoHref} className="text-muted-foreground hover:text-foreground hidden sm:inline">
            Ver demo
          </Link>
          <Link href={signupHref} className="bg-ember hover:bg-ember/90 rounded-full px-4 py-2 font-medium text-white">
            Testar com meu negócio
          </Link>
        </nav>
      </header>

      <section className="mx-auto grid max-w-6xl gap-10 px-5 pt-10 pb-16 sm:px-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:pt-16">
        <div>
          <p className="text-ember mb-4 text-sm font-semibold tracking-wide uppercase">Para restaurantes, lojas e serviços locais</p>
          <h1 className="font-display max-w-3xl text-4xl leading-tight tracking-tight sm:text-5xl lg:text-6xl">
            Transforme o que os clientes falam de você na próxima ação de marketing.
          </h1>
          <p className="text-muted-foreground mt-5 max-w-2xl text-lg leading-relaxed">
            O Boca a Boca junta avaliações, comentários, tendências e a mídia real do seu negócio. Agentes de IA preparam respostas,
            plano da semana e posts para você revisar — nada sai sem a sua aprovação.
          </p>
          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            <Link href={signupHref} className="bg-ember hover:bg-ember/90 rounded-full px-6 py-3 text-center font-medium text-white">
              Testar com meu negócio
            </Link>
            <Link href={demoHref} className="hover:border-foreground/40 rounded-full border px-6 py-3 text-center font-medium">
              Ver a demo sem cadastro
            </Link>
          </div>
          <p className="text-muted-foreground mt-4 text-sm">
            Sem instalação · entrada por e-mail · dados de demonstração sempre marcados como exemplo
          </p>
        </div>

        <div className="bg-card rounded-3xl border p-5 shadow-sm sm:p-6" aria-label="Exemplo do que o painel organiza">
          <p className="text-muted-foreground mb-4 text-xs font-medium tracking-wide uppercase">Hoje no seu painel</p>
          <div className="space-y-3">
            <div className="rounded-2xl border-l-4 border-red-400 bg-red-50 p-4">
              <p className="text-sm font-medium">2 avaliações negativas pedem resposta</p>
              <p className="text-muted-foreground mt-1 text-sm">Rascunho pronto no seu tom, com o problema reconhecido sem admitir culpa automática.</p>
            </div>
            <div className="rounded-2xl border-l-4 border-amber-400 bg-amber-50 p-4">
              <p className="text-sm font-medium">Sexta chuvosa pode favorecer pedidos em casa</p>
              <p className="text-muted-foreground mt-1 text-sm">Sugestão de post com foto real e chamada para WhatsApp ou delivery, quando aplicável.</p>
            </div>
            <div className="rounded-2xl border-l-4 border-emerald-500 bg-emerald-50 p-4">
              <p className="text-sm font-medium">Seu negócio apareceu em 3 de 5 perguntas de IA</p>
              <p className="text-muted-foreground mt-1 text-sm">A lacuna vira ação concreta: fontes externas, avaliações e conteúdo que reforçam sua especialidade.</p>
            </div>
          </div>
          <p className="text-muted-foreground mt-4 text-xs">Exemplo ilustrativo — não é resultado prometido nem dado de cliente real.</p>
        </div>
      </section>

      <section className="border-y bg-stone-50/70">
        <div className="mx-auto grid max-w-6xl gap-8 px-5 py-14 sm:px-8 lg:grid-cols-2">
          <div>
            <p className="text-ember mb-3 text-sm font-semibold tracking-wide uppercase">O problema</p>
            <h2 className="font-display text-3xl tracking-tight sm:text-4xl">Você não tem tempo para olhar tudo. Seus clientes continuam olhando.</h2>
          </div>
          <ul className="space-y-3 text-sm leading-relaxed sm:text-base">
            {pains.map((pain) => (
              <li key={pain} className="bg-card flex gap-3 rounded-2xl border p-4">
                <span className="bg-ember mt-2 size-2 shrink-0 rounded-full" aria-hidden="true" />
                <span>{pain}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
        <div className="max-w-2xl">
          <p className="text-ember mb-3 text-sm font-semibold tracking-wide uppercase">O que chega pronto</p>
          <h2 className="font-display text-3xl tracking-tight sm:text-4xl">Menos painel para interpretar. Mais decisão pronta para aprovar.</h2>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          {outcomes.map((item) => (
            <article key={item.title} className="bg-card rounded-2xl border p-5">
              <h3 className="font-medium">{item.title}</h3>
              <p className="text-muted-foreground mt-2 text-sm leading-relaxed">{item.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="bg-sidebar text-sidebar-foreground">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
          <p className="text-mustard mb-3 text-sm font-semibold tracking-wide uppercase">Como funciona</p>
          <h2 className="font-display max-w-2xl text-3xl tracking-tight sm:text-4xl">Três passos. Nenhuma aula de IA.</h2>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {steps.map((step, index) => (
              <article key={step.title} className="rounded-2xl border border-white/10 bg-white/5 p-5">
                <span className="bg-mustard grid size-8 place-items-center rounded-full text-sm font-bold text-stone-900">{index + 1}</span>
                <h3 className="mt-4 font-medium">{step.title}</h3>
                <p className="text-sidebar-foreground/75 mt-2 text-sm leading-relaxed">{step.text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
        <div className="max-w-2xl">
          <p className="text-ember mb-3 text-sm font-semibold tracking-wide uppercase">Adaptado ao seu comércio</p>
          <h2 className="font-display text-3xl tracking-tight sm:text-4xl">O produto muda com o que você vende.</h2>
          <p className="text-muted-foreground mt-3 text-sm leading-relaxed sm:text-base">
            Não é um painel de restaurante com rótulo trocado: fontes típicas, temas de reclamação, perguntas de visibilidade, posts e ordens de serviço usam o vocabulário do seu negócio.
          </p>
        </div>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {verticals.map((vertical) => (
            <article key={vertical.title} className="bg-card rounded-2xl border p-5">
              <h3 className="font-medium">{vertical.title}</h3>
              <p className="text-muted-foreground mt-2 text-sm leading-relaxed">{vertical.text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="border-y bg-stone-50/70">
        <div className="mx-auto max-w-4xl px-5 py-16 sm:px-8">
          <p className="text-ember mb-3 text-sm font-semibold tracking-wide uppercase">Perguntas frequentes</p>
          <h2 className="font-display text-3xl tracking-tight sm:text-4xl">O que donos de negócio costumam perguntar</h2>
          <div className="mt-8 space-y-3">
            {faqs.map((faq) => (
              <details key={faq.question} className="bg-card group rounded-2xl border p-5 open:shadow-sm">
                <summary className="cursor-pointer list-none font-medium marker:hidden">
                  {faq.question}
                  <span className="text-muted-foreground float-right transition-transform group-open:rotate-45" aria-hidden="true">+</span>
                </summary>
                <p className="text-muted-foreground mt-3 text-sm leading-relaxed">{faq.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-5 py-16 text-center sm:px-8">
        <p className="text-ember mb-3 text-sm font-semibold tracking-wide uppercase">Comece pelo que já existe</p>
        <h2 className="font-display mx-auto max-w-2xl text-3xl tracking-tight sm:text-5xl">
          Veja o que os agentes fariam com as avaliações e a mídia do seu negócio.
        </h2>
        <p className="text-muted-foreground mx-auto mt-4 max-w-2xl text-sm leading-relaxed sm:text-base">
          Teste com o seu negócio ou explore a demo fictícia primeiro. Se uma fonte ainda não estiver disponível, o produto mostra o caminho em vez de fingir resultado.
        </p>
        <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
          <Link href={signupHref} className="bg-ember hover:bg-ember/90 rounded-full px-6 py-3 font-medium text-white">
            Testar com meu negócio
          </Link>
          <Link href={demoHref} className="hover:border-foreground/40 rounded-full border px-6 py-3 font-medium">
            Explorar a demo
          </Link>
        </div>
      </section>
    </main>
  );
}
