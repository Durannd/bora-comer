"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import {
  Activity, ArrowRight, Bell, BookOpen, Check, CheckCircle2, ChevronRight,
  CirclePlay, Clapperboard, Clock3, Coffee, Database, ExternalLink, Film,
  FolderOpen, Globe2, Heart, LayoutGrid, ListTodo, LockKeyhole, MapPin,
  Menu, MessageCircle, MoreHorizontal, Pause, Play, Plus, Radio, Radar,
  RefreshCw, Search, Send, Settings2, ShieldCheck, Sparkles, Users, WandSparkles,
  X,
} from "lucide-react";

type Trabalho = {
  id: string;
  restaurante: string;
  cidade: string;
  etapa: string;
  criadoEm: string;
  atualizadoEm: string;
};
type Fonte = {
  id: string;
  investigacaoId: string;
  plataforma: string;
  url: string;
  observacao: string;
  sentimento: string;
  permissao: string;
  criadoEm: string;
};
type Atividade = {
  id: string;
  investigacaoId: string | null;
  agente: string;
  descricao: string;
  criadoEm: string;
};
type Pesquisa = {
  id: string;
  investigacaoId: string;
  estado: "processando" | "concluido" | "erro";
  resumo: string | null;
  localizacao: string | null;
  unidades: string | null;
  cardapio: string | null;
  pontosPositivos: string | null;
  pontosAtencao: string | null;
  referencias: string | null;
  sugestoesBusca: string | null;
  erro: string | null;
};
type Conexao = { geminiConfigurado: boolean; tavilyConfigurada: boolean; limiteMensal: number; usadasNoMes: number };
type RespostaApi = {
  erro?: string;
  trabalhos?: Trabalho[];
  referencias?: Fonte[];
  historico?: Atividade[];
  trabalho?: Trabalho;
  pesquisas?: Pesquisa[];
  conexao?: Conexao;
};

function lerLista<T>(valor: string | null | undefined): T[] {
  if (!valor) return [];
  try {
    const lista = JSON.parse(valor);
    return Array.isArray(lista) ? lista as T[] : [];
  } catch { return []; }
}

const AGENTES = [
  { id: "gerente", numero: "00", nome: "Maya", cargo: "Gerente geral", departamento: "Coordenação", detalhe: "Distribui tarefas, acompanha prazos e exige revisão antes de publicar.", cor: "#f47c55", icon: LayoutGrid },
  { id: "pesquisa", numero: "01", nome: "Theo", cargo: "Pesquisa de mercado", departamento: "Google & cardápios", detalhe: "Busca presença no mercado, localização, cardápio e avaliações com fontes permitidas.", cor: "#8b79db", icon: Radar },
  { id: "redes", numero: "02", nome: "Lia", cargo: "Escuta social", departamento: "Redes sociais", detalhe: "Organiza links e opiniões do TikTok, Instagram e YouTube sem copiar conteúdo indevidamente.", cor: "#68b6a1", icon: MessageCircle },
  { id: "dados", numero: "03", nome: "Davi", cargo: "Analista de dados", departamento: "Estruturação", detalhe: "Separa elogios, críticas, dados verificáveis e alertas editoriais.", cor: "#e7b45c", icon: Database },
  { id: "video", numero: "04", nome: "Nina", cargo: "Produtora criativa", departamento: "Vídeo & TikTok", detalhe: "Prepara roteiro para Bruna e Akemi, revisa mídia licenciada e entrega para aprovação.", cor: "#5f97df", icon: Clapperboard },
] as const;

const ETAPAS = [
  { id: "fila", nome: "Na fila", grupo: "gerente" },
  { id: "pesquisa", nome: "Pesquisa", grupo: "pesquisa" },
  { id: "redes", nome: "Redes", grupo: "redes" },
  { id: "dados", nome: "Dados", grupo: "dados" },
  { id: "video", nome: "Vídeo", grupo: "video" },
  { id: "revisao", nome: "Revisão", grupo: "gerente" },
] as const;

const FRASES = [
  ["gerente", "Organizando a próxima pauta…"],
  ["pesquisa", "Onde fica esse restaurante?"],
  ["redes", "Encontrei links para conferir!"],
  ["dados", "Separando fatos de opiniões…"],
  ["video", "Bruna ou Akemi na abertura?"],
  ["gerente", "Sem aprovação, nada é publicado."],
] as const;

const FORMATAR_HORA = (valor: string) =>
  new Date(valor).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

function MiniFuncionario({ id, ativo }: { id: string; ativo: boolean }) {
  return (
    <span className={"mini-funcionario funcionario-" + id + (ativo ? " digitando" : "")} aria-hidden="true">
      <span className="mini-sombra" />
      <span className="mini-cabelo" />
      <span className="mini-rosto"><span className="mini-olhos">••</span></span>
      <span className="mini-corpo" />
      <span className="mini-braco" />
    </span>
  );
}

export default function Home() {
  const [agenteSelecionado, setAgenteSelecionado] = useState<string>("gerente");
  const [simulacao, setSimulacao] = useState(true);
  const [quadro, setQuadro] = useState(0);
  const [modal, setModal] = useState(false);
  const [menuMobile, setMenuMobile] = useState(false);
  const [restaurante, setRestaurante] = useState("");
  const [cidade, setCidade] = useState("Curitiba, PR");
  const [trabalhos, setTrabalhos] = useState<Trabalho[]>([]);
  const [fontes, setFontes] = useState<Fonte[]>([]);
  const [historico, setHistorico] = useState<Atividade[]>([]);
  const [pesquisas, setPesquisas] = useState<Pesquisa[]>([]);
  const [conexao, setConexao] = useState<Conexao>({ geminiConfigurado: false, tavilyConfigurada: false, limiteMensal: 10, usadasNoMes: 0 });
  const [selecionado, setSelecionado] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const [observacao, setObservacao] = useState("");
  const [plataforma, setPlataforma] = useState("Google Maps");
  const [sentimento, setSentimento] = useState("neutro");
  const [permissao, setPermissao] = useState("link");
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [pesquisando, setPesquisando] = useState(false);
  const [aviso, setAviso] = useState("");
  const [erroDados, setErroDados] = useState("");

  const atualizar = useCallback(async () => {
    setCarregando(true);
    try {
      const resposta = await fetch("/api/investigacoes", { cache: "no-store" });
      const dados = (await resposta.json()) as RespostaApi;
      if (!resposta.ok) throw new Error(dados.erro || "Não foi possível carregar.");
      setTrabalhos(dados.trabalhos || []);
      setFontes(dados.referencias || []);
      setHistorico(dados.historico || []);
      setPesquisas(dados.pesquisas || []);
      if (dados.conexao) setConexao(dados.conexao);
      setErroDados("");
    } catch (erro) {
      setErroDados(erro instanceof Error ? erro.message : "Não foi possível conectar ao banco.");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => { void atualizar(); }, [atualizar]);
  useEffect(() => {
    if (!pesquisas.some((item) => item.estado === "processando")) return;
    const tempo = window.setInterval(() => void atualizar(), 9000);
    return () => window.clearInterval(tempo);
  }, [pesquisas, atualizar]);
  useEffect(() => {
    if (!simulacao) return;
    const tempo = window.setInterval(() => setQuadro((valor) => (valor + 1) % FRASES.length), 4200);
    return () => window.clearInterval(tempo);
  }, [simulacao]);
  useEffect(() => {
    if (!aviso) return;
    const tempo = window.setTimeout(() => setAviso(""), 5200);
    return () => window.clearTimeout(tempo);
  }, [aviso]);
  useEffect(() => {
    if (trabalhos.length > 0 && (!selecionado || !trabalhos.some((item) => item.id === selecionado))) {
      setSelecionado(trabalhos[0].id);
    }
  }, [trabalhos, selecionado]);

  const agente = AGENTES.find((item) => item.id === agenteSelecionado) || AGENTES[0];
  const trabalhoAtual = trabalhos.find((item) => item.id === selecionado);
  const pesquisaAtual = pesquisas.find((item) => item.investigacaoId === trabalhoAtual?.id);
  const positivos = lerLista<string>(pesquisaAtual?.pontosPositivos);
  const atencao = lerLista<string>(pesquisaAtual?.pontosAtencao);
  const fontesPesquisa = lerLista<{ titulo: string; url: string }>(pesquisaAtual?.referencias);
  const unidadesPesquisa = lerLista<{ nome: string; endereco: string; bairro: string; fonteUrl: string }>(pesquisaAtual?.unidades);
  const pesquisaConfigurada = conexao.geminiConfigurado && conexao.tavilyConfigurada;
  const fontesAtuais = fontes.filter((fonte) => fonte.investigacaoId === trabalhoAtual?.id);
  const finalizados = trabalhos.filter((item) => item.etapa === "revisao").length;
  const ativos = trabalhos.filter((item) => item.etapa !== "fila" && item.etapa !== "revisao").length;
  const porEtapa = useMemo(
    () => ETAPAS.map((etapa) => ({ ...etapa, quantidade: trabalhos.filter((item) => item.etapa === etapa.id).length })),
    [trabalhos],
  );

  async function criarInvestigacao(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!restaurante.trim()) return;
    setSalvando(true);
    try {
      const resposta = await fetch("/api/investigacoes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restaurante, cidade }),
      });
      const dados = (await resposta.json()) as RespostaApi;
      if (!resposta.ok) throw new Error(dados.erro || "Falha ao salvar.");
      if (!dados.trabalho) throw new Error("Resposta incompleta ao criar investigação.");
      setSelecionado(dados.trabalho.id);
      setModal(false);
      setRestaurante("");
      setAviso("Investigação registrada na fila da gerente Maya.");
      await atualizar();
    } catch (erro) {
      setAviso(erro instanceof Error ? erro.message : "Falha ao registrar.");
    } finally {
      setSalvando(false);
    }
  }

  async function avancar(trabalho: Trabalho) {
    setSalvando(true);
    try {
      const resposta = await fetch("/api/investigacoes/" + trabalho.id, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acao: "avancar" }),
      });
      const dados = (await resposta.json()) as RespostaApi;
      if (!resposta.ok) throw new Error(dados.erro || "Falha ao avançar.");
      setAviso("Etapa atualizada manualmente. A produção continua sob revisão.");
      await atualizar();
    } catch (erro) {
      setAviso(erro instanceof Error ? erro.message : "Não foi possível atualizar.");
    } finally {
      setSalvando(false);
    }
  }

  async function adicionarFonte(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!trabalhoAtual) return;
    setSalvando(true);
    try {
      const resposta = await fetch("/api/investigacoes/" + trabalhoAtual.id + "/fontes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: link, observacao, plataforma, sentimento, permissao }),
      });
      const dados = (await resposta.json()) as RespostaApi;
      if (!resposta.ok) throw new Error(dados.erro || "Falha ao salvar fonte.");
      setLink("");
      setObservacao("");
      setAviso("Referência registrada com tipo de permissão.");
      await atualizar();
    } catch (erro) {
      setAviso(erro instanceof Error ? erro.message : "Falha ao registrar referência.");
    } finally {
      setSalvando(false);
    }
  }

  async function iniciarPesquisa(trabalho: Trabalho) {
    setPesquisando(true);
    setAviso("Maya encaminhou a tarefa ao Theo. A pesquisa pode levar até um minuto.");
    try {
      const resposta = await fetch("/api/investigacoes/" + trabalho.id + "/pesquisar", { method: "POST" });
      const dados = (await resposta.json()) as RespostaApi;
      if (!resposta.ok) throw new Error(dados.erro || "Não foi possível pesquisar.");
      setAviso("Theo concluiu a pesquisa real. Confira as informações e os links no dossiê.");
    } catch (erro) {
      setAviso(erro instanceof Error ? erro.message : "A pesquisa não pôde ser concluída.");
    } finally {
      await atualizar();
      setPesquisando(false);
    }
  }

  function irPara(id: string) {
    setMenuMobile(false);
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="aplicacao">
      <aside className={"barra-lateral" + (menuMobile ? " aberta" : "")}>
        <div className="marca">
          <div className="marca-icone"><span>✳</span></div>
          <div><strong>bora<span>comer</span></strong><small>AI WORKSPACE</small></div>
        </div>
        <div className="lateral-grupo">
          <p className="lateral-titulo">ESPAÇO DE TRABALHO</p>
          <button className="lateral-link selecionada" onClick={() => irPara("escritorio")}><LayoutGrid size={18} /> Escritório virtual</button>
          <button className="lateral-link" onClick={() => irPara("projetos")}><ListTodo size={18} /> Investigações</button>
          <button className="lateral-link" onClick={() => irPara("equipe")}><Users size={18} /> Agentes da equipe</button>
          <button className="lateral-link" onClick={() => irPara("integracoes")}><Settings2 size={18} /> Integrações</button>
        </div>
        <div className="lateral-grupo departamento-nav">
          <p className="lateral-titulo">DEPARTAMENTOS</p>
          {AGENTES.map((item) => (
            <button key={item.id} className={"lateral-agente" + (agenteSelecionado === item.id ? " ativo" : "")} onClick={() => { setAgenteSelecionado(item.id); irPara("escritorio"); }}>
              <span className="lateral-agente-ponto" style={{ background: item.cor }} />
              <span>{item.departamento}</span>
              <ChevronRight size={15} />
            </button>
          ))}
        </div>
        <div className="lateral-final">
          <span className="status-luz" />
          <div><strong>Ambiente privado</strong><small>Aguardando conexões de APIs</small></div>
          <LockKeyhole size={16} />
        </div>
      </aside>

      <main className="conteudo">
        <div className="topo">
          <button className="botao-menu" onClick={() => setMenuMobile(!menuMobile)} aria-label="Abrir menu"><Menu size={22} /></button>
          <div className="topo-local"><span>Workspace</span><ChevronRight size={14} /><strong>Central de operações</strong></div>
          <div className="topo-direito">
            <span className="topo-data">Bora Comer • 2026</span>
            <button className="icone-botao" onClick={() => setAviso("Nenhuma notificação nova.")} aria-label="Notificações"><Bell size={19} /></button>
            <div className="perfil-dupla" title="Bruna e Akemi"><img src="/bruna-akemi.png" alt="Bruna e Akemi, apresentadoras virtuais" /></div>
          </div>
        </div>

        <div className="conteudo-interno">
          <section className="boas-vindas" id="escritorio">
            <div>
              <div className="sobretitulo"><span className="estrela">✦</span> QUARTEL-GENERAL CRIATIVO</div>
              <h1>Bom trabalho, equipe! <span>👋</span></h1>
              <p>Onde cada ideia vira uma história para a Bruna e a Akemi contarem.</p>
            </div>
            <button className="botao-primario" onClick={() => setModal(true)}><Plus size={18} /> Nova investigação</button>
          </section>

          <div className="metricas">
            <div className="metrica"><span className="metrica-icone coral"><FolderOpen size={19}/></span><div><small>Investigações criadas</small><strong>{trabalhos.length.toString().padStart(2, "0")}</strong></div><span className="metrica-nota">Base privada</span></div>
            <div className="metrica"><span className="metrica-icone roxo"><Activity size={19}/></span><div><small>Em andamento</small><strong>{ativos.toString().padStart(2, "0")}</strong></div><span className="metrica-nota">Etapas manuais</span></div>
            <div className="metrica"><span className="metrica-icone azul"><CheckCircle2 size={19}/></span><div><small>Aguardando revisão</small><strong>{finalizados.toString().padStart(2, "0")}</strong></div><span className="metrica-nota">Publicação bloqueada</span></div>
            <div className="metrica"><span className="metrica-icone verde"><Users size={19}/></span><div><small>Agentes planejados</small><strong>05</strong></div><span className="metrica-nota">1 gerente + 4 equipes</span></div>
          </div>

          <div className="grade-principal">
            <section className="painel escritorio">
              <div className="painel-cabecalho">
                <div><div className="titulos-linha"><h2>Escritório virtual</h2><span className="pilula-demo">VISUALIZAÇÃO</span></div><p>Escolha um departamento para conhecer seus agentes.</p></div>
                <div className="controles-escritorio"><span className={"luz-simulacao" + (simulacao ? " acesa" : "")}/><span className="controle-label">{simulacao ? "Animação ligada" : "Animação pausada"}</span><button className="controle-play" onClick={() => setSimulacao(!simulacao)} aria-label={simulacao ? "Pausar animação" : "Iniciar animação"}>{simulacao ? <Pause size={15}/> : <Play size={15}/>}</button></div>
              </div>
              <div className="quadro-escritorio">
                <div className="marcas-chao" />
                <div className="caminho-escritorio" />
                <div className="planta planta-esq">🌿</div><div className="planta planta-dir">🪴</div>
                {AGENTES.map((item) => {
                  const Icone = item.icon;
                  const estaFalando = simulacao && FRASES[quadro][0] === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => setAgenteSelecionado(item.id)}
                      className={"sala sala-" + item.id + (agenteSelecionado === item.id ? " sala-ativa" : "")}
                      style={{ "--cor-agente": item.cor } as CSSProperties}
                      aria-label={"Ver departamento de " + item.departamento}
                    >
                      <span className="sala-titulo"><Icone size={13}/><span>{item.departamento}</span></span>
                      <span className="sala-mesa"><span className="sala-monitor"/><span className="sala-teclado"/><span className="sala-copo"/></span>
                      <MiniFuncionario id={item.id} ativo={simulacao}/>
                      <span className="sala-nome">{item.nome}</span>
                      {estaFalando && <span className="fala-balao">{FRASES[quadro][1]}</span>}
                    </button>
                  );
                })}
                <div className="cantinho-cafe"><Coffee size={19} /><span>café & ideias</span></div>
                <div className="escritorio-legenda"><span className="pontinho-legenda"/>{simulacao ? "Animação demonstrativa — sem agentes autônomos ativos" : "Animação pausada"}</div>
              </div>
              <div className="escritorio-rodape">
                <div className="avatares-minis">{AGENTES.map((item) => <span key={item.id} style={{ background: item.cor }}>{item.nome[0]}</span>)}</div>
                <p>Equipe de <strong>5 agentes planejados</strong> em cinco departamentos</p>
                <span className="escritorio-hint"><span/>Clique em um personagem</span>
              </div>
            </section>

            <aside className="painel detalhe-agente" id="equipe">
              <div className="detalhe-topo"><span className="detalhe-etiqueta">PERFIL DO AGENTE</span><MoreHorizontal size={20} /></div>
              <div className="detalhe-foto" style={{ "--cor-agente": agente.cor } as CSSProperties}><MiniFuncionario id={agente.id} ativo={simulacao}/></div>
              <div className="detalhe-nome"><h2>{agente.nome}</h2><span className="selo-squad">{agente.numero}</span></div>
              <p className="detalhe-cargo">{agente.cargo}</p>
              <span className="detalhe-status"><span/>Aguardando integração</span>
              <div className="divisao"/>
              <h3>Minha missão</h3>
              <p className="detalhe-descricao">{agente.detalhe}</p>
              <div className="detalhe-fatos">
                <div><span>Departamento</span><strong>{agente.departamento}</strong></div>
                <div><span>Operação</span><strong>Preparação</strong></div>
                <div><span>Autonomia</span><strong>Não ativada</strong></div>
              </div>
              <button className="botao-contorno" onClick={() => setAviso("Para ativar " + agente.nome + ", precisamos configurar modelo, APIs e permissões.")}>Configurar agente <Settings2 size={16}/></button>
            </aside>
          </div>

          <section className="pipeline painel" id="projetos">
            <div className="secao-cabecalho"><div><h2>Fluxo de produção</h2><p>Da descoberta à revisão editorial. Nenhuma publicação acontece sem aprovação.</p></div><button className="link-botao" onClick={() => void atualizar()}><RefreshCw size={16} className={carregando ? "girando" : ""} /> Atualizar</button></div>
            <div className="etapas">
              {porEtapa.map((etapa, indice) => (
                <div key={etapa.id} className={"etapa etapa-" + etapa.id}>
                  <div className="etapa-cima"><span>{String(indice + 1).padStart(2, "0")}</span>{indice < porEtapa.length - 1 && <ArrowRight size={15}/>}</div>
                  <strong>{etapa.nome}</strong><span className="etapa-quantidade">{etapa.quantidade} {etapa.quantidade === 1 ? "investigação" : "investigações"}</span>
                </div>
              ))}
            </div>
          </section>

          <div className="grade-inferior">
            <section className="painel painel-investigacoes">
              <div className="secao-cabecalho"><div><h2>Investigações</h2><p>Restaurantes cadastrados na central</p></div><button className="pequeno-primario" onClick={() => setModal(true)}><Plus size={15}/> Adicionar</button></div>
              {erroDados && <div className="alerta-conexao"><LockKeyhole size={16}/>{erroDados}</div>}
              {trabalhos.length === 0 ? (
                <div className="vazio"><span className="vazio-icone">🍽️</span><h3>O próximo restaurante começa aqui.</h3><p>Cadastre um restaurante para criar uma fila real e registrar as fontes da pesquisa.</p><button onClick={() => setModal(true)}>Criar primeira investigação <ArrowRight size={15}/></button></div>
              ) : (
                <div className="lista-trabalhos">{trabalhos.map((trabalho) => (
                  <button key={trabalho.id} onClick={() => setSelecionado(trabalho.id)} className={"item-trabalho" + (selecionado === trabalho.id ? " trabalho-selecionado" : "")}>
                    <span className="item-trabalho-icone"><MapPin size={18}/></span>
                    <span className="item-trabalho-texto"><strong>{trabalho.restaurante}</strong><small>{trabalho.cidade}</small></span>
                    <span className={"etiqueta-etapa etiqueta-" + trabalho.etapa}>{ETAPAS.find((e) => e.id === trabalho.etapa)?.nome || trabalho.etapa}</span>
                    <ChevronRight size={16}/>
                  </button>
                ))}</div>
              )}
            </section>
            <section className="painel painel-atividade">
              <div className="secao-cabecalho"><div><h2>Registro de atividades</h2><p>Ações reais salvas no histórico</p></div><span className="historico-badge"><Clock3 size={14}/> Auditável</span></div>
              {historico.length === 0 ? (
                <div className="vazio-atividade"><span className="linha-tempo-icone"><Activity size={19}/></span><strong>Histórico pronto para começar</strong><p>As ações registradas pelo sistema aparecerão aqui. A animação do escritório não gera registros fictícios.</p></div>
              ) : (
                <div className="atividades-lista">{historico.slice(0, 7).map((evento) => (
                  <div className="atividade" key={evento.id}><span className="atividade-ponto"/><div><strong>{AGENTES.find((a) => a.id === evento.agente)?.nome || "Sistema"}</strong><p>{evento.descricao}</p><small>{FORMATAR_HORA(evento.criadoEm)}</small></div></div>
                ))}</div>
              )}
            </section>
          </div>

          {trabalhoAtual && (
            <section className="painel detalhes-investigacao">
              <div className="secao-cabecalho"><div><span className="detalhe-etiqueta">DOSSIÊ DA INVESTIGAÇÃO</span><h2>{trabalhoAtual.restaurante}</h2><p>{trabalhoAtual.cidade} • {ETAPAS.find((e) => e.id === trabalhoAtual.etapa)?.nome}</p></div><button className="pequeno-primario" disabled={salvando || pesquisando || trabalhoAtual.etapa === "revisao"} onClick={() => void avancar(trabalhoAtual)}>Concluir etapa manualmente <ArrowRight size={15}/></button></div>
              <div className="pesquisa-controles">
                <div><strong><Radar size={18}/> Pesquisa real com Theo</strong><p>Maya coordena a tarefa. A Tavily busca fontes públicas e o Gemini estrutura o relatório; não copia avaliações do Google Maps.</p><small>{conexao.usadasNoMes} de {conexao.limiteMensal} tentativas usadas neste mês</small></div>
                <button className="botao-primario" disabled={!pesquisaConfigurada || pesquisando || salvando || pesquisaAtual?.estado === "processando" || pesquisaAtual?.estado === "concluido" || !["fila", "pesquisa"].includes(trabalhoAtual.etapa) || conexao.usadasNoMes >= conexao.limiteMensal} onClick={() => void iniciarPesquisa(trabalhoAtual)}>
                  <Radar size={17}/>{pesquisando || pesquisaAtual?.estado === "processando" ? "Theo pesquisando..." : pesquisaAtual?.estado === "concluido" ? "Pesquisa concluída" : !conexao.tavilyConfigurada ? "Aguardando chave Tavily" : !conexao.geminiConfigurado ? "Aguardando chave Gemini" : "Pesquisar agora"}
                </button>
              </div>
              {!pesquisaConfigurada && <p className="aviso-chave"><LockKeyhole size={16}/> Para ativar Theo, configure {conexao.tavilyConfigurada ? "GEMINI_API_KEY" : conexao.geminiConfigurado ? "TAVILY_API_KEY" : "GEMINI_API_KEY e TAVILY_API_KEY"} como segredo no servidor. Nenhuma busca será enviada enquanto faltar uma chave.</p>}
              {pesquisaAtual?.estado === "processando" && <p className="aviso-chave"><Activity size={16} className="girando"/> Pesquisa em andamento. A página atualiza o resultado automaticamente.</p>}
              {pesquisaAtual?.estado === "erro" && <p className="aviso-chave erro"><ShieldCheck size={16}/> {pesquisaAtual.erro}. Você pode tentar novamente quando o problema estiver resolvido.</p>}
              {pesquisaAtual?.estado === "concluido" && <div className="relatorio-ia">
                <div className="relatorio-titulo"><div><span className="detalhe-etiqueta">PESQUISA DE MERCADO</span><h3>Relatório do Theo <span className="relatorio-verificado">Pesquisa web concluída</span></h3></div><span className="relatorio-alerta"><ShieldCheck size={14}/> Revisão humana necessária</span></div>
                <p className="relatorio-resumo">{pesquisaAtual.resumo}</p>
                <div className="relatorio-grade"><div><strong><MapPin size={16}/> Localização e abrangência</strong><p>{pesquisaAtual.localizacao}</p></div><div><strong><BookOpen size={16}/> Cardápio</strong><p>{pesquisaAtual.cardapio}</p></div></div>
                <div className="relatorio-unidades"><strong><MapPin size={17}/> Unidades com endereço verificado ({unidadesPesquisa.length})</strong>{unidadesPesquisa.length ? <div className="unidades-grade">{unidadesPesquisa.map((unidade, indice) => <div className="unidade-card" key={`${unidade.endereco}-${indice}`}><strong>{unidade.nome || `Unidade ${indice + 1}`}</strong><p>{unidade.endereco}</p>{unidade.bairro && <small>Bairro: {unidade.bairro}</small>}<a href={unidade.fonteUrl} target="_blank" rel="noopener noreferrer">Conferir endereço na fonte <ExternalLink size={13}/></a></div>)}</div> : <p>Nenhum endereço completo foi confirmado nas fontes consultadas. Confira a lista oficial de lojas antes da publicação.</p>}</div>
                <div className="relatorio-grade"><div><strong><CheckCircle2 size={16}/> Informações favoráveis verificáveis</strong>{positivos.length ? <ul>{positivos.map((item, indice) => <li key={indice}>{item}</li>)}</ul> : <p>Nenhuma informação confirmada.</p>}</div><div><strong><ShieldCheck size={16}/> Pontos a conferir</strong>{atencao.length ? <ul>{atencao.map((item, indice) => <li key={indice}>{item}</li>)}</ul> : <p>Sem alertas adicionais.</p>}</div></div>
                <div className="relatorio-fontes"><strong>Sites consultados ({fontesPesquisa.length})</strong><div>{fontesPesquisa.map((fonte) => <a key={fonte.url} href={fonte.url} target="_blank" rel="noopener noreferrer">{fonte.titulo}<ExternalLink size={13}/></a>)}</div></div>
                {pesquisaAtual.sugestoesBusca && <div className="google-sugestoes"><strong>Sugestões de pesquisa do Google</strong><iframe title="Sugestões de pesquisa do Google" srcDoc={pesquisaAtual.sugestoesBusca} sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" loading="lazy" /></div>}
                <p className="relatorio-ressalva">O relatório pode conter erros ou informações desatualizadas. Confirme os fatos diretamente nas fontes antes de usá-los em vídeos. Isso não constitui autorização para reutilizar imagens, avaliações ou vídeos.</p>
              </div>}
              <div className="dossie-conteudo">
                <div className="fontes-coluna"><h3>Fontes e referências ({fontesAtuais.length})</h3>{fontesAtuais.length === 0 && <p className="fonte-vazia">Adicione referências verificáveis. Nunca copie vídeos ou avaliações sem autorização.</p>}
                  {fontesAtuais.map((fonte) => <div className="fonte-item" key={fonte.id}><div><span className="fonte-plataforma">{fonte.plataforma}</span><span className={"sentimento sentimento-" + fonte.sentimento}>{fonte.sentimento}</span></div><p>{fonte.observacao}</p><a href={fonte.url} target="_blank" rel="noopener noreferrer">Abrir fonte original <ExternalLink size={13}/></a><small>{fonte.permissao === "autorizado" ? "Uso autorizado declarado" : "Somente link / referência"}</small></div>)}
                </div>
                <form className="form-fonte" onSubmit={adicionarFonte}>
                  <h3>Registrar referência</h3>
                  <div className="form-duas-colunas"><label>Origem<select value={plataforma} onChange={(e) => setPlataforma(e.target.value)}><option>Google Maps</option><option>TikTok</option><option>Instagram</option><option>YouTube</option><option>Site oficial</option><option>Depoimento autorizado</option></select></label><label>Classificação<select value={sentimento} onChange={(e) => setSentimento(e.target.value)}><option value="neutro">Neutra</option><option value="positivo">Positiva</option><option value="negativo">Negativa</option></select></label></div>
                  <label>URL original<input type="url" placeholder="https://..." value={link} onChange={(e) => setLink(e.target.value)} required /></label>
                  <label>Observação editorial própria<textarea rows={2} placeholder="O que precisamos verificar nesta fonte?" value={observacao} onChange={(e) => setObservacao(e.target.value)} required /></label>
                  <label>Direito de uso<select value={permissao} onChange={(e) => setPermissao(e.target.value)}><option value="link">Somente link / consulta permitida</option><option value="autorizado">Autorização documentada</option></select></label>
                  <button type="submit" disabled={salvando}>Salvar referência <Check size={15}/></button>
                </form>
              </div>
              <p className="regra-publicacao"><ShieldCheck size={16}/> Publicação no TikTok desativada nesta etapa. Após a revisão humana, será necessária uma integração oficial autorizada e a aprovação final do vídeo.</p>
            </section>
          )}

          <section className="painel integracoes" id="integracoes">
            <div className="secao-cabecalho"><div><h2>Conexões da operação</h2><p>O que falta para transformar o escritório em agentes autônomos 24 horas.</p></div><span className="pilula-atencao">Configuração necessária</span></div>
            <div className="conexao-abertura"><Sparkles size={18}/><div><strong>Tavily + Gemini 3.1 Flash-Lite — Theo e Maya</strong><span>{pesquisaConfigurada ? "As duas chaves estão no servidor. Pesquisas sob demanda sujeitas às cotas gratuitas." : `Gemini: ${conexao.geminiConfigurado ? "configurado" : "pendente"} • Tavily: ${conexao.tavilyConfigurada ? "configurada" : "pendente"}. A pesquisa aguarda ambas as chaves.`}</span></div><span className={pesquisaConfigurada ? "conexao-ok" : "conexao-pendente"}>{pesquisaConfigurada ? "Conectada" : "Pendente"}</span></div>
            <div className="conexoes">
              {[{nome:"Google Places (segunda etapa)",descricao:"Avaliações e dados do Google mediante API e suas regras",icone:Search,classe:"google"},{nome:"Redes sociais",descricao:"Acesso autorizado a conteúdos e links",icone:Globe2,classe:"social"},{nome:"Rotina automática 24 horas",descricao:"Agendador de tarefas ainda não ativado",icone:Clock3,classe:"ai"},{nome:"TikTok / Publicação",descricao:"Desativado até autorização e revisão",icone:Film,classe:"tiktok"}].map((item) => {
                const Icone = item.icone;
                return <div className="conexao" key={item.nome}><span className={"conexao-icone " + item.classe}><Icone size={20}/></span><div><strong>{item.nome}</strong><small>{item.descricao}</small></div><button onClick={() => setAviso("Integração ainda não configurada. Precisamos de acesso autorizado e validação das APIs.")}>Pendente <ChevronRight size={15}/></button></div>;
              })}
            </div>
          </section>
          <div className="rodape-site"><span>Bora Comer © 2026 • Central privada de operações</span><span><ShieldCheck size={15}/> Preparada para supervisão humana</span></div>
        </div>
      </main>

      {modal && <div className="modal-fundo" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setModal(false); }}><div className="modal-caixa" role="dialog" aria-modal="true" aria-labelledby="titulo-modal"><button className="modal-fechar" onClick={() => setModal(false)} aria-label="Fechar"><X size={19}/></button><span className="modal-emblema"><Radar size={24}/></span><h2 id="titulo-modal">Nova investigação</h2><p>Escolha o restaurante. A gerente Maya receberá a demanda e abrirá o dossiê.</p><form onSubmit={criarInvestigacao}><label>Nome do restaurante<input autoFocus required minLength={3} maxLength={120} placeholder="Ex.: Café da Praça" value={restaurante} onChange={(e) => setRestaurante(e.target.value)}/></label><label>Cidade e estado<input required maxLength={100} placeholder="Curitiba, PR" value={cidade} onChange={(e) => setCidade(e.target.value)}/></label><div className="modal-nota"><ShieldCheck size={16}/> Esta ação cria uma tarefa real. A pesquisa automática só começa após conectar os serviços.</div><button type="submit" className="botao-primario" disabled={salvando}>{salvando ? "Salvando..." : "Adicionar à fila"} <ArrowRight size={17}/></button></form></div></div>}
      {aviso && <div className="aviso-toast" role="status"><span><CheckCircle2 size={18}/></span>{aviso}<button onClick={() => setAviso("")} aria-label="Fechar aviso"><X size={15}/></button></div>}
    </div>
  );
}
