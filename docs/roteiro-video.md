# Roteiro do vídeo · Boca a Boca (3:00)

Hack Brasil 2026 · Trilha Logística & automação · Demo: https://boca-a-boca-ten.vercel.app

**Ritmo:** a narração em pt-BR corre a uns 2,5 palavras por segundo, então o roteiro todo tem **cerca de 380 palavras de narração (uns 2:30 falados, com folga para as pausas)**. Se uma cena estourar, corte a última frase da narração dela.

**Tom:** conversa de colega, frases curtas, sem jargão. Diga sempre "exemplo" quando o dado for de exemplo.

**Fio da história:** Boca a Boca = social media + influencer numa plataforma só. O menu tem seis telas — **Hoje, Reputação, Estúdio, Inteligência, Copiloto, Ajustes** — e o vídeo passa por elas nessa ordem de importância, sem abrir telas antigas (`/plano`, `/visibilidade` etc. só redirecionam).

---

## Checklist antes de gravar

- [ ] **Resetar a demo**: em Ajustes → Negócio, colar o token de admin e clicar em **Criar demo Bora Comer** (recria tudo do zero).
- [ ] **Token de admin no navegador**: confirmar que o campo "Token de administrador" está preenchido nesta aba, senão recriar demo e subir mídia falham.
- [ ] **Subir mídia real de comida** no Estúdio: pelo menos 6 fotos e 2 vídeos curtos de hambúrguer, batata e salão. Esperar a análise da Nina terminar (status "pronto").
- [ ] **Rodar um ciclo**: clicar em **Atualizar análise** e esperar o escritório ficar ocioso. Depois, conferir no **Hoje** que o Plano da semana tem ações.
- [ ] **Medir a visibilidade**: clicar em **Inteligência → Nas IAs → Medir agora** antes de gravar. Anotar os números reais e preencher os `[colchetes]` deste roteiro.
- [ ] **Página pública no ar**: abrir `/n/bora-comer` numa aba anônima e conferir que carrega (destaques, FAQ, avaliações). Se houver FAQ em rascunho, clicar em **Publicar FAQ** em Inteligência antes de gravar.
- [ ] **Testar a pergunta do copiloto** uma vez ("o que tão reclamando de mim?") e clicar em **Nova conversa** antes de gravar.
- [ ] **Não configurar `IG_USER_ID`/`IG_ACCESS_TOKEN`** no Convex. Assim a publicação e as métricas ficam simuladas e rotuladas, como o vídeo diz.
- [ ] **Conferir o orçamento do dia**: o ensaio gasta unidades. Se precisar, gravar num dia "limpo" ou subir `DAILY_BUDGET_UNITS` temporariamente.
- [ ] **Fechar as outras abas e apps**: o escritório 3D (Ajustes → Agentes) pesa, e notificações aparecem na gravação.
- [ ] Navegador em 1440×900, zoom 100%, modo claro, sem extensões visíveis. Microfone testado.

---

## Cenas

### 1 · 0:00–0:20 · A dor
**Tela:** **Hoje** com o Bora Comer carregado. Câmera lenta passando por "O que fazer agora" e pelos números de reputação (Google, iFood, Reclame Aqui, Instagram).

**Narração (≈45 palavras):**
> Em seis de cada dez pequenos negócios, uma pessoa só cuida de todo o digital. As avaliações chegam no Google, no iFood, no Reclame Aqui e no Instagram. E restaurante responde só uma em cada quatro. Não falta vontade. Falta tempo.

**Legendas:** "1 pessoa · 4 canais" → "Restaurantes respondem 24% das avaliações"

---

### 2 · 0:20–0:45 · Integrações → fila única (Reputação)
**Tela:** Abrir **Reputação**. Mostrar a lista unificada com o canal de cada avaliação e o selo "exemplo". Clicar numa reclamação de iFood ("batata murcha") e mostrar o rascunho de resposta da Lia. Clicar em **Aprovar**.

**Narração (≈60 palavras):**
> O Boca a Boca é um conector e orquestrador do trabalho digital de qualquer comércio local. Ele puxa tudo para uma fila única. Aqui, a Lia já leu cada avaliação, separou os temas e escreveu a resposta. Eu só aprovo. Este restaurante é fictício, então as avaliações são de exemplo. Com um negócio real, entram pela API do Google e por conectores autorizados.

**Legendas:** "Integrações → fila única → aprovação humana → ação" · selo "exemplo" destacado

---

### 3 · 0:45–1:15 · Diagnóstico + plano, tudo no Hoje
**Tela:** **Hoje** → cartão do diagnóstico do Davi. Clicar em **Por quê?** para mostrar as avaliações que viraram evidência. Rolar até o **Plano da semana**, na mesma tela (checklist imersivo, um cartão por vez). Num cartão, clicar em **Fazer por mim** e mostrar o agente trabalhando. Marcar uma ação como feita para ver a comemoração.

**Narração (≈65 palavras):**
> O Davi transforma reclamação em diagnóstico. As contas são feitas em código, não pela IA, e cada ação mostra a evidência. Se a reclamação é batata murcha, isso vira tarefa de cozinha, não de marketing. A Maya monta o plano da semana com prazo realista. Quando dá para delegar, eu clico em "Fazer por mim" e o agente faz.

**Legendas:** "Métricas calculadas em código" · "Evidência clicável" · "Fazer por mim"

---

### 4 · 1:15–1:45 · Copiloto em linguagem natural (melhor momento)
**Tela:** Abrir o **Copiloto**. Digitar devagar: **"o que tão reclamando de mim?"**. Dar zoom nos chips de ferramenta que aparecem (por exemplo `buscar_avaliacoes`, `resumo_avaliacoes`) e depois na resposta com números e o aviso de avaliações de exemplo. Em seguida, pedir **"aprova a resposta da batata"** e mostrar o **cartão de confirmação**, sem clicar ainda.

**Narração (≈70 palavras):**
> E se eu só quiser perguntar? O copiloto entende português de gente. Olha os chips: ele está consultando os dados de verdade do negócio, não inventando. A resposta vem com números, e ele avisa quando a avaliação é de exemplo. Quando eu peço para fazer alguma coisa, ele não faz sozinho. Aparece um cartão, e nada muda até eu confirmar.

**Legendas:** "Tool calling sobre os seus dados" · "Escrita só com a sua confirmação"

> Os nomes exatos dos chips dependem da pergunta. Grave o que aparecer, sem forçar.

---

### 5 · 1:45–2:15 · Estúdio: mídia real + editor + neuromarketing
**Tela:** **Estúdio** → biblioteca com as fotos reais que você subiu. Abrir um post da Nina e mostrar o roteiro e os **chips de princípio** (por exemplo, prova social ou ancoragem), com a explicação. Abrir o **editor de carrossel**, mexer num texto sobre a foto real e trocar o alinhamento. Mostrar a trava barrando uma oferta inventada (digitar "cupom 50% off" na legenda e ver o alerta).

**Narração (≈70 palavras):**
> No Estúdio, nada de comida feita por IA. A Nina assiste às fotos e vídeos reais da casa e monta o roteiro ou o carrossel. Cada escolha segue um princípio de neuromarketing, e ela mostra qual e por quê. Eu ajusto no editor. E se alguém inventar um cupom que não existe, a trava barra antes de publicar.

**Legendas:** "Só mídia real" · "Princípios de neuromarketing explicados" · "Trava anti-promessa"

---

### 6 · 2:15–2:45 · Inteligência: ser encontrado pelas IAs (o "uau")
**Tela:** **Inteligência → Nas IAs** com a medição já feita. Mostrar a taxa de menção do Bora Comer (**0%**) e a lista de **quem aparece no lugar**: hamburguerias reais de Curitiba citadas pelo Gemini. Abrir as **fontes citadas** e deixar as **Search Suggestions do Google** visíveis na tela. Clicar em **Gerar conteúdo-resposta** e, no cartão **Sua página para IA e Google**, abrir `/n/bora-comer` (a página que a plataforma publicou, com FAQ e dados estruturados).

**Narração (≈70 palavras):**
> Agora, a pergunta que quase ninguém faz: quando o cliente pergunta a uma IA onde comer, você aparece? A Vera pergunta ao Gemini com busca do Google, várias vezes. O Bora Comer aparece em zero por cento, e está certo, porque ele não existe. Mas olha quem aparece: [N] hamburguerias reais de Curitiba e as fontes que a IA usou. E a plataforma não só mede: ela escreve a resposta e publica a página que a IA lê.

**Legendas:** "Gemini + Google Search: [0 de N] respostas citam o Bora Comer" · "Quem aparece no seu lugar" · "A plataforma publica por você"

> Se a cota de busca tiver acabado, a tela mostra "memória do modelo". Nesse caso, diga isso na narração ou meça de novo antes de gravar.

---

### 7 · 2:45–3:00 · Fechamento
**Tela:** Voltar ao **Hoje**, no bloco **O que a plataforma fez sozinha** (trabalho poupado + agentes agora). Fechar com o logo e a URL.

**Narração (≈35 palavras):**
> Boca a Boca: social media e influencer numa plataforma só. Integrações, fila única, aprovação humana, ação. Gemini, tendências, clima e busca já são reais. Google, Instagram e iFood estão prontos, só falta a chave do dono. E tudo que é exemplo vem marcado.

**Legendas:** "Integrações → fila única → aprovação humana → ação" · "Real hoje: Gemini · Trends · Open-Meteo · Vera com busca · copiloto" · "Pronto com chave: Places · Apify · Instagram" · boca-a-boca-ten.vercel.app

---

## Notas de honestidade (não negociáveis)

- Nunca diga que as avaliações, os concorrentes ou os criadores da demo são reais. São **exemplo**.
- Nunca diga que o post "foi publicado no Instagram". Sem conta conectada, a publicação é **simulada**, e as métricas também.
- Os números da Vera precisam vir da medição real feita antes de gravar. Não reaproveite números de outro dia.
- Não abra o vídeo com GEO nem com Parcerias. O "uau" da Vera fica para o fim.
