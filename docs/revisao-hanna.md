# Revisão de UI/UX da Hanna (tela Hoje) e passada de clareza

Fonte: PDF "Boca a Boca: redesenho da tela Hoje" (17 páginas, 29/11). É uma revisão feita por uma IA sem contexto do projeto, a pedido da Hanna. O PDF não marca quais sugestões ela aprovou. Regra usada: aplicar quando o nome novo é mais simples para o dono leigo e não colide com outro nome do app; manter o original quando ele já é claro ou quando a troca criaria confusão; adaptar quando a ideia é boa mas pede uma estrutura que não existe.

Só mudam rótulos e textos. Rotas, `?aba=`, chaves (`SectionKey`) e redirecionamentos antigos ficam iguais: links salvos, e-mails e o bot continuam funcionando.

## Decisões

| # | Sugestão | Antes | Depois | Decisão | Motivo |
|---|---|---|---|---|---|
| 1 | Menu: Reputação vira Avaliações | Reputação | Avaliações | aplicar | "Avaliações" é a palavra que o dono usa; "reputação" é abstrato. |
| 2 | Menu: Estúdio vira Posts | Estúdio | Posts | aplicar | Diz o que se faz ali. "Estúdio" soa como lugar de gravação. |
| 3 | Menu: Inteligência vira Oportunidades | Inteligência | Oportunidades | aplicar | "Inteligência" é jargão de consultoria; a tela mostra ideias para atrair clientes. |
| 4 | Menu: Copiloto vira Assistente | Copiloto | Assistente | aplicar | "Assistente" é a palavra comum para um chat que ajuda. |
| 5 | Aba de Ajustes: Agentes vira "Assistentes de IA" | Agentes | Agentes de IA | adaptar | "Assistentes de IA" colide com o menu "Assistente" (o chat). "Agentes de IA" mantém o nome usado no resto do app e explica que são IAs. |
| 6 | Aba de Ajustes: Negócio vira Meu negócio | Negócio | Meu negócio | aplicar | Mais pessoal e claro. |
| 7 | Nova aba Conexões em Ajustes | Conexões dentro de Negócio | sem mudança | manter | Seria estrutura nova (separar a página). Fica como pendência. |
| 8 | Abas de Oportunidades: Resumo, Presença nas IAs, Concorrentes, Assuntos em alta | Oportunidades, Nas IAs, Concorrentes, Tendências | Resumo, Presença nas IAs, Concorrentes, Assuntos em alta | aplicar | "Resumo" evita repetir o nome da seção; "Assuntos em alta" é mais simples que "Tendências"; "Presença nas IAs" se explica sozinho. |
| 9 | Abas de Posts: Para revisar, Parcerias, Personagem | Conteúdo, Parcerias, Personagem | Seus posts, Parcerias, Personagem | adaptar | A primeira aba tem fila, calendário e biblioteca, não só o que revisar. "Seus posts" cobre tudo. |
| 10 | Abas internas de Posts: Esperando você, Agenda, Fotos e vídeos | Fila, Calendário, Biblioteca | Esperando você, Agenda, Fotos e vídeos | aplicar | Fala o que tem dentro, sem termo de sistema. |
| 11 | Hoje: "O que fazer agora" vira "Precisa de você agora", em lista numerada com um botão por linha | 3 cartões (plano, respostas, posts) | lista numerada só com o que espera o dono, cada linha com verbo de ação | aplicar | Uma ação por linha, com o motivo em uma frase. O plano já tem seção própria logo abaixo. |
| 12 | Hoje: linha de topo com data e número de pendências | subtítulo fixo | "Domingo, 29/11 · 3 pendências esperando você" | aplicar | O dono vê na hora se tem algo para fazer. |
| 13 | Botão "Atualizar análise" vira "Atualizar dados" | Atualizar análise | Atualizar dados | aplicar | "Análise" é vago; o botão busca avaliações, concorrentes e assuntos novos. |
| 14 | Hoje: "Seus números" vira "Como você está", com 4 cartões | 6 cartões | 4 cartões (nota geral, nota no app principal, respostas, cliques no WhatsApp) e uma linha sobre o Instagram | aplicar | Menos números, os que importam. O Instagram conectado continua com o próprio cartão. |
| 15 | "Score de reputação" vira "Nota geral do negócio" | Score de reputação | Nota geral do negócio | aplicar | "Score" é jargão. |
| 16 | "Sua nota no iFood" vira "Nota no iFood" | Sua nota no iFood | Sua nota no iFood | manter | O original já é claro e mais próximo ("sua"). |
| 17 | Cartão "Clientes satisfeitos" sai do Hoje | Clientes satisfeitos | (fora do Hoje) | aplicar | O PDF tira; o dado segue na tela Avaliações. |
| 18 | "Para surfar agora" vira "Ideias para aproveitar agora" | Para surfar agora | Ideias para aproveitar agora | aplicar | Gíria de marketing; o novo diz o que é. |
| 19 | "O que pesa no seu negócio" | igual | igual | manter | Já estava claro; o PDF mantém. |
| 20 | "O que a plataforma fez sozinha" vira "O que foi feito automaticamente" | O que a plataforma fez sozinha | O que a plataforma fez sozinha | manter | Voz ativa e mais concreta que "automaticamente". |
| 21 | Atividade dos agentes com a função antes do nome: "Respostas (Lia)" | Lia · Escuta | Avaliações (Lia), Assuntos em alta (Radar), Posts (Nina)... | aplicar | O dono entende a função sem decorar nomes. |
| 22 | Funções dos agentes: Coordenação, Avaliações, Concorrentes, Diagnóstico, Assuntos em alta, Presença nas IAs, Posts | Gerente geral, Escuta, Mercado, Diagnóstico, Tendências, Visibilidade, Estúdio | as do PDF | aplicar | Batem com os nomes novos do menu. |
| 23 | Plano da semana como um cartão "Próxima ação" com "Por quê" e passo a passo | quadro do plano | quadro do plano, textos revisados | manter | O quadro atual já mostra a próxima ação, o motivo e o passo a passo; refazer o componente arrisca quebrar marcar como feita. |
| 24 | Cartão "Resumo por e-mail" no fim do Hoje com "Enviar agora" | resumo semanal fica no plano | sem mudança | manter | Botão novo pediria função nova no servidor. Fica como pendência. |
| 25 | Subtítulos de uma linha em cada tela | subtítulos longos | uma frase curta por tela (ex.: Avaliações: "Veja e responda o que os clientes dizem sobre você.") | aplicar | Explica a tela em uma linha, como pedido. |
| 26 | Ajustes: "O que pode ser feito sem perguntar" (autonomia) | ver tela | título do PDF | aplicar | Diz em palavras simples o que o interruptor faz. |
| 27 | Avaliações: abas Para responder, Elogios, Todas | ver tela | sem mudança de estrutura | manter | A tela já tem filtros equivalentes; mudar a estrutura fica fora do prazo. |
| 28 | Oportunidades: "Ser encontrado no Google e nas IAs" no lugar de GEO/visibilidade | Visibilidade nas IAs | Presença nas IAs / aparecer nas respostas das IAs | aplicar | Tira o jargão. |

## Passada de clareza

(preenchido ao final)
