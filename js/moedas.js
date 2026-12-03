/* =========================================================
   Pregão — Moedas de outros países (câmbio)
   ---------------------------------------------------------
   Euro, iene, libra, peso argentino… (cerca de 160 moedas) e
   metais (ouro, prata…) viram "ativos" da lista, como as ações.
   Símbolo interno: FX:EUR = quanto vale 1 euro, em reais.
   (Com a moeda do topo em US$, o app converte e mostra EUR/USD.)

   De onde vêm os dados (do mais simples ao mais rápido):
   1. Frankfurter v2 (api.frankfurter.dev) — SEM chave:
      cotação oficial de bancos centrais, 1 por dia útil,
      com histórico de anos (gráficos 1M e 3M).
   2. Twelve Data — se a pessoa tiver a chave opcional:
      cotação do mercado a cada 5 min e gráfico do dia (1D).
   3. Banco SQLite (js/banco.js): guarda os preços como guarda os
      das ações, para a mínima/máxima de 7 dias.
   ========================================================= */

/* ---------- 1. Configuração ---------- */
const FX2 = "https://api.frankfurter.dev/v2";
const FX_CACHE_MS = 60 * 60_000;            // a lista de cotações vale 1 h (a oficial muda 1x por dia)
const FX_RELATED = ["USD", "EUR", "GBP", "JPY", "ARS", "CNY", "CHF", "CAD"];

// Nomes em português das mais procuradas (as outras usam o nome em inglês da API)
const FX_NOMES = {
  USD: "Dólar americano", EUR: "Euro", GBP: "Libra esterlina", JPY: "Iene japonês", CNY: "Yuan chinês",
  CHF: "Franco suíço", CAD: "Dólar canadense", AUD: "Dólar australiano", NZD: "Dólar neozelandês",
  ARS: "Peso argentino", CLP: "Peso chileno", MXN: "Peso mexicano", COP: "Peso colombiano", UYU: "Peso uruguaio",
  PYG: "Guarani paraguaio", PEN: "Sol peruano", BOB: "Boliviano", VES: "Bolívar venezuelano",
  INR: "Rúpia indiana", KRW: "Won sul-coreano", HKD: "Dólar de Hong Kong", SGD: "Dólar de Singapura",
  RUB: "Rublo russo", TRY: "Lira turca", ZAR: "Rand sul-africano", ILS: "Shekel israelense",
  AED: "Dirham dos Emirados", SAR: "Riyal saudita", SEK: "Coroa sueca", NOK: "Coroa norueguesa",
  DKK: "Coroa dinamarquesa", PLN: "Zloty polonês", CZK: "Coroa tcheca", HUF: "Florim húngaro",
  THB: "Baht tailandês", IDR: "Rupia indonésia", PHP: "Peso filipino", EGP: "Libra egípcia", NGN: "Naira nigeriana",
  XAU: "Ouro (onça)", XAG: "Prata (onça)", XPT: "Platina (onça)", XPD: "Paládio (onça)",
};
// Apelidos que as pessoas digitam
const FX_APELIDOS = { dolar: "USD", dollar: "USD", ouro: "XAU", gold: "XAU", prata: "XAG", silver: "XAG" };

const semAcento = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const fxCode = (symbol) => symbol.slice(3);
const fxName = (code, en) => FX_NOMES[code] || en || code;
const fxDay = (iso) => iso.split("-").reverse().slice(0, 2).join("/"); // 2026-12-01 → 01/12

// Bandeira do país pelo código (EU→🇪🇺, JP→🇯🇵…); metais ganham uma moeda
function fxFlag(code) {
  if (/^X(AU|AG|PT|PD)$/.test(code)) return "🪙";
  const cc = code.slice(0, 2).toUpperCase();
  return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/* ---------- 2. Frankfurter ---------- */
async function fxGet(path) {
  const res = await fetch(`${FX2}${path}`);
  if (!res.ok) throw new Error(`FX_${res.status}`);
  return res.json();
}
const isoDate = (ms) => new Date(ms).toISOString().slice(0, 10);

// Catálogo de moedas (nome, tipo) — 1 pedido por visita, guardado na aba
let fxCatalogo = null;
function fxCatalog() {
  if (!fxCatalogo) {
    fxCatalogo = (async () => {
      try { const c = JSON.parse(sessionStorage.getItem("pregao.fxcat")); if (c) return c; } catch { /* sem cache */ }
      const list = (await fxGet("/currencies"))
        .filter((c) => (c.type === "currency" || c.type === "metal") && c.iso_code !== "BRL")
        .map((c) => ({ code: c.iso_code, en: c.name, type: c.type }));
      try { sessionStorage.setItem("pregao.fxcat", JSON.stringify(list)); } catch { /* cheio */ }
      return list;
    })();
    fxCatalogo.catch(() => { fxCatalogo = null; });
  }
  return fxCatalogo;
}

// Cotação de hoje de todas as moedas, em reais (1 pedido, vale 1 h)
let fxHoje = { at: 0, map: null };
async function fxLatestMap() {
  if (fxHoje.map && Date.now() - fxHoje.at < FX_CACHE_MS) return fxHoje.map;
  const rows = await fxGet("/rates?base=BRL");          // [{date, base:"BRL", quote:"EUR", rate: 0.16}]
  const map = {};
  for (const r of rows) if (r.rate > 0) map[r.quote] = 1 / r.rate; // 1 EUR = 1/0,16 reais
  fxHoje = { at: Date.now(), map };
  return map;
}

// Série diária de uma moeda em reais, desde `desde`
async function fxRows(code, desde) {
  const rows = await fxGet(`/rates?base=${encodeURIComponent(code)}&quotes=BRL&from=${desde}`);
  return rows.filter((r) => r.quote === "BRL" && r.rate > 0).sort((a, b) => a.date.localeCompare(b.date));
}

/* ---------- 3. Busca ---------- */
async function fxSearch(q) {
  const ql = semAcento(q.trim());
  if (ql.length < 2) return [];
  const cat = await fxCatalog();
  const alvo = FX_APELIDOS[ql];
  const achou = cat.filter((c) => {
    const code = c.code.toLowerCase();
    return code === ql || c.code === alvo || (ql.length <= 3 && code.startsWith(ql))
      || semAcento(fxName(c.code, c.en)).includes(ql) || semAcento(c.en).includes(ql);
  });
  // código exato e as mais conhecidas primeiro
  const peso = (c) => (c.code.toLowerCase() === ql || c.code === alvo ? 0 : FX_NOMES[c.code] ? 1 : 2);
  achou.sort((a, b) => peso(a) - peso(b));
  let hoje = {};
  try { hoje = await fxLatestMap(); } catch { /* sem preço: aparece "—" */ }
  return achou.slice(0, 6).map((c) => ({
    symbol: `FX:${c.code}`,
    name: fxName(c.code, c.en),
    tag: c.type === "metal" ? "Metal" : "Moeda",
    price: hoje[c.code] ?? null,
  }));
}

/* ---------- 4. Cotação de uma moeda da lista ---------- */
async function loadFxAsset(symbol) {
  const code = fxCode(symbol);
  const r = rec(symbol);
  r.profile = r.profile || { name: fxName(code) };
  r.sparkRange = state.config.twelveKey ? "1D" : "1M";

  // a) Twelve Data (mercado, a cada 5 min) — só com a chave
  if (state.config.twelveKey) {
    try {
      const q = await twelve({ __ep: "quote", symbol: `${code}/BRL` });
      if (q && q.close) {
        Object.assign(r, {
          price: +q.close, prevClose: +q.previous_close || null,
          open: +q.open || null, high: +q.high || null, low: +q.low || null,
          lastTs: (q.last_quote_at || q.timestamp || Date.now() / 1000) * 1000,
          status: "fxlive", note: "", fxDate: null,
        });
        markDirty(symbol);
        return;
      }
    } catch { /* par que a Twelve Data não tem, ou limite: usa a cotação oficial */ }
  }

  // b) Frankfurter (oficial, diária)
  try {
    const rows = await fxRows(code, isoDate(Date.now() - 14 * 864e5));
    if (!rows.length) throw new Error("vazio");
    const last = rows[rows.length - 1], prev = rows[rows.length - 2];
    Object.assign(r, {
      price: last.rate, prevClose: prev ? prev.rate : null,
      open: null, high: null, low: null,
      lastTs: Date.parse(`${last.date}T12:00:00Z`), fxDate: last.date,
      status: "fxdaily", note: "",
    });
  } catch {
    if (r.price == null) { r.status = "err"; r.note = "Não consegui a cotação desta moeda agora. Tento de novo em instantes."; }
  }
  markDirty(symbol);
}

// Histórico para o gráfico (chamado por loadHistory em app.js)
async function fxHistory(symbol, range, priority) {
  const code = fxCode(symbol);
  if (range === "1D") {
    if (!state.config.twelveKey) throw new Error("FX_1D");
    const j = await twelve({ symbol: `${code}/BRL`, interval: "15min", outputsize: 96 }, priority);
    const tz = j.meta && j.meta.exchange_timezone;
    return (j.values || []).map((v) => ({ t: zonedToUtc(v.datetime, tz), p: parseFloat(v.close) })).reverse();
  }
  const dias = range === "1M" ? 31 : 93;
  const rows = await fxRows(code, isoDate(Date.now() - dias * 864e5));
  return rows.map((x) => ({ t: Date.parse(`${x.date}T12:00:00Z`), p: x.rate }));
}

/* ---------- 5. Selo e texto da fonte ---------- */
function fxBadge(r) {
  if (r.status === "fxlive") return { text: "A CADA 5 MIN", cls: "delay" };
  if (r.status === "fxdaily") return { text: "OFICIAL · DIA", cls: "" };
  return { text: "AGUARDANDO", cls: "" };
}
function fxSourceText(r) {
  if (r.status === "fxlive") return "Twelve Data · cotação do mercado de câmbio, atualiza a cada 5 min.";
  if (r.status === "fxdaily") return `Cotação oficial de bancos centrais (Frankfurter) de ${r.fxDate.split("-").reverse().join("/")}. Muda 1 vez por dia útil.`;
  return "Buscando a cotação…";
}

/* ---------- 6. Painel: moedas relacionadas (como no Google Finanças) ---------- */
async function renderFxRelated(symbol) {
  const box = $("#d-related");
  if (!box) return;
  box.innerHTML = "";
  if (providerOf(symbol) !== "fx") return;
  const code = fxCode(symbol);
  const outras = FX_RELATED.filter((c) => c !== code).slice(0, 4);
  box.innerHTML = `<h4>Outras moedas</h4><div class="fx-rel">${outras.map((c) => `
      <button type="button" class="fx-card" data-fx="${c}">
        <span class="fx-flag">${fxFlag(c)}</span><b>${esc(c)}/${esc(targetCurrency(symbol))}</b>
        <span class="fx-p">…</span><span class="change flat">…</span>
      </button>`).join("")}</div>`;
  try {
    const rows = await fxGet(`/rates?base=BRL&quotes=${outras.join(",")}&from=${isoDate(Date.now() - 14 * 864e5)}`);
    if (state.detail !== symbol) return;
    for (const c of outras) {
      const serie = rows.filter((r) => r.quote === c && r.rate > 0).sort((a, b) => a.date.localeCompare(b.date));
      const el = box.querySelector(`[data-fx="${c}"]`);
      if (!el || !serie.length) continue;
      const agora = 1 / serie[serie.length - 1].rate, antes = serie.length > 1 ? 1 / serie[serie.length - 2].rate : null;
      const pct = antes ? ((agora - antes) / antes) * 100 : null;
      const ch = fmtChange(pct ?? 0, pct);
      el.querySelector(".fx-p").textContent = fmtPrice(agora, `FX:${c}`);
      const chEl = el.querySelector(".change");
      chEl.textContent = pct != null ? ch.text : "—";
      chEl.className = `change ${ch.cls}`;
    }
  } catch { /* sem internet: fica "…" */ }
}

/* ---------- 7. Ligações com o app ---------- */
on("cardCreated", (symbol) => {
  if (providerOf(symbol) !== "fx") return;
  const c = state.cards[symbol];
  if (c) { c.logo.textContent = fxFlag(fxCode(symbol)); c.logo.classList.add("fx-logo"); c.logoSet = true; }
  // sem nome salvo (ex.: backup antigo): mostra "Euro" em vez de "FX:EUR"
  const item = state.list.find((i) => i.symbol === symbol);
  if (c && item && (!item.name || item.name === symbol)) { item.name = fxName(fxCode(symbol)); c.name.textContent = item.name; }
});
on("detail", (symbol) => {
  if (providerOf(symbol) !== "fx") return;
  $("#d-logo").textContent = fxFlag(fxCode(symbol));
});
on("detailOpen", renderFxRelated);
on("init", () => {
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#d-related [data-fx]");
    if (b) { closeDetail(); openDetail(`FX:${b.dataset.fx}`); } // fecha a atual (limpa a prévia) e abre a outra
  });
});
