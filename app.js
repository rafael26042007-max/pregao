/* =========================================================
   Pregão — acompanhamento da bolsa em tempo real
   ---------------------------------------------------------
   Fontes de dados:
   • Finnhub  → ações dos EUA + cripto. Preço AO VIVO via WebSocket
                (cada negócio fechado chega na hora).
   • brapi    → ações da B3 (PETR4, VALE3…). Plano grátis tem
                atraso de ~30 min (limitação da fonte, não do app).
   • Binance  → variação de 24h das criptos (API pública, sem chave).
   ========================================================= */

"use strict";

/* =========================================================
   1. CONFIGURAÇÃO E CONSTANTES
   ========================================================= */
const FINNHUB_REST = "https://finnhub.io/api/v1";
const FINNHUB_WS = "wss://ws.finnhub.io";
const BRAPI = "https://brapi.dev/api";
const BINANCE = "https://api.binance.com/api/v3";
const TWELVE = "https://api.twelvedata.com"; // [NOVO] histórico de ações dos EUA e cripto (chave grátis)

// [NOVO] Ações de teste da brapi: SEM token elas têm acesso completo (inclusive gráfico do dia).
// Com token, o plano grátis recusa o gráfico de 5 min — por isso dava 429 no VALE3.
const BRAPI_TEST = ["PETR4", "VALE3", "MGLU3", "ITUB4"];
// [NOVO] Câmbio: open.er-api (160+ moedas) e reserva Frankfurter (Banco Central Europeu) — grátis e sem chave
const FX_APIS = [
  { url: "https://open.er-api.com/v6/latest/USD", pick: (j) => j.rates, date: (j) => j.time_last_update_utc && new Date(j.time_last_update_utc).toISOString().slice(0, 10) },
  { url: "https://api.frankfurter.dev/v1/latest?base=USD", pick: (j) => ({ USD: 1, ...j.rates }), date: (j) => j.date },
];
const FX_REFRESH_MS = 60 * 60 * 1000; // câmbio de referência muda pouco: 1x por hora

// [NOVO] Moedas que aparecem no seletor ("orig" = moeda original do ativo)
const CURRENCIES = [
  // [ALTERADO] + name: aparece embaixo, em letra menor, na gaveta do celular (js/seletor.js)
  { code: "orig", label: "Moeda original", name: "Cada ativo na moeda da bolsa dele" },
  { code: "BRL", label: "R$ · BRL", name: "Real brasileiro" },
  { code: "USD", label: "US$ · USD", name: "Dólar americano" },
  { code: "EUR", label: "€ · EUR", name: "Euro" },
  { code: "GBP", label: "£ · GBP", name: "Libra esterlina" },
  { code: "JPY", label: "¥ · JPY", name: "Iene japonês" },
  { code: "CAD", label: "C$ · CAD", name: "Dólar canadense" },
  { code: "CHF", label: "Fr · CHF", name: "Franco suíço" },
  { code: "CNY", label: "¥ · CNY", name: "Yuan chinês" },
  { code: "ARS", label: "$ · ARS", name: "Peso argentino" },
];
const STORAGE_CCY = "pregao.currency";

const STORAGE_CONFIG = "pregao.config";
const STORAGE_LIST = "pregao.watchlist";

const MAX_TICKS = 900;          // pontos guardados por ativo (1 por segundo ≈ 15 min)
const WS_SYMBOL_LIMIT = 50;     // limite do plano grátis da Finnhub
// [ALTERADO] o intervalo da B3 agora vem de state.prefs.b3PollMin (Configurações → Atualização)
const CRYPTO_STATS_MS = 60_000; // variação 24h das criptos

// Atalhos que aparecem embaixo da busca
const QUICK = [
  { symbol: "AAPL", name: "Apple" },
  { symbol: "NVDA", name: "NVIDIA" },
  { symbol: "MSFT", name: "Microsoft" },
  { symbol: "TSLA", name: "Tesla" },
  { symbol: "PETR4.SA", name: "Petrobras" },
  { symbol: "VALE3.SA", name: "Vale" },
  { symbol: "ITUB4.SA", name: "Itaú" },
  { symbol: "BINANCE:BTCUSDT", name: "Bitcoin" },
  { symbol: "BINANCE:ETHUSDT", name: "Ethereum" },
];

// Lista inicial (primeira vez que abre o app)
const DEFAULT_LIST = ["AAPL", "NVDA", "PETR4.SA", "VALE3.SA", "BINANCE:BTCUSDT"];

// Criptos pesquisáveis pelo nome (a busca da Finnhub não retorna cripto)
const CRYPTOS = [
  ["BTC", "Bitcoin"], ["ETH", "Ethereum"], ["SOL", "Solana"], ["BNB", "BNB"],
  ["XRP", "XRP"], ["ADA", "Cardano"], ["DOGE", "Dogecoin"], ["AVAX", "Avalanche"],
  ["DOT", "Polkadot"], ["LINK", "Chainlink"], ["LTC", "Litecoin"], ["TRX", "TRON"],
].map(([c, n]) => ({ symbol: `BINANCE:${c}USDT`, name: `${n} (${c}/USDT)`, tag: "Cripto" }));

/* =========================================================
   2. ESTADO DO APP
   ========================================================= */
const state = {
  config: { finnhubKey: "", brapiKey: "", twelveKey: "", ...load(STORAGE_CONFIG, {}) }, // [ALTERADO] + twelveKey
  chartRange: "1D", // [NOVO] período do gráfico do painel: 1D, 1M ou 3M
  // [NOVO] preferências da tela de Configurações (js/configuracoes.js)
  prefs: { flash: true, sound: true, b3PollMin: 2, compact: false, spark: true, chips: true, appMode: true, ...load("pregao.prefs", {}) }, // [ALTERADO] + appMode
  list: load(STORAGE_LIST, null) || DEFAULT_LIST.map((s) => ({ symbol: s, name: "" })),
  data: {},          // symbol → { price, prevClose, high, low, open, ticks[], status, ... }
  cards: {},         // symbol → referências do DOM do card
  ws: null,
  wsRetry: 0,
  detail: null,      // símbolo aberto no painel
  currency: load(STORAGE_CCY, "orig"), // [NOVO] moeda escolhida no seletor
  fx: { USD: 1 },    // [NOVO] quanto vale 1 dólar em cada moeda (ex.: fx.BRL = 5,4)
  fxDate: null,      // [NOVO] data da cotação do câmbio
  dirty: new Set(),  // símbolos que precisam ser redesenhados
  timers: [],
};

/* =========================================================
   2.1 [NOVO] GANCHOS (hooks) PARA OS RECURSOS EXTRAS
   ---------------------------------------------------------
   Os recursos novos ficam em arquivos separados (pasta js/).
   Eles se "inscrevem" aqui e o app avisa quando algo acontece:
     init          → app terminou de iniciar
     price(s)      → preço de um ativo mudou (já redesenhado)
     cardCreated(s, el) / card(s, refs, r) → card criado / atualizado
     detailOpen(s) / detail(s, r) / detailClose(s) → painel de detalhes
     listChanged   → ativo adicionado ou removido
   ========================================================= */
const hooks = {};
function on(name, fn) { (hooks[name] = hooks[name] || []).push(fn); }
function emit(name, ...args) {
  for (const fn of hooks[name] || []) {
    try { fn(...args); } catch (e) { console.error(`[gancho ${name}]`, e); }
  }
}

/* =========================================================
   3. UTILITÁRIOS
   ========================================================= */
function load(key, fallback) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; }
  catch { return fallback; }
}
function save(key, value) {
  // [CORRIGIDO] durante importar backup / apagar tudo, a página antiga não pode mais
  // salvar nada (senão sobrescreve os dados novos antes de recarregar)
  if (window.__pregaoFrozen) return;
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sem storage */ }
}
const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// [NOVO] Link vindo de API: só aceita http(s). Bloqueia "javascript:…" e afins,
// que o esc() sozinho não impede (ele protege texto, não o destino do link).
const safeUrl = (u) => (/^https?:\/\//i.test(String(u ?? "").trim()) ? String(u).trim() : "#");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Qual fonte usar para cada símbolo
function providerOf(symbol) {
  if (/^FX:/.test(symbol)) return "fx";               // [NOVO] moeda de outro país, ex.: FX:EUR (js/moedas.js)
  if (symbol.includes(":")) return "crypto";          // ex.: BINANCE:BTCUSDT
  if (/\.SA$/i.test(symbol)) return "b3";             // ex.: PETR4.SA
  return "us";                                         // ex.: AAPL
}
function displaySymbol(symbol) {
  const p = providerOf(symbol);
  if (p === "fx") return `${symbol.slice(3)}/${targetCurrency(symbol)}`; // [NOVO] EUR/BRL, EUR/USD…
  if (p === "crypto") return symbol.split(":")[1].replace(/USDT$/, "/USDT");
  if (p === "b3") return symbol.replace(/\.SA$/i, "");
  return symbol;
}
function currencyOf(symbol) {
  const p = providerOf(symbol);
  return p === "b3" || p === "fx" ? "BRL" : "USD";   // [ALTERADO] moedas: quanto vale 1 unidade, em reais
}

// [NOVO] Moeda em que o valor vai ser MOSTRADO (a escolhida ou a original)
function targetCurrency(symbol) {
  const c = state.currency;
  if (c === "orig" || !state.fx[c]) return currencyOf(symbol); // sem câmbio carregado → original
  return c;
}
// [NOVO] Converte um valor da moeda original do ativo para a moeda escolhida
// Regra de três via dólar: valor ÷ (moeda original por US$) × (moeda alvo por US$)
function convert(v, symbol) {
  if (v == null || isNaN(v)) return v;
  const from = currencyOf(symbol), to = targetCurrency(symbol);
  if (from === to) return v;
  return (v / state.fx[from]) * state.fx[to];
}

// [ALTERADO] Agora converte antes de formatar
function fmtPrice(v, symbol) {
  if (v == null || isNaN(v)) return "—";
  v = convert(v, symbol);
  const currency = targetCurrency(symbol);
  // Moedas sem centavos (ex.: iene) usam 0 casas; as outras, 2
  const base = new Intl.NumberFormat("pt-BR", { style: "currency", currency }).resolvedOptions().minimumFractionDigits;
  const digits = providerOf(symbol) === "fx" ? (v < 1 ? 6 : 4)   // [NOVO] câmbio: 4 casas, como no Google (5,5899)
    : v < 1 ? 6 : v < 10 ? Math.max(base, 3) : base;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency", currency,
    minimumFractionDigits: base, maximumFractionDigits: digits,
  }).format(v);
}
function fmtNum(v, digits = 2) {
  if (v == null || isNaN(v)) return "—";
  return new Intl.NumberFormat("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
}
// [ALTERADO] Converte e usa o símbolo da moeda escolhida
function fmtBig(v, symbol) {
  if (!v) return "—";
  v = convert(v, symbol);
  const code = targetCurrency(symbol);
  const cur = { BRL: "R$", USD: "US$" }[code] || code;
  if (v >= 1e12) return `${cur} ${fmtNum(v / 1e12)} tri`;
  if (v >= 1e9) return `${cur} ${fmtNum(v / 1e9)} bi`;
  if (v >= 1e6) return `${cur} ${fmtNum(v / 1e6)} mi`;
  return `${cur} ${fmtNum(v, 0)}`;
}
function fmtTime(ms) {
  if (!ms) return "—";
  const d = new Date(ms);
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  // [NOVO] Se não foi hoje, mostra o dia junto (ex.: "sex. 13/11, 18:00:00"), senão "Último: 18:00" no domingo engana
  if (d.toDateString() === new Date().toDateString()) return hora;
  const dia = d.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
  return `${dia}, ${hora}`;
}
function fmtChange(d, pct) {
  if (d == null || isNaN(d)) return { text: "—", cls: "flat" };
  const sign = d > 0 ? "+" : d < 0 ? "−" : "";
  const arrow = d > 0 ? "▲" : d < 0 ? "▼" : "•";
  return {
    text: `${arrow} ${sign}${fmtNum(Math.abs(pct ?? 0))}%`,
    cls: d > 0 ? "up" : d < 0 ? "down" : "flat",
  };
}

let toastTimer;
function toast(msg, ms = 3500) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

// Cria (ou pega) o registro de dados de um símbolo
function rec(symbol) {
  if (!state.data[symbol]) {
    state.data[symbol] = {
      price: null, prevClose: null, open: null, high: null, low: null,
      volume: null, lastTs: null, ticks: [], status: "wait", note: "", profile: null,
    };
  }
  return state.data[symbol];
}

// Adiciona um ponto no histórico (no máximo 1 por segundo)
function pushTick(r, t, p) {
  const sec = Math.floor(t / 1000) * 1000;
  const last = r.ticks[r.ticks.length - 1];
  if (last && last.t === sec) last.p = p;
  else if (!last || sec > last.t) r.ticks.push({ t: sec, p });
  if (r.ticks.length > MAX_TICKS) r.ticks.splice(0, r.ticks.length - MAX_TICKS);
}

/* =========================================================
   4. CHAMADAS DE API
   ========================================================= */
// [CORRIGIDO] Limite da Finnhub: 60 pedidos/minuto no plano grátis.
// Antes, 9 lugares do código chamavam a Finnhub direto, sem controle, e com
// muitas ações dos EUA o app passava do limite (medido: 61–75/min com 15 ações).
// Agora todo pedido passa por uma "janela" dos últimos 60 s:
//   • no máximo FINNHUB_MAX (55) pedidos por minuto, com folga;
//   • tarefas de fundo (atualizações automáticas) usam no máximo FINNHUB_BG (40),
//     para sempre sobrar espaço para o que você clica (busca, painel…);
//   • quem passa do limite ESPERA a vez, em vez de levar erro;
//   • se mesmo assim vier 429, tudo pausa pelo tempo que a Finnhub pedir.
const FINNHUB_MAX = 55;
const FINNHUB_BG = 40;
const finnhubLog = [];          // horários dos pedidos do último minuto
let finnhubPausedUntil = 0;

async function finnhubSlot(background) {
  const limit = background ? FINNHUB_BG : FINNHUB_MAX;
  for (;;) {
    const now = Date.now();
    if (now < finnhubPausedUntil) {
      if (!background) throw new Error("RATE_LIMIT");  // o que você clicou não fica travado
      await sleep(finnhubPausedUntil - now);
      continue;
    }
    while (finnhubLog.length && now - finnhubLog[0] >= 60_000) finnhubLog.shift();
    if (finnhubLog.length < limit) { finnhubLog.push(now); return; }
    await sleep(finnhubLog[finnhubLog.length - limit] + 60_000 - now + 25); // espera vagar
  }
}

// opts.background = true para atualizações automáticas (cedem a vez)
async function finnhub(path, params = {}, opts = {}) {
  if (!state.config.finnhubKey) throw new Error("NO_KEY");
  await finnhubSlot(!!opts.background);
  const qs = new URLSearchParams({ ...params, token: state.config.finnhubKey });
  const res = await fetch(`${FINNHUB_REST}${path}?${qs}`);
  if (res.status === 401) throw new Error("BAD_KEY");
  if (res.status === 403) throw new Error("NO_ACCESS");
  if (res.status === 429) {
    const wait = parseInt(res.headers.get("Retry-After"), 10) || 60;
    finnhubPausedUntil = Date.now() + wait * 1000;
    throw new Error("RATE_LIMIT");
  }
  if (!res.ok) throw new Error(`HTTP_${res.status}`);
  return res.json();
}

// [CORRIGIDO] Fila única da brapi.
// Causa do 429: a brapi recusa por (1) limite de chamadas SIMULTÂNEAS, (2) limite do
// modo sem token ("sandbox") e (3) cota mensal. O app disparava várias chamadas ao
// mesmo tempo (cotações + gráficos de todas as ações da B3 ao abrir) e o gráfico não
// respeitava a pausa. Agora TODA chamada à brapi passa por esta fila:
//   • uma de cada vez, com 1,2 s de folga entre elas;
//   • ao receber 429, pausa pelo tempo do cabeçalho Retry-After (ou 60 s) e
//     cancela o que estava na fila, em vez de insistir.
let brapiPausedUntil = 0;
const brapiQueue = [];
let brapiBusy = false;
const BRAPI_GAP_MS = 1200;

function brapiPauseLeft() {            // minutos que faltam da pausa (para as mensagens)
  return Math.max(1, Math.ceil((brapiPausedUntil - Date.now()) / 60_000));
}

// opts.noToken: não manda o token (ações de teste) · opts.priority: fura a fila (o que você abriu)
function brapi(path, params = {}, opts = {}) {
  return new Promise((resolve, reject) => {
    if (Date.now() < brapiPausedUntil) return reject(new Error("RATE_LIMIT"));
    const job = { path, params, opts, resolve, reject };
    opts.priority ? brapiQueue.unshift(job) : brapiQueue.push(job);
    runBrapiQueue();
  });
}

async function runBrapiQueue() {
  if (brapiBusy || !brapiQueue.length) return;
  brapiBusy = true;
  const { path, params, opts, resolve, reject } = brapiQueue.shift();
  try {
    if (Date.now() < brapiPausedUntil) throw new Error("RATE_LIMIT");
    const qs = new URLSearchParams(params);
    if (state.config.brapiKey && !opts.noToken) qs.set("token", state.config.brapiKey);
    const res = await fetch(`${BRAPI}${path}?${qs}`);
    if (res.status === 429) {
      const wait = parseInt(res.headers.get("Retry-After"), 10) || 60;
      brapiPausedUntil = Date.now() + wait * 1000;
      // cancela o resto da fila: tudo daria 429 também
      brapiQueue.splice(0).forEach((jb) => jb.reject(new Error("RATE_LIMIT")));
      throw new Error("RATE_LIMIT");
    }
    if (res.status === 401 || res.status === 403) throw new Error("BRAPI_TOKEN");
    if (!res.ok) throw new Error(`HTTP_${res.status}`);
    resolve(await res.json());
  } catch (e) { reject(e); }
  setTimeout(() => { brapiBusy = false; runBrapiQueue(); }, BRAPI_GAP_MS);
}

/* ---------- 4.1 Ações dos EUA (Finnhub) ---------- */
async function loadUS(symbol, background = false) { // [ALTERADO] + background
  const r = rec(symbol);
  try {
    const q = await finnhub("/quote", { symbol }, { background });
    if (!q || (q.c === 0 && q.t === 0)) {
      r.status = "err"; r.note = "Sem dados para este código";
    } else {
      if (r.price == null || !r.ticks.length) r.price = q.c;  // WS tem prioridade
      r.prevClose = q.pc; r.open = q.o; r.high = q.h; r.low = q.l;
      r.lastTs = r.lastTs || q.t * 1000;
      if (r.status !== "live") r.status = "ready";
    }
  } catch (e) {
    // [CORRIGIDO] limite atingido numa atualização automática: mantém o último preço
    if (e.message === "RATE_LIMIT" && r.price != null) { markDirty(symbol); return; }
    r.status = "err";
    r.note = e.message === "NO_ACCESS" ? "Fora do plano grátis da Finnhub"
           : e.message === "NO_KEY" ? "Configure a chave da Finnhub"
           : e.message === "BAD_KEY" ? "Chave da Finnhub inválida"
           : e.message === "RATE_LIMIT" ? "Limite de requisições — aguarde"
           : "Falha ao buscar cotação";
  }
  markDirty(symbol);

  // Perfil da empresa (logo, setor, valor de mercado) — só uma vez
  if (!r.profile && state.config.finnhubKey) {
    try {
      const p = await finnhub("/stock/profile2", { symbol }, { background });
      if (p && p.name) {
        r.profile = {
          name: p.name, logo: p.logo, industry: p.finnhubIndustry, web: p.weburl,
          exchange: p.exchange, country: p.country, ipo: p.ipo,
          marketCap: p.marketCapitalization ? p.marketCapitalization * 1e6 : null,
        };
        setName(symbol, p.name);
      } else r.profile = {};
    } catch { r.profile = {}; }
    markDirty(symbol);
  }
}

/* ---------- 4.2 Ações da B3 (brapi, com atraso) ---------- */
// [CORRIGIDO] A brapi devolvia 429 (limite de requisições) porque o histórico do dia
// era pedido de novo a cada atualização. Agora: histórico só 1 vez por ativo e,
// se der 429, o app espera 2 min sem chamar a brapi e mantém o último preço na tela.
// [NOVO] Guarda a última cotação de cada ação da B3 no navegador. Se a brapi
// recusar (429) logo ao abrir o app, o card mostra o último preço salvo em vez de "ERRO".
const STORAGE_B3 = "pregao.b3cache";
const b3Cache = load(STORAGE_B3, {});
function saveB3Cache(symbol, r) {
  b3Cache[symbol] = {
    price: r.price, prevClose: r.prevClose, open: r.open, high: r.high, low: r.low,
    volume: r.volume, lastTs: r.lastTs, profile: r.profile, fetchedAt: r.fetchedAt,
  };
  save(STORAGE_B3, b3Cache);
}
function restoreB3Cache(symbol) {
  const c = b3Cache[symbol], r = rec(symbol);
  if (!c || r.price != null) return;
  // [ALTERADO] se foi salvo há menos de 1 min (ex.: recarregou a página), conta como recente
  Object.assign(r, c, { status: "delay", note: c.fetchedAt && Date.now() - c.fetchedAt < 60_000 ? "" : "Último preço salvo" });
  pushTick(r, r.lastTs, r.price);
  markDirty(symbol);
}

async function loadB3(symbol, withHistory = false) {
  const r = rec(symbol);
  const ticker = displaySymbol(symbol);
  if (Date.now() < brapiPausedUntil) return;             // em pausa por limite
  // [NOVO] Dado da B3 já vem ~30 min atrasado: não pede de novo se buscou há menos de 1 min
  if (r.fetchedAt && Date.now() - r.fetchedAt < 60_000) return;
  try {
    // [ALTERADO] só a cotação; o gráfico agora é carregado à parte (bloco 4.4)
    // [CORRIGIDO] cotação usa o token (cota mensal grande); o modo sem token fica só para o gráfico do dia
    const json = await brapi(`/quote/${ticker}`, {}, { noToken: !state.config.brapiKey, priority: state.detail === symbol });
    const q = json.results && json.results[0];
    if (!q || q.regularMarketPrice == null) throw new Error("NOT_FOUND");

    r.price = q.regularMarketPrice;
    r.prevClose = q.regularMarketPreviousClose;
    r.open = q.regularMarketOpen;
    r.high = q.regularMarketDayHigh;
    r.low = q.regularMarketDayLow;
    r.volume = q.regularMarketVolume;
    // [NOVO] indicadores que já vêm na cotação da brapi (usados em js/noticias.js)
    r.metrics = {
      high52: q.fiftyTwoWeekHigh, low52: q.fiftyTwoWeekLow,
      pe: q.priceEarnings, eps: q.earningsPerShare,
    };
    r.lastTs = q.regularMarketTime ? new Date(q.regularMarketTime).getTime() : Date.now();
    r.status = "delay";
    r.note = "";
    r.profile = r.profile || {
      name: q.longName || q.shortName, logo: q.logourl, marketCap: q.marketCap,
      exchange: "B3", country: "BR",
    };
    setName(symbol, q.longName || q.shortName);

    pushTick(r, r.lastTs, r.price);
    r.fetchedAt = Date.now();
    saveB3Cache(symbol, r);                               // [NOVO]
  } catch (e) {
    if (e.message === "RATE_LIMIT") {                  // a pausa já foi marcada pela fila
      restoreB3Cache(symbol);                            // [NOVO] tenta o último preço salvo
      if (r.price != null) { markDirty(symbol); return; } // mantém o último preço
      // [ALTERADO] sem preço nenhum: fica "aguardando" (não é erro, é só espera)
      r.status = "wait";
      r.note = `Limite da brapi — tenta de novo em ${brapiPauseLeft()} min`;
      markDirty(symbol);
      return;
    }
    r.status = "err";
    r.note = e.message === "BRAPI_TOKEN" ? "Precisa do token da brapi"
           : e.message === "NOT_FOUND" ? "Código não encontrado na B3"
           : e.message === "RATE_LIMIT" ? `Limite da brapi — tenta de novo em ${brapiPauseLeft()} min`
           : "Falha ao buscar (brapi)";
  }
  markDirty(symbol);
}

/* ---------- 4.3 Cripto (variação de 24h pela Binance) ---------- */
// [CORRIGIDO] api.binance.com dava ERR_CERT_AUTHORITY_INVALID na sua rede
// (antivírus ou provedor interceptando o certificado). Agora tenta primeiro o
// domínio público de dados da Binance; se nenhum funcionar, para de tentar por 15 min
// e usa a variação desde que a página abriu. O preço ao vivo (Finnhub) não é afetado.
const BINANCE_HOSTS = ["https://data-api.binance.vision/api/v3", BINANCE];
let binanceHost = null;          // domínio que funcionou
let binancePausedUntil = 0;

async function loadCryptoStats(symbol) {
  const r = rec(symbol);
  const pair = symbol.split(":")[1];
  if (Date.now() < binancePausedUntil) return;
  const hosts = binanceHost ? [binanceHost] : BINANCE_HOSTS;
  for (const host of hosts) {
    try {
      const res = await fetch(`${host}/ticker/24hr?symbol=${pair}`);
      if (!res.ok) throw new Error();
      const s = await res.json();
      binanceHost = host;
      r.prevClose = parseFloat(s.openPrice);  // referência = preço de 24h atrás
      r.open = parseFloat(s.openPrice);
      r.high = parseFloat(s.highPrice);
      r.low = parseFloat(s.lowPrice);
      r.volume = parseFloat(s.volume);
      if (r.price == null) { r.price = parseFloat(s.lastPrice); r.lastTs = Date.now(); }
      if (r.status === "wait") r.status = "ready";
      r.note = "Variação de 24h";
      markDirty(symbol);
      return;
    } catch { /* tenta o próximo domínio */ }
  }
  binanceHost = null;
  binancePausedUntil = Date.now() + 15 * 60_000;
  r.note = "Variação desde que você abriu a página";
  markDirty(symbol);
}

/* ---------- 4.4 [NOVO] Histórico para o gráfico (1D, 1M, 3M) ----------
   • B3      → brapi. 1M/3M (diário) em qualquer ação. 1D (5 min) só nas ações de
               teste, porque no plano grátis o intradiário é exclusivo dos pagos.
   • EUA/cripto → Twelve Data (chave grátis, 8 pedidos/min). Mostra o último pregão
               mesmo com o mercado fechado. Sem a chave, o 1D usa só o ao vivo.
   ------------------------------------------------------------------------ */
const RANGES = {
  "1D": { label: "Hoje" },
  "1M": { label: "1 mês", brapi: "1mo", days: 22, cryptoDays: 30 },
  "3M": { label: "3 meses", brapi: "3mo", days: 66, cryptoDays: 90 },
};
// [ALTERADO] validade do histórico: 5 min no 1D, 6 h no 1M/3M (dados diários mudam pouco)
const histTtl = (range) => (range === "1D" ? 5 * 60_000 : 6 * 60 * 60_000);

// [NOVO] Histórico salvo no navegador: recarregar a página (o IntelliJ recarrega a cada
// vez que você salva um arquivo) não gasta a brapi nem a Twelve Data de novo.
const STORAGE_HIST = "pregao.hist";
const histStore = load(STORAGE_HIST, {});
function saveHist(symbol, range, pts) {
  histStore[`${symbol}|${range}`] = { pts, at: Date.now() };
  for (const [k, v] of Object.entries(histStore))   // limpa o que já venceu
    if (Date.now() - v.at > histTtl(k.split("|")[1])) delete histStore[k];
  save(STORAGE_HIST, histStore);
}
function restoreHist(symbol, range) {
  const r = rec(symbol);
  r.hist = r.hist || {};
  const s = histStore[`${symbol}|${range}`];
  if (!r.hist[range] && s && Date.now() - s.at < histTtl(range))
    r.hist[range] = { pts: s.pts, loading: false, at: s.at, err: "" };
}

// Converte "2026-11-12 15:55:00" no fuso da bolsa para milissegundos UTC
function tzOffsetMs(utcMs, tz) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit",
    day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - utcMs;
}
function zonedToUtc(str, tz) {
  const [d, tm = "12:00:00"] = str.split(" ");
  const [Y, M, D] = d.split("-").map(Number);
  const [h, mi, s] = tm.split(":").map(Number);
  const guess = Date.UTC(Y, M - 1, D, h, mi, s || 0);
  try { return guess - tzOffsetMs(guess, tz || "UTC"); } catch { return guess; }
}

// Fila da Twelve Data: no máximo 1 pedido a cada 8 s (limite grátis: 8/min)
const tdQueue = [];
let tdBusy = false;
function twelve(params, priority = false) {
  return new Promise((resolve, reject) => {
    const job = { params, resolve, reject };
    priority ? tdQueue.unshift(job) : tdQueue.push(job);
    runTdQueue();
  });
}
async function runTdQueue() {
  if (tdBusy || !tdQueue.length) return;
  tdBusy = true;
  const { params, resolve, reject } = tdQueue.shift();
  try {
    const { __ep = "time_series", ...rest } = params;   // [ALTERADO] __ep: "quote" para cotação (js/moedas.js)
    const qs = new URLSearchParams({ ...rest, apikey: state.config.twelveKey });
    const res = await fetch(`${TWELVE}/${__ep}?${qs}`);
    const j = await res.json();
    if (j.status === "error") throw new Error(j.code === 429 ? "RATE_LIMIT" : j.code === 401 ? "BAD_KEY" : "TD_ERROR");
    resolve(j);
  } catch (e) { reject(e); }
  setTimeout(() => { tdBusy = false; runTdQueue(); }, 8000);
}

function tdSymbol(symbol) {
  if (providerOf(symbol) === "fx") return `${symbol.slice(3)}/BRL`; // [NOVO] ex.: EUR/BRL
  return providerOf(symbol) === "crypto"
    ? symbol.split(":")[1].replace(/USDT$/, "") + "/USD"
    : symbol;
}

async function loadHistory(symbol, range, priority = false) {
  const r = rec(symbol);
  r.hist = r.hist || {};
  restoreHist(symbol, range);                        // [NOVO] histórico salvo (sobrevive ao recarregar)
  const h = r.hist[range];
  if (h && (h.loading || Date.now() - h.at < histTtl(range))) return;
  const p = providerOf(symbol);
  r.hist[range] = { pts: h ? h.pts : [], loading: true, at: 0, err: "" };
  markDirty(symbol);

  let pts = [], err = "";
  try {
    if (p === "b3") {
      const ticker = displaySymbol(symbol);
      const test = BRAPI_TEST.includes(ticker);
      if (range === "1D" && !test) throw new Error("B3_INTRADAY");
      const params = range === "1D" ? { range: "1d", interval: "5m" } : { range: RANGES[range].brapi, interval: "1d" };
      // [CORRIGIDO] sem token só o gráfico do dia das ações de teste; 1M/3M usam o token
      const j = await brapi(`/quote/${ticker}`, params, { noToken: range === "1D" || !state.config.brapiKey, priority });
      const q = j.results && j.results[0];
      pts = (q?.historicalDataPrice || [])
        .filter((x) => x.close != null)
        .map((x) => ({ t: x.date * 1000, p: x.close }))
        .sort((a, b) => a.t - b.t);
    } else if (p === "fx") {
      pts = await fxHistory(symbol, range, priority);  // [NOVO] js/moedas.js (Frankfurter / Twelve Data)
    } else {
      if (!state.config.twelveKey) throw new Error("NO_TD_KEY");
      const crypto = p === "crypto";
      const params = range === "1D"
        ? { symbol: tdSymbol(symbol), interval: crypto ? "15min" : "5min", outputsize: crypto ? 96 : 80 }
        : { symbol: tdSymbol(symbol), interval: "1day", outputsize: crypto ? RANGES[range].cryptoDays : RANGES[range].days };
      const j = await twelve(params, priority);
      const tz = j.meta && j.meta.exchange_timezone;
      let vals = j.values || [];
      // 1D das ações: fica só com o último pregão
      if (range === "1D" && !crypto && vals.length) {
        const day = vals[0].datetime.slice(0, 10);
        vals = vals.filter((v) => v.datetime.startsWith(day));
      }
      pts = vals.map((v) => ({ t: zonedToUtc(v.datetime, tz), p: parseFloat(v.close) })).reverse();
    }
    if (pts.length < 2) err = "Sem histórico para este período.";
  } catch (e) {
    err = {
      B3_INTRADAY: "O gráfico do dia da B3 é exclusivo dos planos pagos da brapi (no grátis só as ações de teste têm). Veja 1M ou 3M.",
      NO_TD_KEY: "Para ver o histórico, adicione a chave grátis da Twelve Data nas configurações (⚙).",
      BAD_KEY: "Chave da Twelve Data inválida — confira nas configurações (⚙).",
      RATE_LIMIT: p === "b3"
        ? `Limite da brapi atingido — o app tenta de novo sozinho em ${brapiPauseLeft()} min.`
        : "Limite da Twelve Data atingido — tente de novo em 1 minuto.",
      BRAPI_TOKEN: "A brapi recusou o token — confira nas configurações (⚙).",
      FX_1D: "O gráfico do dia das moedas usa a chave grátis da Twelve Data (⚙). Sem ela, veja 1M ou 3M: cotação oficial de cada dia.", // [NOVO]
    }[e.message] || "Não consegui carregar o histórico.";
  }
  // erro: deixa tentar de novo em 1 min (ou quando a pausa da brapi acabar)
  const retryAt = Math.max(Date.now() + 60_000, p === "b3" ? brapiPausedUntil : 0);
  r.hist[range] = { pts, loading: false, at: err ? retryAt - histTtl(range) : Date.now(), err };
  if (!err) saveHist(symbol, range, pts);           // [NOVO]
  markDirty(symbol);
}

// Pontos que o gráfico desenha em cada período
function seriesFor(r, range) {
  const h = r.hist && r.hist[range];
  if (range !== "1D") return withLivePrice(h ? h.pts : [], r); // [ALTERADO] 1M/3M terminam no preço de agora
  // 1D = histórico do último pregão + negócios ao vivo que chegaram depois
  const base = h ? h.pts : [];
  if (!base.length) return r.ticks;
  const lastT = base[base.length - 1].t;
  return base.concat(r.ticks.filter((t) => t.t > lastT));
}

// [NOVO] O histórico de 1M/3M traz só fechamentos diários (e fica guardado por horas),
// então o último ponto não batia com o preço mostrado em cima. Aqui o preço atual
// substitui o ponto de hoje, ou entra no fim se o histórico ainda não tem hoje.
function withLivePrice(pts, r) {
  if (!pts.length || r.price == null || !r.lastTs) return pts;
  const last = pts[pts.length - 1];
  if (r.lastTs < last.t) return pts;                                  // preço mais velho que o histórico
  const sameDay = new Date(r.lastTs).toDateString() === new Date(last.t).toDateString();
  return sameDay ? pts.slice(0, -1).concat({ t: last.t, p: r.price }) : pts.concat({ t: r.lastTs, p: r.price });
}

/* =========================================================
   5. TEMPO REAL — WebSocket da Finnhub
   ---------------------------------------------------------
   [CORRIGIDO] O plano grátis da Finnhub aceita só 1 conexão ao vivo
   por chave. Com o Pregão aberto em 2 abas (ou no PC e no celular),
   a segunda conexão era recusada e ficava em "Reconectando…".
   Agora:
   • Só UMA aba abre o WebSocket (a "líder", eleita com Web Locks)
     e repassa os negócios para as outras abas (BroadcastChannel).
   • Se mesmo assim não conectar, o app avisa o motivo e passa a
     atualizar pelo REST a cada ~15 s, para os preços não pararem.
   ========================================================= */
const channel = "BroadcastChannel" in window ? new BroadcastChannel("pregao-live") : null;
const live = {
  leader: false,        // esta aba é a dona da conexão?
  remoteOn: false,      // (abas seguidoras) a líder está ao vivo?
  failures: 0,          // tentativas seguidas que falharam
  warned: false,        // já mostrou o aviso de falha?
  remoteSubs: new Set() // ativos pedidos pelas outras abas
};

function wsSymbols() {
  const own = state.list.map((i) => i.symbol).filter((s) => providerOf(s) !== "b3" && providerOf(s) !== "fx"); // [ALTERADO] + fx
  return [...new Set([...own, ...live.remoteSubs])];
}

// Está recebendo tempo real (por esta aba ou pela líder)?
function isLive() {
  if (live.leader) return !!state.ws && state.ws.readyState === WebSocket.OPEN;
  return live.remoteOn;
}

// Ponto de entrada: disputa a liderança; quem ganha conecta
function startLive() {
  if (!state.config.finnhubKey) { setWsStatus("off", "Sem chave"); return; }
  if (live.started) { connectWS(); return; } // já está na disputa: só pede reconexão
  live.started = true;
  if (!navigator.locks || !channel) { live.leader = true; connectWS(); return; }

  setWsStatus("wait", "Conectando…");
  // Fica na fila do "cadeado". Quando a aba líder fecha, a próxima assume sozinha.
  navigator.locks.request("pregao-ws", () => new Promise(() => {
    live.leader = true;
    connectWS();
  }));
  // Enquanto não é líder, pede à líder os ativos desta aba
  channel.postMessage({ type: "sub", symbols: wsSymbols() });
}

function connectWS() {
  if (!live.leader) { channel && channel.postMessage({ type: "reconnect" }); return; }
  state.config = load(STORAGE_CONFIG, state.config); // pega a chave mais nova (pode ter mudado em outra aba)
  if (!state.config.finnhubKey) { setWsStatus("off", "Sem chave"); return; }
  if (state.ws) { state.ws.onclose = null; state.ws.close(); }

  // Depois de 3 falhas mantém o aviso "Sem tempo real" enquanto tenta de novo
  if (live.failures < 3) setWsStatus("wait", "Conectando…");
  const ws = new WebSocket(`${FINNHUB_WS}?token=${encodeURIComponent(state.config.finnhubKey)}`);
  state.ws = ws;
  let opened = false;

  ws.onopen = () => {
    opened = true;
    state.wsRetry = 0;
    live.failures = 0;
    setWsStatus("on", "Ao vivo");
    const syms = wsSymbols();
    if (syms.length > WS_SYMBOL_LIMIT) toast(`O plano grátis transmite até ${WS_SYMBOL_LIMIT} ativos ao vivo.`);
    syms.slice(0, WS_SYMBOL_LIMIT).forEach(sendSub);
  };

  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.type === "trade" && Array.isArray(msg.data)) {
      for (const tr of msg.data) onTrade(tr.s, tr.p, tr.t, tr.v);
      channel && channel.postMessage({ type: "trades", data: msg.data }); // repassa às outras abas
    } else if (msg.type === "error") {
      toast(`Finnhub: ${msg.msg}`);
    }
  };

  ws.onclose = () => {
    if (!opened) live.failures++;
    if (live.failures >= 3 && !live.warned) {
      live.warned = true;
      toast("Não consegui conectar ao vivo na Finnhub. O mais comum: o Pregão aberto em outro lugar com a mesma chave " +
            "(o plano grátis permite 1 conexão). Enquanto isso, atualizo a cada ~15 s.", 9000);
    }
    setWsStatus("off", live.failures >= 3 ? "Sem tempo real · 15 s" : "Reconectando…");
    // Espera crescente: 3s, 6s, 12s… até 60s (tentar rápido demais faz a Finnhub bloquear)
    const wait = Math.min(60_000, 3000 * 2 ** state.wsRetry++);
    setTimeout(connectWS, wait);
  };
  ws.onerror = () => ws.close();
}

function sendSub(symbol) {
  if (state.ws && state.ws.readyState === WebSocket.OPEN)
    state.ws.send(JSON.stringify({ type: "subscribe", symbol }));
}

function subscribe(symbol) {
  if (providerOf(symbol) === "fx") return;            // [NOVO] moedas não passam pelo ao vivo da Finnhub
  if (live.leader) sendSub(symbol);
  else channel && channel.postMessage({ type: "sub", symbols: [symbol] });
}
function unsubscribe(symbol) {
  if (providerOf(symbol) === "fx") return;            // [NOVO]
  // Só a líder fala com a Finnhub, e só cancela se nenhuma outra aba pediu o ativo
  if (live.leader && !live.remoteSubs.has(symbol) && state.ws && state.ws.readyState === WebSocket.OPEN)
    state.ws.send(JSON.stringify({ type: "unsubscribe", symbol }));
}

// Mensagens entre as abas
function bindChannel() {
  if (!channel) return;
  channel.onmessage = ({ data: m }) => {
    if (m.type === "trades" && !live.leader) {
      for (const tr of m.data) onTrade(tr.s, tr.p, tr.t, tr.v);
    } else if (m.type === "status" && !live.leader) {
      live.remoteOn = m.kind === "on";
      setWsStatus(m.kind, m.kind === "on" ? "Ao vivo" : m.text);
    } else if (m.type === "sub" && live.leader) {
      m.symbols.forEach((s) => { live.remoteSubs.add(s); sendSub(s); });
      channel.postMessage({ type: "status", kind: isLive() ? "on" : "off", text: $("#ws-status .pill-text").textContent });
    } else if (m.type === "reconnect" && live.leader) {
      live.failures = 0; live.warned = false; state.wsRetry = 0;
      connectWS();
    }
  };
}

/* ---------- 5.1 [NOVO] Plano B: atualização pelo REST quando o ao vivo cai ---------- */
let pollRunning = false; // [CORRIGIDO] impede que um ciclo comece antes do anterior acabar
async function pollFallback() {
  if (pollRunning || isLive() || !state.config.finnhubKey || document.hidden) return;
  pollRunning = true;
  try { await pollFallbackRun(); } finally { pollRunning = false; }
}
async function pollFallbackRun() {
  const syms = state.list.map((i) => i.symbol).filter((s) => providerOf(s) === "us");
  for (const symbol of syms) {
    if (isLive()) return;
    try {
      const q = await finnhub("/quote", { symbol }, { background: true });
      if (q && q.c && state.data[symbol]) {
        const r = state.data[symbol];
        if (q.c !== r.price) onTrade(symbol, q.c, q.t ? q.t * 1000 : Date.now());
        r.status = "poll";
        markDirty(symbol);
      }
    } catch { /* tenta no próximo ciclo */ }
    // (a espera entre pedidos agora é feita pela janela da Finnhub)
  }
}

// Cada negócio fechado na bolsa chega aqui
function onTrade(symbol, price, ts, volume) {
  if (!state.data[symbol]) return;
  const r = state.data[symbol];
  r.prevPrice = r.price;
  r.price = price;
  r.lastTs = ts;
  r.status = "live";
  if (r.high != null && price > r.high) r.high = price;
  if (r.low != null && r.low > 0 && price < r.low) r.low = price;
  if (r.prevClose == null) r.prevClose = r.ticks.length ? r.ticks[0].p : price;
  pushTick(r, ts, price);
  r.flash = (r.prevPrice != null && price !== r.prevPrice) ? (price > r.prevPrice ? "up" : "down") : r.flash;
  markDirty(symbol);
}

function setWsStatus(kind, text) {
  if (live.leader && channel) channel.postMessage({ type: "status", kind, text });
  const el = $("#ws-status");
  el.className = `pill pill-${kind}`;
  el.querySelector(".pill-text").textContent = text;
}

/* =========================================================
   6. RENDERIZAÇÃO (agrupada por quadro para não travar)
   ========================================================= */
let rafPending = false;
function markDirty(symbol) {
  state.dirty.add(symbol);
  if (!rafPending) { rafPending = true; requestAnimationFrame(flush); }
}
function flush() {
  rafPending = false;
  for (const s of state.dirty) {
    updateCard(s);
    if (state.detail === s) updateDetail();
    emit("price", s); // [NOVO] alertas, carteira, ordenação
  }
  state.dirty.clear();
  $("#last-update").textContent = `Atualizado às ${fmtTime(Date.now())}`;
}

/* ---------- 6.1 Card ---------- */
function createCard(item) {
  const el = document.createElement("article");
  el.className = "card";
  el.tabIndex = 0;
  el.innerHTML = `
    <div class="card-top">
      <div class="logo">${esc(displaySymbol(item.symbol).slice(0, 2))}</div>
      <div class="card-id">
        <div class="card-sym">${esc(displaySymbol(item.symbol))}</div>
        <div class="card-name">${esc(item.name || "—")}</div>
      </div>
      <span class="badge">…</span>
    </div>
    <div class="card-price-row">
      <span class="card-price">—</span>
      <span class="change flat">—</span>
    </div>
    <canvas class="spark"></canvas>
    <div class="card-foot"><span class="foot-l">—</span><span class="foot-r"></span></div>`;
  el.addEventListener("click", () => openDetail(item.symbol));
  el.addEventListener("keydown", (e) => { if (e.key === "Enter") openDetail(item.symbol); });

  state.cards[item.symbol] = {
    el,
    logo: el.querySelector(".logo"),
    name: el.querySelector(".card-name"),
    badge: el.querySelector(".badge"),
    price: el.querySelector(".card-price"),
    change: el.querySelector(".change"),
    spark: el.querySelector(".spark"),
    footL: el.querySelector(".foot-l"),
    footR: el.querySelector(".foot-r"),
    logoSet: false,
  };
  emit("cardCreated", item.symbol, el); // [NOVO]
  return el;
}

function badgeFor(symbol, r) {
  // [ALTERADO] sem chave não é erro: só falta configurar
  if (r.status === "err") return /chave/i.test(r.note) ? { text: "SEM CHAVE", cls: "" } : { text: "ERRO", cls: "err" };
  if (r.status === "delay") return { text: "B3 · ~30 MIN", cls: "delay" };
  if (providerOf(symbol) === "fx") return fxBadge(r); // [NOVO] js/moedas.js
  if (r.status === "live" && isLive()) return { text: "AO VIVO", cls: "live" };
  if (r.status === "poll" || (r.status === "live" && providerOf(symbol) === "us"))
    return { text: "A CADA 15 S", cls: "delay" }; // [NOVO] plano B quando o ao vivo cai
  if (providerOf(symbol) === "b3") return { text: r.note ? "AGUARDANDO" : "B3", cls: "" };
  // [NOVO] Fora do pregão americano mostra "FECHADO" em vez de "AGUARDANDO"
  if (providerOf(symbol) === "us" && state.usMarketOpen === false) return { text: "FECHADO", cls: "" };
  return { text: "AGUARDANDO", cls: "" };
}

function updateCard(symbol) {
  const c = state.cards[symbol];
  if (!c) return;
  const r = rec(symbol);

  // Logo
  if (!c.logoSet && r.profile && r.profile.logo) {
    c.logo.innerHTML = `<img src="${esc(r.profile.logo)}" alt="" loading="lazy" onerror="this.remove()">`;
    c.logoSet = true;
  }

  // Selo de status
  const b = badgeFor(symbol, r);
  c.badge.textContent = b.text;
  c.badge.className = `badge ${b.cls}`;

  // Preço + variação
  c.price.textContent = fmtPrice(r.price, symbol);
  c.price.classList.toggle("long", c.price.textContent.length > 12);
  const d = r.price != null && r.prevClose ? r.price - r.prevClose : null;
  const ch = fmtChange(d, d != null ? (d / r.prevClose) * 100 : null);
  c.change.textContent = ch.text;
  c.change.className = `change ${ch.cls}`;

  // Pisca verde/vermelho quando o preço muda
  if (r.flash && state.prefs.flash) { // [ALTERADO] dá para desligar nas Configurações
    c.price.classList.remove("flash-up", "flash-down");
    void c.price.offsetWidth; // reinicia a animação
    c.price.classList.add(r.flash === "up" ? "flash-up" : "flash-down");
    clearTimeout(c.flashTimer);
    c.flashTimer = setTimeout(() => c.price.classList.remove("flash-up", "flash-down"), 600);
    r.flash = null;
  }

  // Rodapé
  if (r.status === "err" || (r.status === "wait" && r.note && r.price == null)) { // [ALTERADO] mostra o motivo da espera
    c.footL.textContent = r.note;
    c.footR.textContent = "";
  } else {
    c.footL.textContent = r.fxDate && r.status === "fxdaily" ? `Cotação de ${fxDay(r.fxDate)}` // [NOVO] câmbio oficial é por dia
      : r.lastTs ? `Último: ${fmtTime(r.lastTs)}` : "—";
    c.footR.textContent = d != null ? `${d >= 0 ? "+" : "−"}${fmtPrice(Math.abs(d), symbol)}` : "";
  }

  drawSpark(c.spark, r);
  emit("card", symbol, c, r); // [NOVO]
}

/* ---------- 6.2 Mini gráfico do card ---------- */
function setupCanvas(canvas) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

function lineColor(r) {
  const css = getComputedStyle(document.documentElement);
  if (r.price == null || r.prevClose == null) return css.getPropertyValue("--muted");
  return css.getPropertyValue(r.price >= r.prevClose ? "--up" : "--down");
}

function drawSpark(canvas, r) {
  const { ctx, w, h } = setupCanvas(canvas);
  const pts = seriesFor(r, r.sparkRange || "1D"); // [ALTERADO] último pregão + ao vivo (moedas sem chave: 1 mês)
  const pad = 3;

  if (pts.length < 2) {
    // Sem histórico ainda: linha tracejada discreta
    ctx.strokeStyle = "rgba(125,133,146,.35)";
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();
    ctx.setLineDash([]);
    return;
  }
  let min = Infinity, max = -Infinity;
  for (const p of pts) { if (p.p < min) min = p.p; if (p.p > max) max = p.p; }
  if (min === max) { min -= 1e-9; max += 1e-9; }
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1;
  const x = (t) => ((t - t0) / (t1 - t0 || 1)) * w;
  const y = (p) => h - pad - ((p - min) / (max - min)) * (h - pad * 2);

  ctx.strokeStyle = lineColor(r);
  ctx.lineWidth = 1.6;
  ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(x(p.t), y(p.p)) : ctx.moveTo(x(p.t), y(p.p))));
  ctx.stroke();
}

/* =========================================================
   7. PAINEL DE DETALHES
   ========================================================= */
// [ALTERADO] Abre o painel de detalhes. Se o ativo NÃO está na lista, abre em
// modo "prévia": busca os dados, recebe o preço ao vivo enquanto estiver aberto
// e mostra o botão "Adicionar" em vez de "Remover".
function openDetail(symbol, name = "") {
  const inList = state.list.some((i) => i.symbol === symbol);
  state.detail = symbol;
  state.preview = inList ? null : { symbol, name: name || knownName(symbol) };
  $("#detail-overlay").hidden = false;
  document.body.style.overflow = "hidden";

  const p = providerOf(symbol);
  if (!inList) {
    rec(symbol);                                    // cria o registro temporário
    if (p !== "b3") subscribe(symbol);              // preço ao vivo durante a prévia
    if (p === "crypto") loadCryptoStats(symbol);
  }
  emit("detailOpen", symbol); // [NOVO] recursos montam suas seções do painel
  updateDetail();
  // Recarrega dados completos ao abrir
  if (p === "b3") loadB3(symbol);
  else if (p === "us") loadUS(symbol);
  else if (p === "fx") loadFxAsset(symbol);          // [NOVO] js/moedas.js
  loadHistory(symbol, state.chartRange, true); // [NOVO] gráfico do período escolhido
}

function closeDetail() {
  // [NOVO] Fechou a prévia sem adicionar: para de acompanhar e apaga os dados temporários
  const pv = state.preview;
  if (pv && !state.list.some((i) => i.symbol === pv.symbol)) {
    if (providerOf(pv.symbol) !== "b3") unsubscribe(pv.symbol);
    delete state.data[pv.symbol];
  }
  const closing = state.detail;
  state.preview = null;
  state.detail = null;
  if (closing) emit("detailClose", closing); // [NOVO]
  $("#detail-overlay").hidden = true;
  document.body.style.overflow = "";
  $("#d-tooltip").hidden = true;
}

// [NOVO] Botão do rodapé do painel: adiciona (prévia) ou remove (já na lista)
function detailAction() {
  const symbol = state.detail;
  if (!symbol) return;
  if (state.preview) {
    addSymbol(symbol, state.preview.name || (state.data[symbol]?.profile?.name ?? ""), { keepOpen: true });
    state.preview = null;
    emit("detailOpen", symbol); // [NOVO] remonta as seções (agora fora do modo prévia)
    updateDetail();
  } else {
    removeSymbol(symbol);
  }
}

function updateDetail() {
  const symbol = state.detail;
  if (!symbol) return;
  const r = rec(symbol);
  const item = state.list.find((i) => i.symbol === symbol) || state.preview || {};
  const prof = r.profile || {};

  // [NOVO] Botão muda conforme o modo (prévia → Adicionar / na lista → Remover)
  const btn = $("#d-action");
  btn.textContent = state.preview ? "+ Adicionar à minha lista" : "Remover da lista";
  btn.className = state.preview ? "btn btn-primary d-action" : "btn btn-ghost danger d-action";
  $("#d-preview-tag").hidden = !state.preview;
  const provider = providerOf(symbol);

  $("#d-symbol").textContent = displaySymbol(symbol);
  $("#d-name").textContent = prof.name || item.name || "—";
  $("#d-logo").innerHTML = prof.logo
    ? `<img src="${esc(prof.logo)}" alt="" onerror="this.remove()">`
    : esc(displaySymbol(symbol).slice(0, 2));

  const priceEl = $("#d-price");
  priceEl.textContent = fmtPrice(r.price, symbol);

  const d = r.price != null && r.prevClose ? r.price - r.prevClose : null;
  const ch = fmtChange(d, d != null ? (d / r.prevClose) * 100 : null);
  const chEl = $("#d-change");
  chEl.textContent = d != null ? `${ch.text}  (${d >= 0 ? "+" : "−"}${fmtPrice(Math.abs(d), symbol)})` : "—";
  chEl.className = `change ${ch.cls}`;

  const src = {
    us: r.status === "live" ? "● Ao vivo pela Finnhub — cada negócio aparece na hora." : "Finnhub · aguardando o próximo negócio (o mercado dos EUA pode estar fechado).",
    crypto: r.status === "live" ? "● Ao vivo pela Finnhub (Binance) — 24h por dia." : "Aguardando negociações…",
    b3: "brapi · plano grátis com atraso de ~30 min. Atualiza a cada 2 min.",
    fx: fxSourceText(r),                              // [NOVO] js/moedas.js
  }[provider];
  // [ALTERADO] Avisa quando o valor está convertido
  const from = currencyOf(symbol), to = targetCurrency(symbol);
  const fxNote = from !== to
    ? ` Convertido de ${from} para ${to} pelo câmbio de referência${state.fxDate ? ` de ${state.fxDate.split("-").reverse().join("/")}` : ""}.`
    : "";
  const ultimo = r.status === "fxdaily" ? "" : ` Último: ${fmtTime(r.lastTs)}.`; // [NOVO] cotação diária já diz a data no texto
  $("#d-source").textContent = r.status === "err" ? `⚠ ${r.note}` : `${src}${ultimo}${fxNote}`;

  // Estatísticas
  const refLabel = provider === "crypto" ? "Preço 24h atrás" : provider === "fx" ? "Cotação anterior" : "Fechamento anterior";
  const stats = [
    ["Abertura", fmtPrice(r.open, symbol)],
    [refLabel, fmtPrice(r.prevClose, symbol)],
    ["Máxima", fmtPrice(r.high, symbol)],
    ["Mínima", fmtPrice(r.low, symbol)],
  ];
  if (provider === "fx") for (let i = stats.length - 1; i >= 0; i--) if (stats[i][1] === "—") stats.splice(i, 1); // [NOVO] câmbio oficial não tem abertura/máx/mín
  if (prof.marketCap) stats.push(["Valor de mercado", fmtBig(prof.marketCap, symbol)]);
  if (r.volume) stats.push(["Volume", fmtNum(r.volume, 0)]);
  $("#d-stats").innerHTML = stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");

  // Perfil
  const rows = [
    ["Setor", prof.industry], ["Bolsa", prof.exchange], ["País", prof.country], ["IPO", prof.ipo],
  ].filter(([, v]) => v);
  let html = rows.map(([k, v]) => `<div class="row"><span>${k}</span><span>${esc(v)}</span></div>`).join("");
  if (prof.web && safeUrl(prof.web) !== "#") html += `<div class="row"><span>Site</span><a href="${esc(safeUrl(prof.web))}" target="_blank" rel="noopener">${esc(prof.web.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""))}</a></div>`;
  $("#d-profile").innerHTML = html;

  drawDetailChart();
  emit("detail", symbol, r); // [NOVO]
}

/* ---------- 7.1 Gráfico grande com mira e tooltip ---------- */
const chartState = { hoverX: null, geom: null };

function drawDetailChart() {
  const symbol = state.detail;
  if (!symbol) return;
  const r = rec(symbol);
  const canvas = $("#d-chart");
  const { ctx, w, h } = setupCanvas(canvas);
  const range = state.chartRange;                 // [NOVO] período escolhido
  const pts = seriesFor(r, range);
  const hs = r.hist && r.hist[range];
  const empty = $("#d-chart-empty");

  // [NOVO] botões de período: marca o ativo
  document.querySelectorAll("#range-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.r === range));

  if (pts.length < 2) {
    empty.hidden = false;
    empty.textContent = (hs && hs.loading) ? "Carregando gráfico…"
      : (hs && hs.err) ? hs.err
      : (providerOf(symbol) === "us" && state.usMarketOpen === false)
        ? "Mercado dos EUA fechado. O gráfico começa a se formar quando o pregão abrir."
        : "Aguardando negociações ao vivo… o gráfico vai se formando a cada negócio.";
    chartState.geom = null;
    return;
  }
  empty.hidden = true;
  const daily = range !== "1D";

  const padL = 12, padR = 70, padT = 16, padB = 24;
  let min = Infinity, max = -Infinity;
  for (const p of pts) { if (p.p < min) min = p.p; if (p.p > max) max = p.p; }
  if (!daily && r.prevClose && r.prevClose > min - (max - min) && r.prevClose < max + (max - min)) {
    min = Math.min(min, r.prevClose); max = Math.max(max, r.prevClose);
  }
  const span = (max - min) || max * 0.001 || 1;
  min -= span * 0.08; max += span * 0.08;
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t;
  const x = (t) => padL + ((t - t0) / (t1 - t0 || 1)) * (w - padL - padR);
  const y = (p) => padT + (1 - (p - min) / (max - min)) * (h - padT - padB);
  chartState.geom = { pts, x, y, padL, padR, padT, padB, w, h, symbol, daily };

  const css = getComputedStyle(document.documentElement);
  const muted = css.getPropertyValue("--muted");
  const border = css.getPropertyValue("--border");

  // Grade horizontal discreta + rótulos de preço (eixo à direita)
  ctx.font = "11px JetBrains Mono, monospace";
  ctx.fillStyle = muted;
  ctx.textBaseline = "middle";
  // [CORRIGIDO] casas decimais pelo tamanho do passo do eixo: o peso argentino (R$ 0,0035)
  // mostrava "0,004 · 0,004 · 0,004", porque 3 casas não bastavam para ver a diferença
  const passoEixo = Math.abs(convert(max, symbol) - convert(min, symbol)) / 3;
  const casasEixo = (cv) => Math.min(8, Math.max(cv < 10 ? 3 : 2, passoEixo > 0 ? Math.ceil(-Math.log10(passoEixo)) + 1 : 0));
  for (let i = 0; i <= 3; i++) {
    const v = min + ((max - min) * i) / 3;
    const yy = y(v);
    ctx.strokeStyle = border; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(w - padR, yy); ctx.stroke();
    const cv = convert(v, symbol); // [ALTERADO] eixo do gráfico na moeda escolhida
    ctx.fillText(fmtNum(cv, casasEixo(cv)), w - padR + 8, yy);
  }
  // Rótulos de tempo (início e fim) — [ALTERADO] data no 1M/3M, hora no 1D
  ctx.textBaseline = "alphabetic";
  const tl = (t) => daily
    ? new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })
    : new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  ctx.fillText(tl(t0), padL, h - 7);
  const endLbl = tl(t1);
  ctx.fillText(endLbl, w - padR - ctx.measureText(endLbl).width, h - 7);

  // Linha de referência (fechamento anterior) — só no 1D
  if (!daily && r.prevClose) {
    ctx.strokeStyle = muted; ctx.globalAlpha = .6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(padL, y(r.prevClose)); ctx.lineTo(w - padR, y(r.prevClose)); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 1;
  }

  // Linha de preço — [ALTERADO] no 1M/3M a cor compara o primeiro com o último ponto
  const css2 = getComputedStyle(document.documentElement);
  const color = daily
    ? css2.getPropertyValue(pts[pts.length - 1].p >= pts[0].p ? "--up" : "--down")
    : lineColor(r);
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = "round";
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(x(p.t), y(p.p)) : ctx.moveTo(x(p.t), y(p.p))));
  ctx.stroke();

  // Ponto atual com anel
  const last = pts[pts.length - 1];
  ctx.fillStyle = css.getPropertyValue("--bg");
  ctx.beginPath(); ctx.arc(x(last.t), y(last.p), 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x(last.t), y(last.p), 4, 0, Math.PI * 2); ctx.fill();

  // Mira (hover)
  if (chartState.hoverX != null) drawCrosshair(ctx);
}

function nearestPoint(px) {
  const g = chartState.geom;
  let best = null, bestD = Infinity;
  for (const p of g.pts) {
    const d = Math.abs(g.x(p.t) - px);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

function drawCrosshair(ctx) {
  const g = chartState.geom;
  if (!g) return;
  const p = nearestPoint(chartState.hoverX);
  if (!p) return;
  const css = getComputedStyle(document.documentElement);
  const xx = g.x(p.t), yy = g.y(p.p);
  ctx.strokeStyle = css.getPropertyValue("--border-strong");
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(xx, g.padT); ctx.lineTo(xx, g.h - g.padB); ctx.stroke();
  ctx.fillStyle = css.getPropertyValue("--text");
  ctx.beginPath(); ctx.arc(xx, yy, 4, 0, Math.PI * 2); ctx.fill();

  const tip = $("#d-tooltip");
  const when = g.daily ? new Date(p.t).toLocaleDateString("pt-BR") : fmtTime(p.t); // [ALTERADO]
  tip.innerHTML = `<b>${fmtPrice(p.p, g.symbol)}</b><br><span class="muted">${when}</span>`;
  tip.hidden = false;
  const tw = tip.offsetWidth;
  tip.style.left = `${Math.min(Math.max(xx - tw / 2, 4), g.w - tw - 4)}px`;
  tip.style.top = `${Math.max(yy - 52, 4)}px`;
}

// [NOVO] Botões de período do gráfico
function bindRangeTabs() {
  $("#range-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-r]");
    if (!b || !state.detail) return;
    state.chartRange = b.dataset.r;
    loadHistory(state.detail, state.chartRange, true);
    drawDetailChart();
  });
}

function bindChartHover() {
  const canvas = $("#d-chart");
  canvas.addEventListener("pointermove", (e) => {
    const rect = canvas.getBoundingClientRect();
    chartState.hoverX = e.clientX - rect.left;
    drawDetailChart();
  });
  canvas.addEventListener("pointerleave", () => {
    chartState.hoverX = null;
    $("#d-tooltip").hidden = true;
    drawDetailChart();
  });
}

/* =========================================================
   8. LISTA DE ACOMPANHAMENTO
   ========================================================= */
function setName(symbol, name) {
  const item = state.list.find((i) => i.symbol === symbol);
  // [CORRIGIDO] não troca um nome bom (ex.: "Petrobras") pelo próprio código ("PETR4")
  if (item && name && item.name !== name && name.toUpperCase() !== displaySymbol(symbol)) {
    item.name = name;
    save(STORAGE_LIST, state.list);
    const c = state.cards[symbol];
    if (c) c.name.textContent = name;
  }
}

// Preenche nomes conhecidos (atalhos e criptos) quando o item não tem nome
function knownName(symbol) {
  const k = [...QUICK, ...CRYPTOS].find((q) => q.symbol === symbol);
  return k ? k.name : "";
}

function renderList() {
  state.list.forEach((i) => { if (!i.name) i.name = knownName(i.symbol); });
  const wrap = $("#watchlist");
  wrap.innerHTML = "";
  state.cards = {};
  state.list.forEach((item) => wrap.appendChild(createCard(item)));
  $("#empty-state").hidden = state.list.length > 0;
  state.list.forEach((i) => markDirty(i.symbol));
}

function addSymbol(symbol, name = "", opts = {}) {
  symbol = symbol.trim().toUpperCase();
  if (!symbol) return;
  if (state.list.some((i) => i.symbol === symbol)) {
    toast(`${displaySymbol(symbol)} já está na sua lista.`);
    if (!opts.keepOpen) openDetail(symbol);
    return;
  }
  const item = { symbol, name: name || knownName(symbol) };
  state.list.unshift(item);
  save(STORAGE_LIST, state.list);
  $("#watchlist").prepend(createCard(item));
  $("#empty-state").hidden = true;
  const hadPreview = !!state.data[symbol];        // [NOVO] veio da prévia: aproveita os dados
  rec(symbol);
  if (!hadPreview) fetchInitial(symbol);
  loadHistory(symbol, "1D"); // [NOVO] mini-gráfico do card
  markDirty(symbol);
  if (providerOf(symbol) !== "b3") subscribe(symbol);
  toast(`${displaySymbol(symbol)} adicionado.`);
  emit("listChanged"); // [NOVO]
}

function removeSymbol(symbol) {
  state.list = state.list.filter((i) => i.symbol !== symbol);
  save(STORAGE_LIST, state.list);
  const c = state.cards[symbol];
  if (c) c.el.remove();
  delete state.cards[symbol];
  delete state.data[symbol];
  if (providerOf(symbol) !== "b3") unsubscribe(symbol);
  $("#empty-state").hidden = state.list.length > 0;
  closeDetail();
  emit("listChanged"); // [NOVO]
}

function fetchInitial(symbol) {
  const p = providerOf(symbol);
  if (p === "us") return loadUS(symbol);
  if (p === "b3") return loadB3(symbol);
  if (p === "fx") return loadFxAsset(symbol);        // [NOVO]
  return loadCryptoStats(symbol);
}

/* =========================================================
   9. BUSCA (Finnhub + brapi + criptos)
   ========================================================= */
let searchSeq = 0;
const brapiSearchCache = new Map(); // [NOVO] busca → resultados da brapi (5 min)
let activeIdx = -1;
let currentResults = [];

async function runSearch(q) {
  const seq = ++searchSeq;
  const box = $("#search-results");
  if (q.length < 1) { box.hidden = true; return; }

  box.hidden = false;
  box.innerHTML = `<li class="r-info">Buscando…</li>`;

  const ql = q.toLowerCase();
  const tasks = [];

  // a) Finnhub: ações do mundo inteiro (EUA têm tempo real no plano grátis)
  if (state.config.finnhubKey) {
    tasks.push(
      finnhub("/search", { q }).then((j) =>
        (j.result || [])
          .filter((r) => r.symbol && (!r.symbol.includes(".") || /\.SA$/.test(r.symbol) || /^[A-Z]+\.[A-Z]$/.test(r.symbol)))
          .slice(0, 12)
          .map((r) => ({ symbol: r.symbol, name: r.description, tag: /\.SA$/.test(r.symbol) ? "B3" : ({ "Common Stock": "Ação", "ETP": "ETF" }[r.type] || r.type || "EUA") }))
      ).catch(() => [])
    );
  }
  // b) brapi: ações, FIIs e BDRs da B3
  // [ALTERADO] só a partir de 2 letras, com cache de 5 min por busca e respeitando a pausa de limite
  const bkey = ql;
  const bcached = brapiSearchCache.get(bkey);
  if (bcached && Date.now() - bcached.at < 300_000) {
    tasks.push(Promise.resolve(bcached.items.map((x) => ({ ...x }))));
  } else if (q.length >= 2 && Date.now() >= brapiPausedUntil) {
    tasks.push(
      brapi("/quote/list", { search: q, limit: 8 }).then((j) => {
        // a lista da brapi já traz preço e variação — aproveita sem gastar requisição
        const items = (j.stocks || []).map((s) => ({ symbol: `${s.stock}.SA`, name: s.name, tag: "B3", price: s.close, pct: s.change }));
        brapiSearchCache.set(bkey, { items, at: Date.now() });
        return items.map((x) => ({ ...x }));
      }).catch(() => []) // [ALTERADO] a pausa no 429 agora é feita pela fila da brapi
    );
  }
  // [NOVO] d) Moedas de outros países (Frankfurter: ~160 moedas + metais) — js/moedas.js
  tasks.push(fxSearch(q).catch(() => []));
  // c) Criptos (lista local)
  tasks.push(Promise.resolve(
    CRYPTOS.filter((c) => c.name.toLowerCase().includes(ql) || c.symbol.toLowerCase().includes(ql))
  ));

  const groups = await Promise.all(tasks);
  if (seq !== searchSeq) return; // chegou uma busca mais nova

  // Junta e remove repetidos
  const seen = new Map();
  currentResults = groups.flat().filter((r) => {
    const k = r.symbol.toUpperCase();
    if (seen.has(k)) {
      // [ALTERADO] repetido: aproveita o preço que veio da outra fonte
      const kept = seen.get(k);
      if (kept.price == null && r.price != null) { kept.price = r.price; kept.pct = r.pct; }
      return false;
    }
    seen.set(k, r); return true;
  });

  // Prioriza código exato
  const qu = q.toUpperCase();
  currentResults.sort((a, b) =>
    (displaySymbol(b.symbol) === qu) - (displaySymbol(a.symbol) === qu));

  activeIdx = currentResults.length ? 0 : -1;
  renderResults(q);
  loadResultQuotes(seq); // [NOVO] busca o preço de cada resultado
}

// [ALTERADO] Cada resultado agora mostra o preço, a variação do dia e um botão de adicionar
function renderResults(q) {
  const box = $("#search-results");
  if (!currentResults.length) {
    box.innerHTML = `<li class="r-info">Nada encontrado para “${esc(q)}”.${state.config.finnhubKey ? "" : " Configure a chave da Finnhub para buscar ações dos EUA."}</li>`;
    return;
  }
  box.innerHTML = currentResults.map((r, i) => {
    const inList = state.list.some((x) => x.symbol === r.symbol);
    return `
    <li data-i="${i}" class="${i === activeIdx ? "active" : ""}">
      <div class="r-main">
        <span class="r-sym">${esc(displaySymbol(r.symbol))}</span>
        <span class="r-name">${esc(r.name)}</span>
        <span class="r-tag">${esc(r.tag)}</span>
      </div>
      <div class="r-quote" data-q="${i}">${resultQuoteHtml(r)}</div>
      <button type="button" class="r-add ${inList ? "added" : ""}" data-add="${i}"
        title="${inList ? "Já está na sua lista — clique para ver detalhes" : "Adicionar à minha lista"}">
        ${inList ? "✓ Na lista" : "+ Adicionar"}
      </button>
    </li>`;
  }).join("");
}

// Preço + variação de um resultado (ou "carregando…" / "—")
function resultQuoteHtml(r) {
  const own = state.data[r.symbol];                 // se já está na lista, usa o preço ao vivo
  const price = own && own.price != null ? own.price : r.price;
  let pct = r.pct;
  if (own && own.price != null && own.prevClose) pct = ((own.price - own.prevClose) / own.prevClose) * 100;
  if (price == null) return r.loading ? `<span class="muted">carregando…</span>` : `<span class="muted">—</span>`;
  const ch = fmtChange(pct ?? 0, pct);
  return `<span class="r-price">${fmtPrice(price, r.symbol)}</span>` +
         (pct != null ? `<span class="change ${ch.cls}">${ch.text}</span>` : "");
}

// [NOVO] Busca as cotações dos resultados (com cache de 60 s para não estourar o limite)
const quoteCache = new Map(); // symbol → { price, pct, at }
const MAX_RESULT_QUOTES = 8;  // só os primeiros resultados (limite de 60 req/min da Finnhub)

async function loadResultQuotes(seq) {
  const jobs = currentResults.slice(0, MAX_RESULT_QUOTES).map(async (r, i) => {
    if (r.price != null || state.data[r.symbol]?.price != null) return;   // já tem preço
    const cached = quoteCache.get(r.symbol);
    if (cached && Date.now() - cached.at < 60_000) { Object.assign(r, cached); return paintQuote(i, seq); }

    const p = providerOf(r.symbol);
    if (p === "b3" || p === "fx" || !state.config.finnhubKey) return; // B3 sem preço na lista: evita gastar a brapi (moedas já vêm com preço)
    r.loading = true; paintQuote(i, seq);
    try {
      const q = await finnhub("/quote", { symbol: r.symbol });
      if (q && q.c) {
        r.price = q.c;
        r.pct = q.pc ? ((q.c - q.pc) / q.pc) * 100 : null;
        quoteCache.set(r.symbol, { price: r.price, pct: r.pct, at: Date.now() });
      }
    } catch { /* sem acesso / limite: fica "—" */ }
    r.loading = false;
    paintQuote(i, seq);
  });
  await Promise.all(jobs);
}

// Atualiza só o preço daquela linha (sem redesenhar a lista inteira)
function paintQuote(i, seq) {
  if (seq !== searchSeq) return;                    // busca antiga
  const el = document.querySelector(`#search-results [data-q="${i}"]`);
  if (el) el.innerHTML = resultQuoteHtml(currentResults[i]);
}

// [NOVO] Abre o painel do resultado para ver antes de adicionar
function previewResult(i) {
  const r = currentResults[i];
  if (!r) return;
  $("#search-results").hidden = true;
  $("#search-input").blur();
  // Mostra na hora o preço que já veio na busca, enquanto o resto carrega
  if (r.price != null && !state.list.some((x) => x.symbol === r.symbol)) {
    const d = rec(r.symbol);
    if (d.price == null) d.price = r.price;
  }
  openDetail(r.symbol, r.name);
}

// [ALTERADO] Adiciona sem fechar a busca — dá pra adicionar várias seguidas
function pickResult(i) {
  const r = currentResults[i];
  if (!r) return;
  if (state.list.some((x) => x.symbol === r.symbol)) {
    $("#search-results").hidden = true;
    openDetail(r.symbol);
    return;
  }
  addSymbol(r.symbol, r.name);
  if (r.price != null) {                            // já mostra o preço no card novo
    const d = rec(r.symbol);
    if (d.price == null) { d.price = r.price; markDirty(r.symbol); }
  }
  renderResults($("#search-input").value);
}

function bindSearch() {
  const input = $("#search-input");
  let debounce;
  input.addEventListener("input", () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => runSearch(input.value.trim()), 280);
  });
  input.addEventListener("keydown", (e) => {
    const box = $("#search-results");
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!currentResults.length) return;
      activeIdx = (activeIdx + (e.key === "ArrowDown" ? 1 : -1) + currentResults.length) % currentResults.length;
      renderResults(input.value);
      box.querySelector(".active")?.scrollIntoView({ block: "nearest" });
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (activeIdx >= 0 && !box.hidden) previewResult(activeIdx); // [ALTERADO] Enter abre a prévia
      else if (input.value.trim()) addSymbol(input.value.trim()); // código digitado direto
    } else if (e.key === "Escape") {
      box.hidden = true; input.blur();
    }
  });
  // [ALTERADO] só o botão adiciona; clicar na linha apenas seleciona
  $("#search-results").addEventListener("mousedown", (e) => {
    const li = e.target.closest("li[data-i]");
    if (!li) return;
    e.preventDefault();                               // não deixa a busca fechar
    const btn = e.target.closest("[data-add]");
    if (btn) { pickResult(+btn.dataset.add); return; }
    previewResult(+li.dataset.i);                   // [ALTERADO] clicar na linha abre a prévia
  });
  input.addEventListener("blur", () => setTimeout(() => ($("#search-results").hidden = true), 120));
  input.addEventListener("focus", () => { if (currentResults.length && input.value) $("#search-results").hidden = false; });
}

/* =========================================================
   10. STATUS DO MERCADO (EUA)
   ========================================================= */
async function loadMarketStatus() {
  const el = $("#market-status");
  if (!state.config.finnhubKey) { el.textContent = "Mercado: —"; return; }
  try {
    const s = await finnhub("/stock/market-status", { exchange: "US" }, { background: true });
    const label = s.isOpen
      ? (s.session === "pre-market" ? "Pré-mercado" : s.session === "post-market" ? "After-market" : "Aberto")
      : (s.holiday ? `Feriado (${s.holiday})` : "Fechado");
    el.textContent = `EUA: ${label}`;
    state.usMarketOpen = !!s.isOpen; // [NOVO] usado no selo dos cards
    redrawAll();
  } catch { el.textContent = "Mercado: —"; }
}

/* =========================================================
   10.1 [NOVO] CÂMBIO E SELETOR DE MOEDA
   ========================================================= */
async function loadFx() {
  for (const api of FX_APIS) {
    try {
      const res = await fetch(api.url);
      if (!res.ok) continue;
      const j = await res.json();
      const rates = api.pick(j);
      if (!rates || !rates.BRL) continue;
      state.fx = rates;
      state.fxDate = api.date(j) || null;
      updateCurrencyOptions();
      redrawAll();
      return;
    } catch { /* tenta a próxima API */ }
  }
  // Nenhuma API respondeu: volta para a moeda original
  if (state.currency !== "orig") toast("Não consegui carregar o câmbio — mostrando a moeda original.");
  updateCurrencyOptions();
}

// Desativa no seletor as moedas que a API de câmbio não trouxe
function updateCurrencyOptions() {
  const sel = $("#currency-select");
  [...sel.options].forEach((o) => { o.disabled = o.value !== "orig" && !state.fx[o.value]; });
}

// Redesenha todos os cards e o painel aberto
function redrawAll() {
  state.list.forEach((i) => markDirty(i.symbol));
}

function bindCurrency() {
  const sel = $("#currency-select");
  sel.innerHTML = CURRENCIES.map((c) => `<option value="${c.code}" data-hint="${esc(c.name)}">${esc(c.label)}</option>`).join(""); // [ALTERADO] + data-hint
  sel.value = CURRENCIES.some((c) => c.code === state.currency) ? state.currency : "orig";
  sel.addEventListener("change", () => {
    state.currency = sel.value;
    save(STORAGE_CCY, state.currency);
    redrawAll();
  });
}

/* =========================================================
   11. ATUALIZAÇÕES PERIÓDICAS
   ========================================================= */
function startTimers() {
  state.timers.forEach(clearInterval);
  state.timers = [];

  // Ações dos EUA: o WS dá o preço, o REST atualiza máx/mín/fechamento.
  // Respeita o limite de 60 req/min: espaça de acordo com o tamanho da lista.
  let usRunning = false; // [CORRIGIDO] sem ciclos sobrepostos
  const usLoop = async () => {
    if (usRunning || document.hidden) return;
    usRunning = true;
    try {
      const us = state.list.filter((i) => providerOf(i.symbol) === "us");
      for (const i of us) await loadUS(i.symbol, true); // fundo: cede a vez
    } finally { usRunning = false; }
  };
  state.timers.push(setInterval(usLoop, 90_000));

  // B3 (com atraso) a cada 2 min
  state.timers.push(setInterval(() => {
    state.list.filter((i) => providerOf(i.symbol) === "b3").forEach((i) => loadB3(i.symbol));
  }, (state.prefs.b3PollMin || 2) * 60_000)); // [ALTERADO] intervalo escolhido nas Configurações

  // Cripto: variação 24h
  state.timers.push(setInterval(() => {
    state.list.filter((i) => providerOf(i.symbol) === "crypto").forEach((i) => loadCryptoStats(i.symbol));
  }, CRYPTO_STATS_MS));

  // Status do mercado a cada 5 min
  state.timers.push(setInterval(loadMarketStatus, 300_000));

  // [NOVO] Plano B: se o ao vivo cair, atualiza ações dos EUA pelo REST a cada 15 s
  state.timers.push(setInterval(pollFallback, 15_000));

  // [NOVO] Câmbio a cada 1 hora
  state.timers.push(setInterval(loadFx, FX_REFRESH_MS));

  // [NOVO] Moedas da lista: a cada 5 min com a Twelve Data, senão a cada 1 h (cotação oficial é diária)
  state.timers.push(setInterval(() => {
    state.list.filter((i) => providerOf(i.symbol) === "fx").forEach((i) => loadFxAsset(i.symbol));
  }, state.config.twelveKey ? 5 * 60_000 : 60 * 60_000));
}

async function loadAll() {
  for (const item of state.list) {
    const p = providerOf(item.symbol);
    if (p === "b3") restoreB3Cache(item.symbol);   // [NOVO] mostra o último preço na hora
    fetchInitial(item.symbol);
    if (p === "us") await sleep(250);              // não estoura o limite
    if (p === "b3") await sleep(1500);             // [NOVO] brapi: uma de cada vez, com folga
  }
  // [NOVO] Mini-gráficos dos cards: último pregão (Twelve Data / ações de teste da brapi)
  for (const item of state.list) {
    const p = providerOf(item.symbol);
    if (p === "fx") { loadHistory(item.symbol, state.config.twelveKey ? "1D" : "1M"); continue; } // [NOVO]
    if (p === "b3" ? BRAPI_TEST.includes(displaySymbol(item.symbol)) : state.config.twelveKey)
      loadHistory(item.symbol, "1D");
  }
}

/* =========================================================
   12. CONFIGURAÇÕES
   ========================================================= */
function openSettings() {
  $("#finnhub-key").value = state.config.finnhubKey;
  $("#brapi-key").value = state.config.brapiKey;
  $("#twelve-key").value = state.config.twelveKey || ""; // [NOVO]
  $("#settings-overlay").hidden = false;
  setTimeout(() => $("#finnhub-key").focus(), 50);
}
function closeSettings() { $("#settings-overlay").hidden = true; }

function bindSettings() {
  $("#btn-settings").addEventListener("click", openSettings);
  $("#settings-cancel").addEventListener("click", closeSettings);
  $("#settings-overlay").addEventListener("click", (e) => { if (e.target.id === "settings-overlay") closeSettings(); });
  $("#settings-form").addEventListener("submit", (e) => {
    e.preventDefault();
    state.config.finnhubKey = $("#finnhub-key").value.trim();
    state.config.brapiKey = $("#brapi-key").value.trim();
    state.config.twelveKey = $("#twelve-key").value.trim(); // [NOVO]
    closeSettings();
    applyKeys();
  });
}

// [NOVO] Salva as chaves de state.config e reconecta tudo.
// Usada pelo "Salvar e conectar" e pelo guia de primeiros passos (js/boas-vindas.js).
function applyKeys() {
  Object.values(state.data).forEach((r) => (r.hist = {})); // recarrega gráficos com as chaves novas
  save(STORAGE_CONFIG, state.config);
  toast("Chaves salvas. Conectando…");
  live.failures = 0; live.warned = false; state.wsRetry = 0;
  startLive();
  loadMarketStatus();
  state.list.forEach((i) => { const r = rec(i.symbol); if (r.status === "err") r.status = "wait"; });
  loadAll();
  emit("keysChanged"); // [NOVO]
}

/* =========================================================
   13. INICIALIZAÇÃO
   ========================================================= */
function renderChips() {
  $("#quick-chips").innerHTML = QUICK.map((q) =>
    `<button class="chip" data-s="${q.symbol}" data-n="${esc(q.name)}">${esc(q.name)}</button>`).join("");
  $("#quick-chips").addEventListener("click", (e) => {
    const b = e.target.closest(".chip");
    if (b) addSymbol(b.dataset.s, b.dataset.n);
  });
}

function bindGlobal() {
  $("#detail-close").addEventListener("click", closeDetail);
  $("#detail-overlay").addEventListener("click", (e) => { if (e.target.id === "detail-overlay") closeDetail(); });
  $("#d-action").addEventListener("click", detailAction); // [ALTERADO] adicionar ou remover

  document.addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement.tagName !== "INPUT") { e.preventDefault(); $("#search-input").focus(); }
    if (e.key === "Escape") { closeDetail(); closeSettings(); }
  });

  // Redesenha gráficos se a janela mudar de tamanho
  let rz;
  window.addEventListener("resize", () => {
    clearTimeout(rz);
    rz = setTimeout(() => state.list.forEach((i) => markDirty(i.symbol)), 150);
  });

  // Ao voltar para a aba, recarrega tudo (o navegador pausa timers em segundo plano)
  // [ALTERADO] só recarrega se a aba ficou escondida por mais de 2 min
  // (antes recarregava a cada troca de aba e estourava o limite da brapi)
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (Date.now() - hiddenAt > 120_000) { loadAll(); loadMarketStatus(); }
  });
}

function init() {
  renderChips();
  bindSearch();
  bindSettings();
  bindGlobal();
  bindChartHover();
  bindRangeTabs(); // [NOVO]
  bindChannel();  // [NOVO] conversa entre abas abertas
  bindCurrency(); // [NOVO] monta o seletor de moeda
  loadFx();       // [NOVO] busca o câmbio
  renderList();

  if (!state.config.finnhubKey) {
    setWsStatus("off", "Sem chave");
    // [ALTERADO] sem chave: o guia de primeiros passos (js/boas-vindas.js) assume;
    // se ele não estiver carregado, abre as configurações como antes
    if (hooks.needKey && hooks.needKey.length) setTimeout(() => emit("needKey"));
    else openSettings();
  } else {
    startLive(); // [ALTERADO] antes era connectWS()
    loadMarketStatus();
  }
  loadAll();
  startTimers();
  emit("init"); // [NOVO] recursos extras começam aqui
}

document.addEventListener("DOMContentLoaded", init);
