\# Especificação de Produto e Arquitetura (SPEC.md)

\## Projeto: NutriCheck PWA — Acompanhamento Diário de Dieta



\### 1. Visão Geral e Arquitetura

\- \*\*Objetivo:\*\* Aplicativo web progressivo (PWA) mobile-first, 100% client-side (sem backend ou banco de dados externo), hospedado no GitHub Pages.

\- \*\*Stack:\*\* HTML5 semântico, CSS3 moderno (variáveis CSS, Flexbox/Grid, design responsivo mobile-first sem frameworks pesados) e JavaScript Vanilla (ES6+).

\- \*\*Dependência Externa (via CDN):\*\* `html2canvas` (para geração de print PNG da tabela de acompanhamento, com fallback gracioso caso o dispositivo esteja offline).

\- \*\*Persistência e Modelo de Dados (`localStorage`):\*\*

&#x20; - Todas as chaves de data devem usar estritamente o formato local `YYYY-MM-DD` (nunca `toISOString()`, evitando bugs de virada de dia por fuso horário UTC).

&#x20; - Estrutura isolada no navegador do paciente:

&#x20;   - `nutricheck\_profile`: `{ name, goal, waterGoalMl, startDate, nutritionistPhone, mealTimes, dietText, dietImageBase64 }`

&#x20;   - `nutricheck\_logs`: objeto indexado por `YYYY-MM-DD`, contendo:

&#x20;     - `meals`: `{ cafe: { status, note, isPlannedFreeMeal }, almoco: {...}, lanche: {...}, jantar: {...}, ceia: {...} }` onde `status` é `'A' | 'PM' | 'E' | 'NI'`.

&#x20;     - `waterMl`: número inteiro (`>= 0`).

&#x20;     - `exercise`: `'A' | 'PM' | 'E' | 'NI'`.

\- \*\*Requisitos PWA e Atualização:\*\*

&#x20; - `manifest.json` configurado com `display: "standalone"`, `orientation: "portrait"`, `start\_url: "./"`, `scope: "./"` e ícones funcionais (`icon-192.png` e `icon-512.png`, ou SVG validado).

&#x20; - `sw.js` (Service Worker) com estratégia \*\*Network-First com fallback para Cache\*\* (`CACHE\_NAME = 'nutricheck-v1'`) e caminhos estritamente relativos (`./`), garantindo funcionamento 100% offline e atualização automática quando novas versões forem enviadas ao GitHub Pages.



\---



\### 2. Fluxo Inicial (Onboarding), Parâmetros via URL e Configurações

\- \*\*Auto-preenchimento via URL (Link Personalizado da Nutricionista):\*\*

&#x20; - Ao carregar o app, verificar `window.location.search` para parâmetros opcionais:

&#x20;   - `?paciente=` (Nome do paciente)

&#x20;   - `?objetivo=` (Objetivo do mês)

&#x20;   - `?meta=` (Meta de água em ml, ex: `2500`)

&#x20;   - `?nutri=` (WhatsApp da nutricionista com DDD, ex: `81999999999`)

&#x20; - Se o perfil ainda não existir e houver parâmetros na URL, pré-preencher automaticamente os campos da tela de boas-vindas (permitindo apenas confirmar com 1 toque ou ajustar). Após salvar, limpar a query string da barra de endereço (`history.replaceState`) sem quebrar o `start\_url`.

\- \*\*Tela de Boas-Vindas (Primeiro Acesso):\*\* Exibida apenas se `nutricheck\_profile` não existir no `localStorage`.

&#x20; - \*\*Nome do Paciente:\*\* Campo obrigatório (ex: "Valéria Vanda").

&#x20; - \*\*Objetivo do Mês:\*\* Campo opcional (ex: "Reeducação alimentar").

&#x20; - \*\*Meta Diária de Água:\*\* Seletor rápido com padrão em `2000 ml (2L)`, opções pré-definidas (`1500 ml`, `2500 ml`, `3000 ml`) e opção para valor personalizado em ml.

&#x20; - \*\*WhatsApp da Nutricionista:\*\* Campo opcional (com máscara visual de telefone).

&#x20; - \*\*Data de Início (`startDate`):\*\* Registrada automaticamente como a data local atual do primeiro acesso (ex: dia 15 do mês vigente).

\- \*\*Tela/Modal de Configurações:\*\* Acessível pelo ícone de engrenagem no topo, permitindo editar:

&#x20; - Nome, Objetivo, Meta de Água e WhatsApp da Nutricionista.

&#x20; - \*\*Horários de Início das Refeições:\*\* O usuário define apenas o horário de início de cada refeição; o término é calculado automaticamente como 1 minuto antes do início da refeição seguinte, evitando lacunas ou sobreposições.

&#x20; - \*\*Backup Manual de Segurança:\*\* Botões para \*Exportar Dados (.json)\* e \*Restaurar Dados (.json)\* para casos de troca de aparelho.



\---



\### 3. Navegação Principal (Abas Inferiores Mobile-First)

Para manter a interface limpa e ergonômica com uma mão, o aplicativo utiliza uma barra de navegação inferior fixa com 3 abas principais:

1\. \*\*Hoje (Diário)\*\* — Registro das refeições, água e exercício (com navegação retroativa).

2\. \*\*Minha Dieta\*\* — Consulta rápida do plano alimentar (texto e/ou foto do cardápio).

3\. \*\*Relatório\*\* — Tabela dinâmica mensal, estatísticas e envio para a nutricionista.



\---



\### 4. Aba 1: Diário (`Hoje` + Registro Retroativo)



\#### A. Cabeçalho, Streak e Lembretes Inteligentes

\- Saudação com o nome do paciente e ícone de \*\*Configurações\*\* no canto superior direito.

\- \*\*Contador de Sequência (`Streak`):\*\* Badge discreto no cabeçalho (ex: `🔥 5 dias seguidos`) contabilizando dias consecutivos (até ontem ou hoje) em que o paciente registrou pelo menos \*\*3 hábitos\*\* (entre refeições, água > 0 ou exercício).

\- \*\*Alerta Inteligente de Dia Anterior Pendente:\*\* Ao abrir o app na data de hoje, se `ontem >= startDate` e \*\*nenhum\*\* hábito de ontem foi preenchido (todas as refeições `NI`, água `0` e exercício `NI`), exibir um card de aviso amigável no topo: \*"Você não registrou ontem (DD/MM). Preencher agora?"\* com botão direto que muda `selectedDate` para ontem.



\#### B. Seletor de Data Ativa (`selectedDate`) e Registro Retroativo

\- Inicia sempre na \*\*data local de hoje\*\*.

\- Possui setas `< Dia Anterior` e `Próximo Dia >` (além de toque na data para abrir um seletor de data).

\- \*\*Limites de navegação:\*\* Bloqueia datas futuras (amanhã em diante) e datas anteriores à `startDate` do paciente.

\- \*\*Indicador de Modo Retroativo:\*\* Quando `selectedDate` for diferente de hoje (ex: \*Ontem\*), exibir um banner destacado logo abaixo do seletor (ex: \*"Preenchendo dia anterior: Ontem (09/12)"\*) com botão de 1 toque \*\*"Voltar para Hoje"\*\*.

\- \*\*Atalho de Preenchimento Rápido:\*\* Botão discreto \*\*"Marcar dia todo como Segui 100%"\*\* (com confirmação simples) que marca as 5 refeições e o exercício como `A` e preenche a água até `waterGoalMl` na `selectedDate`, permitindo que pacientes ocupados registrem um dia inteiro perfeito em segundos e editem apenas exceções.



\#### C. Card Dinâmico da Refeição

\- \*\*Seleção Automática:\*\*

&#x20; - Quando `selectedDate === Hoje`: detecta a hora local (`new Date()`) e seleciona automaticamente a refeição vigente conforme os horários de início configurados (padrão: Café `06:00`, Almoço `11:00`, Lanche `14:30`, Jantar `18:00`, Ceia `21:00`). Se estiver entre `00:00` e `04:59`, mantém hoje selecionado, mas exibe um atalho discreto \*"Registrar na Ceia de ontem?"\*.

&#x20; - Quando `selectedDate < Hoje`: inicia selecionado na primeira refeição pendente (`NI`) daquele dia (ou no Café da Manhã se todas já estiverem preenchidas).

\- \*\*Seletor Rápido das 5 Refeições:\*\* Barra com pílulas clicáveis das 5 refeições do dia mostrando bolinhas coloridas de status.

\- \*\*Botões de Registro da Refeição (3 estados ativos):\*\*

&#x20; - 🟢 \*\*Segui 100%\*\* (Salvo como `A` — Acertou)

&#x20; - 🟡 \*\*Parcial / Adaptei\*\* (Salvo como `PM` — Pode Melhorar)

&#x20; - 🔴 \*\*Fugi da dieta\*\* (Salvo como `E` — Errou)

&#x20; - \*(Tocar novamente no botão já ativo desmarca e volta para `NI`).\*

\- \*\*Tag de Refeição Livre Planejada + Campo de Observação:\*\*

&#x20; - Quando o paciente selecionar \*\*Parcial (`PM`)\*\* ou \*\*Fugi da dieta (`E`)\*\*, exibir um toggle/chip opcional: \*\*`🍽️ Refeição Livre Planejada`\*\* (`isPlannedFreeMeal: true`), diferenciando no relatório o que foi combinado com a nutricionista do que foi um deslize não planejado.

&#x20; - Campo de texto de observação sempre disponível (com destaque automático ao selecionar `PM` ou `E`, placeholder: \*"Ex: Comi um doce após o almoço / Troquei arroz por purê"\*).



\#### D. Módulo Interativo de Água (Vinculado à `selectedDate`)

\- Ilustração SVG/CSS de uma \*\*garrafa ou copo enchendo suavemente\*\* conforme o consumo acumulado na data selecionada vs. meta configurada (ex: `1.200 ml / 2.000 ml — 60%`).

\- \*\*Botões de toque rápido:\*\* `+200 ml`, `+300 ml`, `+500 ml` e botão de correção `-200 ml` (mínimo `0 ml`).

\- \*\*Regra de Conversão Automática para a Tabela:\*\*

&#x20; - `>= 100% da meta` → 🟢 (`A`)

&#x20; - `50% a 99% da meta` → 🟡 (`PM`)

&#x20; - `1 ml até 49% da meta` → 🔴 (`E`)

&#x20; - `0 ml` → ⚪ (`NI`)



\#### E. Módulo de Exercício Físico (Vinculado à `selectedDate`)

\- Card rápido para \*\*Exercício (≥ 30 min)\*\* na data selecionada:

&#x20; - 🟢 \*\*Feito (≥ 30 min)\*\* (`A`)

&#x20; - 🟡 \*\*Parcial (< 30 min)\*\* (`PM`)

&#x20; - 🔴 \*\*Não fiz\*\* (`E`)



\---



\### 5. Aba 2: Minha Dieta (Consulta Rápida do Plano Alimentar)

\- Espaço dedicado para o paciente consultar o que deve comer antes de registrar na aba \*Hoje\*, sem sair do PWA:

&#x20; - \*\*Modo Texto:\*\* Área editável limpa onde o paciente (ou nutricionista) cola o plano alimentar organizado por refeição.

&#x20; - \*\*Modo Foto/Print do Cardápio:\*\* Botão para anexar uma imagem da dieta da galeria/câmera. A imagem deve ser \*\*comprimida via `<canvas>` em JavaScript\*\* (largura máxima `1000px`, JPEG qualidade `0.75`) antes de ser salva em Base64 no `localStorage`, evitando estourar o limite de 5MB do navegador. Permite zoom/visualização em tela cheia e botão para remover/trocar a foto.



\---



\### 6. Aba 3: Relatório e Painel de Acompanhamento



\#### A. Tabela Dinâmica do Mês

\- \*\*Navegação de Mês e Calendário Real:\*\*

&#x20; - Abre no \*\*mês e ano atuais\*\*, gerando dinamicamente de \*\*1 até o último dia real do mês\*\* (`new Date(year, month + 1, 0).getDate()` -> 28, 29, 30 ou 31 dias), com setas para consultar meses anteriores caso existam registros.

&#x20; - Dias anteriores à `startDate` do paciente no mês de início exibem traço neutro (`-`) para não distorcer a taxa de adesão.

&#x20; - A coluna do dia atual recebe destaque visual.

\- \*\*Linhas da Tabela (7 hábitos fixos):\*\*

&#x20; 1. Café da Manhã

&#x20; 2. Almoço

&#x20; 3. Lanche da Tarde

&#x20; 4. Jantar

&#x20; 5. Ceia

&#x20; 6. Ingestão de Água (meta configurada)

&#x20; 7. Exercícios (≥ 30 min)

\- \*\*Visualização e Interatividade:\*\*

&#x20; - Células exibem a cor correspondente (\*\*Verde\*\*, \*\*Amarelo\*\*, \*\*Vermelho\*\*, \*\*Cinza\*\*) junto com a sigla clínica (`A`, `PM`, `E`, `NI`). Células com `isPlannedFreeMeal === true` exibem um pequeno indicador (ex: `PM\*`).

&#x20; - Tocar em qualquer célula abre um modal/card rápido com os detalhes daquele dia/hábito (observação anotada e indicador se foi \*Refeição Livre Planejada\*) e um botão \*\*"Editar este dia"\*\* que leva diretamente para aquela data na Aba 1.

\- \*\*Resumo Estatístico no Topo:\*\*

&#x20; - Exibe a % de acertos (`A`) calculada apenas sobre os dias ativos (da `startDate` até hoje) e o total de dias registrados.



\#### B. Compartilhamento para a Nutricionista (WhatsApp + CSV)

\- \*\*Seletor de Período:\*\* `Hoje` | `Últimos 7 dias` (cruzando corretamente para o mês anterior se necessário) | `Mês atual completo`.

\- \*\*Botão Principal — Enviar Print + Resumo no WhatsApp:\*\*

&#x20; 1. \*\*Card de Exportação Oculto (`html2canvas`):\*\* Renderiza uma imagem PNG de alta nitidez (cabeçalho com \*Paciente\*, \*Objetivo\*, \*Período\* e \*Meta de Água\*; tabela colorida com siglas `A/PM/E/NI` e marcador `\*` para refeição livre planejada — no caso do mês completo, dividindo em duas faixas quinzenais empilhadas: Dias 1–15 e Dias 16–31 para legibilidade total no celular — e legenda no rodapé).

&#x20; 2. \*\*Texto Resumo Formatado:\*\* Contém nome do paciente, período, % de adesão, streak atual, resumo de água/exercícios e a lista cronológica das observações/escapes registrados no período (destacando quando foi `\[Refeição Livre Planejada]`).

&#x20; 3. \*\*Disparo Inteligente:\*\*

&#x20;    - Sanitizar o telefone salvo removendo `\\D` e prefixando `55` apenas se tiver 10 ou 11 dígitos.

&#x20;    - Se `navigator.share` suportar arquivos: envia PNG + texto resumo na gaveta nativa do celular e copia o resumo para o clipboard como garantia (exibindo toast \*"Resumo copiado para colar na legenda, se necessário"\*).

&#x20;    - Fallback (Desktop ou navegador sem `share` de arquivo): baixa a imagem PNG automaticamente e abre `https://wa.me/\[NUMERO\_SANITIZADO]?text=\[RESUMO\_ENCODED]` (se houver número cadastrado) ou `https://api.whatsapp.com/send?text=\[RESUMO\_ENCODED]` (abrindo a lista de contatos quando vazio).

\- \*\*Botão Secundário — Baixar Planilha Compatível (.csv):\*\*

&#x20; - Exporta um arquivo `.csv` (UTF-8 com BOM `\\uFEFF` para abrir com acentos perfeitos no Excel) seguindo exatamente o layout clínico original da nutricionista: cabeçalho com Paciente, Objetivo, Data e Legenda (`A=Acertou | E=Errou | PM=Pode Melhorar | NI=Não Informou`), linha de cabeçalho `HÁBITOS / DIAS, 1, 2, ..., 30/31` e as 7 linhas preenchidas com `A`, `PM`, `E` ou `NI`.

