# Pregão — Bolsa em tempo real

Painel para acompanhar **ações dos EUA, da B3 e criptomoedas**, com preço ao vivo, carteira, alertas e gráficos.
Feito em HTML, CSS e JavaScript puro, sem nada pra instalar. Também pode ser **instalado como app** no celular ou no PC.

### ▶ Acesse: **<https://rafael26042007-max.github.io/pregao/>**

> O projeto se chamava `bolsa-tempo-real`. O endereço antigo (`…/bolsa-tempo-real/`) **não funciona mais**: quem instalou o app por ele precisa instalar de novo pelo link acima (e importar o backup).

![Lista com resumo da carteira](docs/preview-carteira.png)

---

## Sumário
- [Começar a usar](#começar-a-usar)
- [Funcionalidades](#funcionalidades)
- [De onde vêm os dados](#de-onde-vêm-os-dados)
- [Configurações](#configurações)
- [Rodar e publicar o código](#rodar-e-publicar-o-código)
- [Lançar uma versão nova](#lançar-uma-versão-nova)
- [Testes automáticos](#testes-automáticos)
- [Estrutura do código](#estrutura-do-código)
- [Limitações conhecidas](#limitações-conhecidas)
- [Histórico de versões](#histórico-de-versões)
- [Créditos](#créditos)

---

## Começar a usar

Abra o link acima. Na primeira vez aparece o **guia de primeiros passos**, com três caminhos:

![Guia de primeiros passos](docs/preview-guia.png)

| Opção | Pra quem é |
|---|---|
| **Configurar agora (2 min)** | Quem quer tudo funcionando. O guia explica o que é uma chave de API, mostra **onde clicar** em cada site e **testa a chave** antes de seguir. |
| **Só quero dar uma olhada** | Quem quer testar sem criar conta: é o **modo demonstração**, sem chave nenhuma. Funcionam cripto e as ações de teste da B3 (PETR4, VALE3, MGLU3, ITUB4). |
| **Já uso o Pregão em outro aparelho** | Quem já configurou em outro lugar: importa o **backup** e traz tudo. |

### As chaves de API (todas grátis, sem cartão)
| Serviço | Obrigatória? | Pra que serve | Criar conta | Já tem conta? A chave fica em… |
|---|---|---|---|---|
| **Finnhub** | Sim | Preço ao vivo de EUA e cripto, busca, notícias, indicadores | <https://finnhub.io/register> | <https://finnhub.io/dashboard> → **API Key** |
| **brapi** | Não | Todas as ações da B3 (sem ela, só as 4 de teste) | <https://brapi.dev/dashboard> | <https://brapi.dev/dashboard> → **Chaves de API** |
| **Twelve Data** | Não | Gráficos com o mercado fechado (último pregão, 1 e 3 meses) | <https://twelvedata.com/register> | <https://twelvedata.com/account/api-keys> → **Reveal** |

> As chaves ficam salvas **só no navegador de quem usa**, separadas por navegador e por endereço do site. Quem abre o seu link não vê as suas chaves. Pra usar em outro navegador ou no celular, use o **backup** (veja [Configurações](#configurações)).

### Baixar o app (celular e PC)
Clique em **⤓ Baixar app** no topo. No celular, é o ícone ⤓ ao lado do ☀.
- **Android (Chrome) e PC (Chrome/Edge):** instala com um clique.
- **iPhone, Samsung Internet, Firefox:** esses navegadores não instalam com um clique, então o botão mostra o **passo a passo do seu aparelho** (no iPhone: *Compartilhar → Adicionar à Tela de Início*).
- **No computador**, a janela também mostra um **QR code**: aponte a câmera do celular e o Pregão abre lá.

É grátis e não passa por loja (não precisa de Play Store).

O app instalado se atualiza sozinho: cada mudança publicada aparece na próxima vez que você abre o app. Às vezes precisa abrir duas vezes.

---

## Funcionalidades

### Acompanhar preços
- **Cards** com preço, variação do dia e mini-gráfico. O preço **pisca** verde ou vermelho a cada negócio.
- **Selo de status** em cada ativo:

  | Selo | Significado |
  |---|---|
  | **AO VIVO** | Preço do momento (EUA e cripto). |
  | **B3 · ~30 MIN** | Ação brasileira, com ~30 min de atraso (limite da fonte grátis). |
  | **FECHADO** | A bolsa americana não está funcionando agora. |
  | **A CADA 15 S** | Sem conexão ao vivo (ela caiu, ou é o modo demonstração): o app atualiza a cada 15 s. |
  | **AGUARDANDO** | Esperando liberar os dados. O motivo aparece embaixo. |
  | **SEM CHAVE** | Esse ativo precisa da chave da Finnhub (ações dos EUA no modo demonstração). |
  | **ERRO** | Não deu pra buscar (código inexistente, ação fora do plano grátis…). O motivo aparece embaixo. |

- **Status da bolsa americana** no topo: aberta, pré-mercado, after-market, fechada ou feriado.
- **Seletor de moeda**: converte todos os preços para R$, US$, €, £, ¥ e outras pelo câmbio do dia. No celular, ele fica em ⚙ → Aparência.

### Buscar e ver antes de adicionar
- A **busca** encontra empresas dos EUA, da B3 e criptos pelo nome ou código, e já mostra **preço e variação** de cada resultado.
- **Clicar no resultado** abre o painel em modo **prévia** pra você ver tudo antes de decidir. O **+ Adicionar** coloca na lista.

### Painel de detalhes
![Painel com carteira, alertas, indicadores e notícias](docs/preview-painel.png)

- **Gráfico 1D / 1M / 3M** com mira e tooltip. No 1D, a linha tracejada é o fechamento anterior.
- Abertura, máxima, mínima, fechamento anterior, valor de mercado e volume.
- **Minha posição**: quantidade e preço médio. Mostra valor atual, investido, resultado total e do dia.
- **Alertas de preço** (veja abaixo).
- **Indicadores**: faixa de 52 semanas, P/L, lucro por ação, dividend yield e beta.
- **Notícias** dos últimos 7 dias (EUA e cripto), cada uma com o link *em português* pelo Google Tradutor.
- Dados da empresa: setor, bolsa, país, IPO e site.

### Minha carteira
- Registre quantas ações você tem e o preço médio no painel de cada ativo.
- O **resumo no topo da lista** soma tudo (EUA + B3 + cripto) na mesma moeda: **valor atual, resultado de hoje e resultado total**.
- Cada card mostra a sua quantidade e o lucro ou prejuízo.

### Alertas de preço
- 4 tipos: **preço acima de**, **preço abaixo de**, **alta do dia ≥ X%** e **queda do dia ≥ X%**.
- Quando dispara: aviso na tela, **notificação do sistema** (se você permitir), **som** e o título da aba pisca.
- Cada alerta dispara uma vez. Depois dá pra **reativar**. O sino 🔔 no card mostra os alertas ativos.

### Organizar a lista
- **Filtro**: Todos, EUA, B3, Cripto ou Na carteira.
- **Ordem**: a sua (**arrastando os cards**), maior alta, maior queda, nome ou maior posição.

### Outros
- **Tema claro, escuro ou do sistema** (botão ☀/☾ no topo ou em Configurações).
- **App instalável (PWA)**: botão **Baixar app**, ícone na tela inicial, abre sem a barra do navegador e até abre sem internet (os preços voltam quando a conexão volta).
- **Modo aplicativo**: no app instalado, bloqueia F12, Ctrl+Shift+I, Ctrl+U e o botão direito. Desligue em ⚙ → Aparência quando for programar. Não é segurança: o DevTools ainda abre pelo menu ⋮ do navegador.
- **Moedas de outros países**: pesquise **euro**, **iene**, **libra**, **peso argentino**, **ouro**… (cerca de 160 moedas e 4 metais) e adicione à lista como uma ação. A cotação oficial vem de bancos centrais pela **Frankfurter v2** (grátis, sem chave), com gráficos de 1M e 3M. Com a chave da Twelve Data, os pares principais atualizam a cada 5 min e ganham o gráfico do dia. A moeda segue o seletor do topo (EUR/BRL, EUR/USD…). Filtro **Moedas** e, no painel, **outras moedas** ao lado.
- **Banco de dados (SQLite)**: cada preço que chega vira uma linha numa tabela SQLite **deste aparelho** (sem servidor), no máximo 1 por minuto por ativo, guardada por 30 dias. O painel da ação mostra a **mínima e a máxima dos últimos 7 dias**. Em ⚙ → Dados e backup dá para ver o tamanho, **baixar o arquivo `.sqlite`** (abre no DB Browser for SQLite) ou apagar o histórico. Todas as consultas usam parâmetros `?`, a proteção contra SQL injection.
- **Passar para outro aparelho por QR code**: ⚙ → Dados e backup → **Mostrar QR code**. No outro aparelho, aponte a câmera normal do celular ou use **Ler QR code** (também no guia de primeiros passos). Se o aparelho não tem câmera (PC sem webcam), o Pregão percebe antes e ensina o caminho pelo **Enviar link**. Leva lista, carteira, alertas, preferências e, se marcado, as chaves, e o aparelho novo pula a configuração. Os dados vão depois do `#` no link (não passam pelo servidor), o código vale 10 minutos e o aparelho novo sempre pede confirmação, mostrando o que entra e o que sai. Se ele já tiver os mesmos dados, só avisa e não muda nada.
- **Privacidade**: o Pregão não usa cookies nem rastreamento. Quem ainda não configurou a própria chave (visitante ou modo demonstração) vê um aviso dizendo isso **a cada visita**; quem já configurou vê uma vez só. Em ⚙ → **Privacidade** dá para ver o que fica guardado no aparelho, para onde vão os pedidos e **apagar os dados deste aparelho** (útil em computador compartilhado).
- **Feedback**: ⚙ → **Feedback** (ou "Enviar feedback" no rodapé). A pessoa escolhe Ideia, Problema ou Elogio, escreve e envia. A mensagem vai para o formulário **"Feedback do Pregão"** (Google Forms) e cai na planilha **"Feedback do Pregão (respostas)"** no Google Drive do Rafael: privado, sem conta, e funciona sem internet (envia depois). Quem preferir pode abrir uma **issue no GitHub** já preenchida (etiqueta `feedback`). Chaves, carteira e lista nunca vão junto.
- **Novidades a cada versão**: quando sai uma atualização, aparece o aviso **"Nova versão pronta · Atualizar"** e, depois, uma janela com o que mudou (só o que importa pra quem usa). O histórico fica em ⚙ → Sobre → **Ver novidades**.
- **Várias abas** abertas não brigam pela conexão: só uma conecta e repassa os preços para as outras.
- Lista, carteira, alertas e preferências ficam **salvos no navegador**.

---

## De onde vêm os dados

| Fonte | Usada para | Atualização | Limite grátis |
|---|---|---|---|
| **Finnhub** | Preço de EUA e cripto, busca, notícias, indicadores | **Tempo real** (WebSocket) | 60 pedidos/min · 1 conexão ao vivo por chave · 50 ativos ao vivo |
| **brapi** | Ações da B3 (cotação, gráfico, indicadores) | ~30 min de atraso | Cota mensal + limite de chamadas simultâneas |
| **Twelve Data** | Gráficos históricos de EUA e cripto | Ao abrir o gráfico | 8 pedidos/min · 800/dia |
| **open.er-api / Frankfurter** | Câmbio da conversão (1x por dia) e moedas de outros países (Frankfurter v2: ~160 moedas + metais, histórico de anos) | 1x por dia útil | Sem chave |
| **Binance** | Variação de 24h das criptos e preço no modo demonstração | A cada 1 min (15 s na demonstração) | Sem chave |

**Por que a B3 não é em tempo real?** A B3 cobra pela licença dos dados ao vivo. Nenhuma fonte gratuita entrega isso, e o app mostra o selo de atraso em vez de fingir que é ao vivo.

**Como o app economiza as APIs:** a brapi tem uma **fila única** (1 pedido por vez, pausa automática ao receber 429), a Twelve Data tem uma fila de 8 pedidos/min, e os gráficos e as últimas cotações ficam **salvos no navegador**, então recarregar a página não gasta nada.

---

## Configurações

![Configurações](docs/preview-configuracoes.png)

| Aba | O que tem |
|---|---|
| **Chaves de API** | Mostrar/ocultar e **testar** cada chave · links **criar conta** e **ver minha chave** · atalho **Importar backup** (enquanto não há chave) · **Abrir o guia passo a passo**. |
| **Aparência** | Tema, moeda, layout compacto, mini-gráficos, piscar preço, atalhos da busca e modo aplicativo. |
| **Atualização** | Status da conexão ao vivo, reconectar, intervalo da B3 (1 a 10 min) e uso das APIs. |
| **Alertas** | Som (com teste), notificações do sistema (permitir e testar) e lista de todos os alertas. |
| **Dados e backup** | **Exportar backup** (com ou sem as chaves) · **Importar backup** (substitui os dados atuais) · limpar cache · apagar tudo. |
| **Sobre** | Versão, fontes de dados e atalhos de teclado. |
| **Créditos** | Quem fez, fontes de dados, fontes tipográficas e hospedagem (também abre pelo link **Créditos** no rodapé). |

**Atalhos:** `/` vai pra busca · `↑ ↓ Enter` navegam nos resultados · `Esc` fecha painel e janelas.

> O arquivo de backup **com as chaves** dá acesso às suas contas nos serviços. Guarde com cuidado e **não suba pro GitHub**.

---

## Rodar e publicar o código

### No PC
Baixe o código:
```bash
git clone https://github.com/rafael26042007-max/pregao.git
```
Se você já tinha a pasta antiga (`bolsa-tempo-real`), ela continua funcionando: o GitHub redireciona o `git pull`/`git push`. Para deixar o endereço certinho, rode dentro dela:
```bash
git remote set-url origin https://github.com/rafael26042007-max/pregao.git
```

- **Mais simples:** abra o `index.html` com dois cliques. Tudo funciona, menos instalar como app (precisa de `http(s)`).
- **Pelo IntelliJ / WebStorm** (`localhost:63342`): funciona. Se aparecer **404** no `manifest.json` ou no service worker, vá em *Settings → Build, Execution, Deployment → Debugger* e marque **Allow unsigned requests**. O servidor embutido recusa pedidos "não assinados" pelo token `_ijt` da URL.
- Os dados ficam separados por endereço: o Pregão do `localhost` e o do `github.io` têm chaves e listas diferentes. Use o backup pra levar de um pro outro.

### Publicar no GitHub Pages
1. No repositório: **Settings → Pages**. Se o GitHub estiver traduzido: **Configurações → Páginas**.
2. Em **Build and deployment → Source** ("Fonte"), escolha **GitHub Actions**.
3. Pronto: a cada `git push` na `main`, o arquivo `.github/workflows/publicar.yml` **roda os testes primeiro** e só publica se todos passarem. A aba **Actions** mostra o andamento ("Testar e publicar"). Em 1 a 3 minutos o site está atualizado.

> Se o *Source* estiver em *Deploy from a branch*, o site ainda é publicado, mas **sem esperar os testes**: um erro poderia ir direto pro ar.

**Não preencha** o campo *Custom domain* ("Domínio personalizado"): ele é só pra quem comprou um domínio próprio, e colar o link do github.io ali gera um aviso de erro.

Se um teste falhar, o site **continua na versão anterior** e o GitHub manda um e-mail avisando. Veja o erro em **Actions** → a execução com ❌.

**Renomear o repositório** muda o endereço do site (`…github.io/NOME-NOVO/`) e o antigo para de funcionar. Os dados salvos ficam no endereço antigo, então use o backup.

---

## Lançar uma versão nova

1. Faça as mudanças no código.
2. Escolha o número da versão:

   | Tipo de mudança | Como numera | Exemplo |
   |---|---|---|
   | **Novidade importante** | sobe o primeiro número | `3.0` → `4.0` |
   | **Só correção de bugs** | ganha um terceiro número, a partir de 100 | `4.0` → `4.0.100` → `4.0.101` |

3. Em `js/novidades.js`, adicione a versão **no topo** do `CHANGELOG`, com o que mudou **para quem usa** (sem termos técnicos).
4. Em `sw.js`, troque `CACHE` para `"pregao-v"` + a mesma versão (ex.: `pregao-v4.0.100`).
5. `git push`.

O resto é automático:
```
git push → testes no GitHub → passaram? → site publicado (1–3 min)
                                  ↓ não
                       site continua na versão anterior + e-mail avisando
```
Quem estiver com o app aberto vê **"Nova versão do Pregão pronta · Atualizar"**. Quem abrir depois vê a janela **"O que há de novo"**, só com as mudanças desde a última visita. Pessoas novas não veem essa janela (o guia de primeiros passos já apresenta tudo).

> **Uma vez só:** em *Settings → Pages → Build and deployment → Source*, escolha **GitHub Actions**. Sem isso, o GitHub continua publicando direto da branch, sem esperar os testes.

---

## Testes automáticos

Os testes ficam em `tests/` e usam [Playwright](https://playwright.dev). Eles abrem o Pregão num navegador de verdade, com **dublês das APIs** (`tests/dubles.js`), então não precisam de internet nem de chaves.

| O que é testado | |
|---|---|
| Abre sem erros, preço ao vivo, busca com prévia, moeda, alerta, carteira | o básico do usuário |
| brapi nunca recebe 2 pedidos ao mesmo tempo · Finnhub fica abaixo de 60/min com 15 ações | limites das APIs |
| Links `javascript:` vindos das APIs são bloqueados | segurança |
| Guia sem chave, importar backup sem apagar chaves, janela de novidades | primeiros passos |
| Versão do `sw.js` = versão do `CHANGELOG` · todos os scripts no cache do app | não esquecer na hora de lançar |
| Celular de 360 px sem nada sobrando para os lados | tela |

Rodar no PC:
```bash
npm install
npx playwright install chromium
npm test            # ou: npm run test:ui  (abre uma janela para ver cada teste rodando)
```

No GitHub, eles rodam sozinhos a cada `git push` (`.github/workflows/publicar.yml`).

---

## Estrutura do código

```
index.html            → estrutura da página
style.css             → visual (temas escuro e claro), em blocos numerados
app.js                → núcleo do app, em blocos comentados:
                        1 config · 2 estado · 2.1 ganchos · 3 utilitários
                        4 APIs (4.1 EUA · 4.2 B3 · 4.3 cripto · 4.4 histórico)
                        5 tempo real (WebSocket) · 6 renderização · 7 painel
                        8 lista · 9 busca · 10 mercado e câmbio · 11 timers
                        12 configurações · 13 inicialização
js/alertas.js         → alertas de preço
js/carteira.js        → minha carteira e resumo
js/lista.js           → filtrar, ordenar e arrastar
js/noticias.js        → indicadores e notícias do painel
js/tema-pwa.js        → tema claro/escuro, baixar/instalar o app e modo aplicativo
js/vendor/qrcode.js   → biblioteca de QR code (qrcode-generator, MIT). MODIFICADA no Pregão: procure "ALTERADO no Pregão" e refaça a troca ao atualizar
js/configuracoes.js   → janela de configurações com abas
js/boas-vindas.js     → guia de primeiros passos e modo demonstração
js/novidades.js       → histórico de versões (CHANGELOG) e janela "O que há de novo"
js/feedback.js        → aba Feedback: envia pro Google Forms (fila sem internet) ou abre issue no GitHub
.github/ISSUE_TEMPLATE/feedback.md → modelo que põe a etiqueta "feedback" nas issues do app
js/moedas.js          → moedas de outros países (Frankfurter v2 sem chave + Twelve Data opcional)
js/banco.js           → banco SQLite no navegador: guarda os preços (30 dias), mínima/máxima de 7 dias
js/vendor/sql-wasm.*  → sql.js (SQLite em WebAssembly, MIT)
js/transferir.js      → QR code para passar lista, carteira, alertas e chaves para outro aparelho
js/vendor/jsqr.js     → leitor de QR code (jsQR 1.4.0, Apache-2.0), compactado; carregado só quando a câmera abre
js/privacidade.js     → aviso de privacidade (a cada visita para quem não tem chave) e aba Privacidade (apagar dados do aparelho)
js/seletor.js         → no celular, abre as opções dos <select> numa gaveta com as cores do tema
sw.js                 → service worker (app instalável / abre sem internet)
sitemap.xml           → mapa do site para o Google
manifest.json         → nome, cores e ícones do app
icons/                → ícones do app e og-image.png (prévia do link nas redes sociais)
docs/                 → imagens deste README
tests/                → testes automáticos (Playwright) e dublês das APIs
.github/workflows/    → testar e publicar a cada git push
package.json          → só para os testes (o site não precisa de npm)
```

### Como os recursos se ligam ao núcleo (ganchos)
Os arquivos da pasta `js/` não mexem no `app.js`. Eles se **inscrevem em eventos** com `on(nome, função)`, e o `app.js` avisa com `emit(nome, ...)`:

| Gancho | Quando acontece |
|---|---|
| `init` | O app terminou de iniciar |
| `price(símbolo)` | O preço de um ativo mudou |
| `cardCreated(símbolo, elemento)` / `card(símbolo, refs, dados)` | Card criado / atualizado |
| `detailOpen(símbolo)` / `detail(símbolo, dados)` / `detailClose(símbolo)` | Painel de detalhes |
| `listChanged` | Ativo adicionado ou removido |
| `needKey` | O app abriu sem a chave da Finnhub (o guia usa isso) |
| `keysChanged` | As chaves foram salvas |

> Recurso novo? Também adicione o arquivo na lista do `sw.js`. Se esquecer, o teste automático avisa.

Pra criar um recurso novo, basta um arquivo em `js/` que use esses ganchos, mais um `<script>` no `index.html` e o nome do arquivo na lista do `sw.js` (aumentando o número do `CACHE`).

### Dados salvos no navegador (localStorage)
| Chave | O que guarda |
|---|---|
| `pregao.config` | Chaves de API |
| `pregao.watchlist` | Lista de ativos (e a ordem) |
| `pregao.portfolio` | Carteira |
| `pregao.alerts` | Alertas |
| `pregao.prefs` | Preferências das Configurações |
| `pregao.listview` | Filtro e ordenação da lista |
| `pregao.theme` / `pregao.currency` | Tema e moeda |
| `pregao.demo` | Escolheu o modo demonstração |
| `pregao.privacyOk` | quem tem chave já fechou o aviso de privacidade (sem chave, o aviso volta a cada visita) |
| `pregao.seenVersion` | Última versão cujas novidades a pessoa viu |
| `pregao.hist` / `pregao.b3cache` | Cache de gráficos e últimas cotações da B3 |

---

## Limitações conhecidas

- **B3 com atraso de ~30 min** no plano grátis da brapi. O gráfico do dia (1D) da B3 só funciona nas ações de teste (PETR4, VALE3, MGLU3, ITUB4). As outras mostram 1M/3M.
- Sem a chave da Twelve Data, o gráfico 1D das ações dos EUA se forma só com os negócios ao vivo. Com o mercado fechado, ele fica vazio.
- **1 conexão ao vivo por chave da Finnhub:** com o Pregão aberto no PC e no celular com a mesma chave, um deles fica em "A CADA 15 S". Várias abas no mesmo navegador funcionam normalmente.
- **Listas grandes de ações dos EUA** atualizam mais devagar fora da conexão ao vivo: o plano grátis da Finnhub permite 60 pedidos por minuto, e o Pregão usa no máximo 55 pra nunca ser bloqueado.
- Ações de outras bolsas (Europa, Ásia) aparecem na busca, mas a cotação delas é paga na Finnhub.
- As notícias vêm em inglês (há o link de tradução). Não há notícias da B3 na fonte gratuita.
- Arrastar os cards funciona com o mouse. No celular, use a ordenação pelo menu.
- Os dados **não sincronizam** sozinhos entre aparelhos: use o backup.
- O botão **Instalar app** e as notificações no celular precisam do site em https (GitHub Pages).

---

## Histórico de versões

| Versão | O que entrou |
|---|---|
| **5.0** | Moedas de outros países como ativos: ~160 moedas + metais (Frankfurter v2, sem chave), Twelve Data a cada 5 min, filtro Moedas, outras moedas no painel |
| **4.0.100** | Correção/manutenção: no gerador de QR (`js/vendor/qrcode.js`), a tabela de posições de alinhamento virou uma conta (com a exceção da versão 32), testada contra a norma nas 40 versões |
| **4.0** | Banco de dados SQLite no aparelho: histórico de preços (30 dias), mínima/máxima de 7 dias no painel, baixar .sqlite |
| **3.0.100** | Correções: cada aparelho reconhece o próprio QR code/link · aba Chaves de API também traz dados por QR code |
| **3.0** | QR code para passar tudo para outro aparelho (nos dois sentidos), pulando a configuração |
| **2.9** | Topo não corta a ⚙ em janelas de 641 a 860 px · gráficos 1M/3M terminam no preço atual · filtro vazio explica o que fazer · aviso de privacidade espera as novidades |
| **2.8** | Aviso de privacidade (sem cookies nem rastreamento) e aba Privacidade com "Apagar meus dados deste aparelho" |
| **2.7** | Novidades só aparecem depois que a atualização termina de instalar; sem faixa "Atualizar" quando a página já é a nova |
| **2.6** | Feedback privado pelo Google Forms, sem conta e com envio depois quando estiver sem internet; GitHub vira alternativa |
| **2.5** | Aba Feedback: ideias, problemas e elogios viram issues no GitHub |
| **2.4** | Celular: listas de opções numa gaveta com as cores do Pregão · nome de cada moeda · botão voltar fecha a gaveta |
| **2.3** | Celular: variação no painel não sai mais da tela · "Último" mostra o dia quando o preço não é de hoje |
| **2.2** | Janela "O que há de novo" e aviso de versão nova · limite de pedidos da Finnhub (estável com listas grandes) · links das APIs mais seguros · testes automáticos + publicar só se passarem |
| **2.1** | Projeto renomeado para **pregao** (novo endereço), botão Baixar app (passo a passo por aparelho e QR code), aba de créditos, guia de primeiros passos, modo demonstração, links "ver minha chave", atalho de importar backup, modo aplicativo, topo ajustado no celular, correções do manifest e do backup |
| **2.0** | Alertas, carteira, filtro/ordem/arrastar, indicadores e notícias, tema claro, app instalável, Configurações com abas |
| **1.x** | Preços ao vivo, busca com prévia, seletor de moeda, gráficos 1D/1M/3M, fila da brapi, conexão compartilhada entre abas |

---

## Créditos

| Quem | Papel |
|---|---|
| **Rafael** ("Dev") · [github.com/rafael26042007-max](https://github.com/rafael26042007-max) | Criador do projeto: ideia, direção do produto, escolha dos recursos, testes no computador e no celular, caça aos bugs e publicação. |
| **Claude** (Anthropic) · assistente de IA | Programação, testes automatizados e documentação, em conversa com o Rafael, que pediu, revisou e testou cada mudança. |

**Dados:** [Finnhub](https://finnhub.io) · [brapi](https://brapi.dev) · [Twelve Data](https://twelvedata.com) · [ExchangeRate-API](https://www.exchangerate-api.com) e [Frankfurter](https://frankfurter.dev) · [Binance](https://www.binance.com)
**Fontes:** [Inter](https://rsms.me/inter/) (Rasmus Andersson) e [JetBrains Mono](https://www.jetbrains.com/lp/mono/), licença SIL Open Font, via Google Fonts
**Hospedagem:** [GitHub Pages](https://pages.github.com)
**QR code:** [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (Kazuhiko Arase, licença MIT)

Marcas e logos das empresas pertencem aos seus donos. © 2026 Rafael.

*Não é recomendação de investimento.*
