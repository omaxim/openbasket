/* openbasket landing page: fund search, fund view with its distribution
   charts, coverage, release and API sections. Reads the static JSON API
   described in docs/data-api.md (v1.1); the API base comes from
   <body data-api>, so the same page runs on fixtures locally. */
(() => {
  "use strict";

  const core = window.OpenbasketCore;
  const tm = window.OpenbasketTreemap;
  const { UNRESOLVED, ISIN_RE, SERIES_RE, compact, sum, isValidIsin, rowsOf, totals, topHoldings } = core;
  const body = document.body;
  const API = (body.dataset.api || "api/v1").replace(/\/+$/, "");
  const DOCS = (body.dataset.docs || "docs/").replace(/\/?$/, "/");
  const FIRST_ROWS = 100;
  const MAX_SUGGESTIONS = 8;
  const MAX_BARS = 8;
  const SOURCE_LABEL = {
    ishares: "iShares",
    spdr: "SPDR",
    tickerinside: "TickerInside",
    nport: "SEC N-PORT",
    security_master: "Security master",
    openfigi: "OpenFIGI",
  };
  /* Chart colours: a set of their own, led by a dark blue, so data never looks like a link. */
  const C = {
    data: "#2f5d7c", stone: "#b7bcc3", other: "#dfe2e6", paper2: "#f4f5f6", muted: "#5b616b", line: "#e2e4e8",
  };
  /* Shares in a strip: the data blue for the largest entry, then fading towards paper. Bars are all
     the data blue; "others" are stone and Unresolved is a dashed paper bar. */
  const SERIES = [C.data, "#557c97", "#7d9cb1", "#a5bccb", "#c6d4de", "#dde6ec"];
  /* Treemap blocks: categorical colours led by the data blue, dark enough for white labels.
     Unknown labels are stone; Unresolved is a pale grey of its own. */
  const PALETTE = ["#2f5d7c", "#b0702a", "#3f8264", "#6f5a9e", "#3a8fb5", "#a3527a", "#7a7f2e", "#5e6f8c",
    "#2c7d79", "#8a5a3c", "#4b6fae", "#9a6b1f"];
  /* Fixed colours, so a sector, region, asset class or main country looks the same in every fund.
     Other labels (smaller countries, sources, routes) take a palette colour picked from the label itself. */
  const FIXED_COLOURS = {
    sector: {
      "Information Technology": "#2f5d7c", Financials: "#b0702a", "Health Care": "#3f8264",
      "Consumer Discretionary": "#6f5a9e", "Communication Services": "#3a8fb5", Industrials: "#a3527a",
      "Consumer Staples": "#7a7f2e", Energy: "#5e6f8c", Utilities: "#2c7d79", "Real Estate": "#8a5a3c",
      Materials: "#4b6fae", "Government Bonds": "#9a6b1f", "Corporate Bonds": "#56606b",
    },
    region: {
      "North America": "#2f5d7c", Europe: "#b0702a", "Asia-Pacific": "#3f8264", "Latin America": "#6f5a9e",
      "Middle East & Africa": "#a3527a", "Other regions": "#8a5a3c",
    },
    country: {
      US: "#2f5d7c", GB: "#b0702a", JP: "#3f8264", CN: "#6f5a9e", FR: "#3a8fb5", DE: "#a3527a", CH: "#7a7f2e",
      CA: "#5e6f8c", IN: "#2c7d79", TW: "#8a5a3c", KR: "#4b6fae", AU: "#9a6b1f", NL: "#56606b", IE: "#4f8f6a",
    },
    asset: { Equity: "#2f5d7c", Bonds: "#b0702a", Cash: "#3f8264", Derivatives: "#6f5a9e", Funds: "#2c7d79", "Other assets": "#8a5a3c" },
  };
  /** The asset-class group of a row's asset class (equity, debt, short-term investment vehicle, ...). */
  function assetGroup(key) {
    const k = String(key || "").toLowerCase();
    if (/deriv|future|swap|forward|option/.test(k)) return "Derivatives";
    if (/^equity|^preferred|stock|share/.test(k)) return "Equity";
    if (/debt|bond|loan|asset-backed|mortgage|structured|fixed income|note/.test(k)) return "Bonds";
    if (/cash|money market|short-term|repurchase/.test(k)) return "Cash";
    if (/fund/.test(k)) return "Funds";
    return k ? "Other assets" : null;
  }
  /** The colour of label `key` in grouping `dim`: fixed where openbasket has one, else picked from the label. */
  function colourOf(dim, key) {
    const d = dim === "asset_class" ? "asset" : dim;
    const fixed = FIXED_COLOURS[d] || {};
    const k = d === "asset" ? (fixed[key] ? key : assetGroup(key)) : key;
    if (fixed[k]) return fixed[k];
    let hsh = 0;
    for (const ch of String(key)) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
    return PALETTE[hsh % PALETTE.length];
  }
  const TM = { unknown: "#b7bcc3", unresolved: "#dfe2e6", paper: "#ffffff", ink: "#15171a", ink2: "#3a3f46", muted: "#5b616b" };
  const TM_DIMS = [
    { id: "sector", label: "Sector", short: "Sector", all: "All sectors" },
    { id: "region", label: "Region", short: "Region", all: "All regions" },
    { id: "country", label: "Country", short: "Country", all: "All countries" },
    { id: "asset", label: "Asset class", short: "Asset class", all: "All asset classes" },
    { id: "source", label: "Source", short: "Source", all: "All sources" },
    { id: "route", label: "By route", short: "Route", all: "All routes" },
  ];
  /* Status flags (data-api.md, Status), in plain words. */
  const STATUS = {
    ok: ["OK", "The lines add up to about 100% of net assets and most of it resolves to securities with an ISIN."],
    partial: ["Partial", "The source's lines are well under 100% of net assets, or less than 90% resolves to securities with an ISIN. The note says why."],
    over_100: ["Over 100%", "The lines add up to more than 105% of net assets, for example with borrowing or trades not yet settled. Nothing is rescaled."],
    leveraged: ["Leveraged", "A leveraged or inverse fund, or lines far from 100%: the weights are market values, not economic exposure."],
    no_holdings: ["No holdings", "The source lists this fund, but no holdings could be read from it."],
    local_only: ["Run locally", "The holdings come from a source whose terms do not allow republishing them. Run openbasket yourself to see them."],
    stand_in: ["Stand-in", "Not this fund's own holdings: these are the public SEC filing of a US fund named after the same index, shown because this fund's own holdings cannot be published here."],
    error: ["Error", "The build could not read this fund's holdings. The note says what went wrong."],
    no_match: ["Not matched", "No source could be matched to this fund."],
  };
  const RUN_LOCALLY = "running-locally.html";
  const REPO = "https://github.com/omaxim/openbasket.git";

  const state = {
    meta: null, sources: {}, index: null, indexPromise: null, fund: null, token: 0,
    shownId: null, redrawTable: null,
  };

  /* ---------- small helpers ---------- */

  const $ = (sel, el = document) => el.querySelector(sel);
  const SVG_NS = "http://www.w3.org/2000/svg";

  function safeUrl(u) {
    if (!u || typeof u !== "string") return null;
    try {
      const url = new URL(u, location.href);
      return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
    } catch (e) {
      return null;
    }
  }

  /** Build an element. Text goes in as text nodes, never as HTML. */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "href") {
        const url = safeUrl(v);
        if (url) el.setAttribute("href", url);
      } else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  /** An SVG element with attributes. */
  function s(tag, attrs, ...children) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
    for (const c of children.flat(Infinity)) if (c != null) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return el;
  }

  const ext = (href, text) => h("a", { href, rel: "noopener" }, text);

  /** Plain text with its http(s) links made clickable (credit lines carry licence links). */
  function linkify(text) {
    return core.linkParts(text).map((p) => (p.url ? (safeUrl(p.url) ? ext(p.url, p.url) : p.url) : p.text));
  }

  function fmtPct(v, dp) {
    if (v == null || Number.isNaN(v)) return "–";
    const a = Math.abs(v);
    const d = dp != null ? dp : a >= 0.1 || a === 0 ? 2 : a >= 0.001 ? 3 : 5;
    const out = v.toLocaleString("en-GB", { minimumFractionDigits: d, maximumFractionDigits: d });
    return /^-[0.]+$/.test(out) ? out.slice(1) : out;
  }
  const fmtInt = (n) => (n == null ? "–" : Number(n).toLocaleString("en-GB"));

  function parseDate(x) {
    if (!x) return null;
    const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(x) ? x + "T00:00:00Z" : x);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  function fmtDate(x) {
    const d = parseDate(x);
    return d ? d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : x || "–";
  }
  function fmtRange(lo, hi) {
    if (!lo && !hi) return "–";
    if (!lo || !hi || lo === hi) return fmtDate(lo || hi);
    return `${fmtDate(lo)} to ${fmtDate(hi)}`;
  }
  function ageText(asOf) {
    const a = parseDate(asOf);
    const b = parseDate(state.meta && state.meta.built_at);
    if (!a || !b) return null;
    const days = Math.floor((Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()) - a) / 86400000);
    if (days < 0) return null;
    if (days <= 1) return days === 0 ? "same day as this build" : "1 day before this build";
    if (days < 60) return `${days} days before this build`;
    return `about ${Math.round(days / 30.4)} months before this build`;
  }

  let regionNames = null;
  try {
    regionNames = new Intl.DisplayNames(["en-GB"], { type: "region" });
  } catch (e) {
    regionNames = null;
  }
  function countryName(code) {
    if (!code) return null;
    if (/^[A-Z]{2}$/.test(code) && regionNames) {
      try {
        const n = regionNames.of(code);
        if (n && n !== code) return n;
      } catch (e) {
        /* not a region code: keep the source's label */
      }
    }
    return code;
  }

  const LICENCE_URL = { "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/" };
  /** A licence name, linked: "CC BY 4.0 (https://…)" becomes the name linked to its URL. */
  function licence(text) {
    if (!text) return "–";
    if (LICENCE_URL[text]) return ext(LICENCE_URL[text], text);
    const m = /^(.*?)\s*\((https?:\/\/[^)\s]+)\)\s*$/.exec(text);
    if (m && m[1] && safeUrl(m[2])) return ext(m[2], m[1]);
    return linkify(text);
  }
  /** A licence's name for a table cell: the text up to its first colon, semicolon, comma or bracket. */
  function shortLicence(text) {
    if (!text) return "–";
    if (LICENCE_URL[text]) return licence(text);
    const cut = String(text).split(/:|;|,\s|\s\(|\.\s(?=[A-Z])/)[0].trim();
    if (cut === text) return licence(text);
    return cut.length > 48 ? `${cut.slice(0, 46).trimEnd()}…` : cut;
  }
  const titleCase = (id) => String(id).replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  const sourceLabel = (id) => SOURCE_LABEL[id] || (id ? titleCase(id) : "unknown");
  const sourceName = (id) => (state.sources[id] && state.sources[id].name) || sourceLabel(id);
  const badge = (id) => h("span", { class: "src", title: sourceName(id) }, sourceLabel(id));
  const fundUrl = (id) => `${API}/funds/${encodeURIComponent(id)}.json`;
  const matchedVia = (v) => core.matchedVia(v, sourceLabel);

  async function getJSON(path) {
    const res = await fetch(path, { headers: { Accept: "application/json" } });
    if (res.status === 404) return { __notFound: true };
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${path}`);
    return res.json();
  }

  /* ---------- meta: coverage, release and API sections ---------- */

  async function loadMeta() {
    const view = $("#release-view");
    const cov = $("#coverage-view");
    try {
      const meta = await getJSON(`${API}/meta.json`);
      if (meta.__notFound) throw new Error("meta.json not found");
      state.meta = meta;
      for (const src of meta.sources || []) state.sources[src.id] = src;
      view.replaceChildren(renderRelease(meta));
      const scope = $("#search-scope");
      if (scope && meta.n_funds) scope.textContent = `${fmtInt(meta.n_funds)} funds from ${fmtInt((meta.sources || []).length)} sources. `;
      if (cov) cov.replaceChildren(renderCoverage(meta));
    } catch (e) {
      const fail = () => h("p", { class: "notice" }, "The release information could not be loaded. The releases are listed on ",
        ext("https://github.com/omaxim/openbasket/releases", "GitHub"), ".");
      view.replaceChildren(fail());
      if (cov) cov.replaceChildren(fail());
    }
  }

  /** The release in two sentences and its links: no tiles, the numbers sit in the text. */
  function renderRelease(m) {
    const tag = m.release_tag || "latest";
    const sources = m.sources || [];
    return h("div", {},
      h("p", { class: "release-line" }, `Release ${tag}, built ${fmtDate(m.built_at)}, looks through `,
        h("b", {}, `${fmtInt(m.n_funds)} funds`), ` and recognises ${fmtInt(m.n_isins)} fund ISINs, from ${fmtInt(sources.length)} sources (`,
        h("a", { href: "#coverage" }, "listed under Coverage"), "). Holdings dates differ by source and fund; each fund shows its own."),
      h("p", { class: "release-links" },
        safeUrl(m.release_url) ? ext(m.release_url, `Release ${tag} on GitHub`) : null,
        safeUrl(m.full_data_url) ? ext(m.full_data_url, "Download the full Parquet file") : null));
  }

  /** Funds per source with the dates, licence and credit of each: one table, the long text folded away. */
  function renderCoverage(m) {
    const sources = (m.sources || []).slice().sort((a, b) => (b.n_funds || 0) - (a.n_funds || 0));
    const rows = sources.map((src) => {
      const name = src.name || sourceLabel(src.id);
      return h("tr", {},
        h("th", { scope: "row" }, safeUrl(src.url) ? ext(src.url, name) : name),
        h("td", { class: "num" }, fmtInt(src.n_funds)),
        h("td", { class: "dim col-dates" }, fmtRange(src.as_of_min, src.as_of_max)),
        h("td", { class: "dim lic" }, shortLicence(src.licence)),
        h("td", { class: "dim col-credit" }, src.credit || src.licence
          ? h("details", {}, h("summary", {}, "Details"),
            src.licence ? h("p", {}, h("b", {}, "Licence: "), licence(src.licence)) : null,
            src.credit ? h("p", {}, h("b", {}, "Credit: "), linkify(src.credit)) : null)
          : null));
    });
    return h("div", {},
      h("div", { class: "table-wrap" },
        h("table", { class: "cov" },
          h("caption", { class: "sr-only" }, `Funds per source, holdings dates, licence and credit in release ${m.release_tag || ""}`),
          h("thead", {}, h("tr", {},
            h("th", { scope: "col" }, "Source"), h("th", { scope: "col", class: "num" }, "Funds"),
            h("th", { scope: "col", class: "col-dates" }, "Holdings as of"), h("th", { scope: "col", class: "lic" }, "Licence"),
            h("th", { scope: "col", class: "col-credit" }, h("span", { class: "sr-only" }, "Credit the source asks for")))),
          h("tbody", {}, rows))),
      h("p", { class: "table-foot" },
        h("span", {}, `${fmtInt(m.n_funds)} funds in all, built ${fmtDate(m.built_at)}. A fund counts once for each source its rows come from; OpenFIGI supplies names, security types and ticker matches, not holdings.`)));
  }

  function setupApi() {
    let base = "https://openbasket.leithresearch.org/api/v1/";
    if (location.protocol === "http:" || location.protocol === "https:") base = new URL(`${API}/`, location.href).href;
    document.querySelectorAll("code[data-curl]").forEach((code) => {
      const path = code.dataset.curl;
      code.textContent = `curl -s ${path === "index.json" ? "--compressed " : ""}${base}${path}`;
      const btn = h("button", { class: "copy", type: "button", "aria-label": "Copy command" }, "Copy");
      btn.addEventListener("click", () => copy(code.textContent, btn));
      code.parentElement.append(btn);
    });
  }

  async function copy(text, btn) {
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = "Copied";
    } catch (e) {
      const range = document.createRange();
      range.selectNodeContents(btn.previousElementSibling);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      btn.textContent = "Selected";
    }
    setTimeout(() => (btn.textContent = "Copy"), 1600);
  }

  /* ---------- index and fuzzy search ---------- */

  const norm = (x) =>
    (x || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[®™]/g, "")
      .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();

  function loadIndex() {
    if (state.indexPromise) return state.indexPromise;
    setStatus("Loading the fund list…");
    state.indexPromise = getJSON(`${API}/index.json`).then((raw) => {
      if (raw.__notFound) throw new Error("index.json not found");
      const f = Object.fromEntries((raw.fields || []).map((name, i) => [name, i]));
      const aliases = raw.aliases || {};
      const byId = {};
      const entries = (raw.rows || []).map((r) => {
        const e = {
          id: r[f.id], isin: r[f.isin], name: r[f.name] || "", ticker: r[f.ticker] || "", issuer: r[f.issuer] || "",
          kind: r[f.kind], source: r[f.source], as_of: r[f.as_of], resolved_pct: r[f.resolved_pct],
          n_constituents: r[f.n_constituents], status: f.status != null ? r[f.status] : null,
        };
        e.keys = new Set([e.id, e.isin].filter(Boolean));
        e.nName = norm(e.name);
        e.nIssuer = norm(e.issuer);
        e.words = `${e.nName} ${e.nIssuer}`.split(" ");
        e.tick = compact(e.ticker);
        byId[e.id] = e;
        return e;
      });
      for (const [isin, id] of Object.entries(aliases)) if (byId[id]) byId[id].keys.add(isin);
      state.index = { entries, byId, aliases };
      // The count is already in the line under the search; the status stays empty unless something fails.
      setStatus("");
      return state.index;
    }).catch((err) => {
      state.indexPromise = null;
      setStatus("The fund list could not be loaded. You can still enter a full ISIN.");
      throw err;
    });
    return state.indexPromise;
  }

  /** Characters of q in order inside x; higher for tighter matches, 0 if absent. */
  function subsequence(q, x) {
    let qi = 0, start = -1, last = -1, runs = 0;
    for (let i = 0; i < x.length && qi < q.length; i++) {
      if (x[i] === q[qi]) {
        if (start < 0) start = i;
        if (last !== i - 1) runs++;
        last = i;
        qi++;
      }
    }
    if (qi < q.length) return 0;
    const span = last - start + 1;
    return (q.length / span) * 60 + 40 / runs;
  }

  function score(e, q) {
    const c = compact(q);
    const n = norm(q);
    if (!c) return 0;
    let best = 0;
    let via = null;
    const looksLikeId = /\d/.test(c) || c.length >= 6;
    for (const k of e.keys) {
      if (k === c) return { s: 1000 + (k === e.id ? 5 : 0), via: k === e.id || k === e.isin ? null : k };
      if (looksLikeId && c.length >= 3 && k.startsWith(c)) {
        const sc = 900 + c.length - (k === e.id || k === e.isin ? 0 : 1);
        if (sc > best) { best = sc; via = k === e.id || k === e.isin ? null : k; }
      }
    }
    if (e.tick) {
      if (e.tick === c) best = Math.max(best, 800);
      else if (e.tick.startsWith(c)) best = Math.max(best, 700 - (e.tick.length - c.length));
    }
    if (n) {
      const tokens = n.split(" ");
      if (tokens.every((t) => e.words.some((w) => w.startsWith(t)))) {
        best = Math.max(best, 500 + (e.nName.startsWith(n) ? 40 : 0) + (e.nName.includes(n) ? 20 : 0) - e.nName.length / 50);
      } else if (e.nName.includes(n)) {
        best = Math.max(best, 420);
      } else if (n.length >= 3) {
        const fz = Math.max(subsequence(n.replace(/ /g, ""), e.nName.replace(/ /g, "")), subsequence(n, e.nIssuer) * 0.8);
        if (fz >= 45) best = Math.max(best, 100 + fz);
      }
    }
    return best ? { s: best, via } : 0;
  }

  function search(q) {
    if (!state.index) return [];
    const out = [];
    for (const e of state.index.entries) {
      const r = score(e, q);
      if (r) out.push({ e, s: r.s, via: r.via });
    }
    out.sort((a, b) => b.s - a.s || a.e.name.localeCompare(b.e.name));
    return out.slice(0, MAX_SUGGESTIONS);
  }

  /* ---------- combobox ---------- */

  const input = $("#q");
  const list = $("#suggestions");
  let results = [];
  let active = -1;
  let timer = 0;

  /** The search box's live status line. The example links sit in their own element and are never touched. */
  function setStatus(text) {
    const el = $("#search-status");
    if (el) el.textContent = text;
  }

  function openList() {
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
  }
  function closeList() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    active = -1;
  }

  function highlight(text, q) {
    const n = (q || "").trim();
    if (n.length < 2) return text;
    const i = text.toLowerCase().indexOf(n.toLowerCase());
    if (i < 0) return text;
    return [text.slice(0, i), h("mark", {}, text.slice(i, i + n.length)), text.slice(i + n.length)];
  }

  function renderList(q) {
    list.replaceChildren();
    if (!q.trim()) return closeList();
    if (!results.length) {
      const c = compact(q);
      const tip = ISIN_RE.test(c) ? "No fund with this ISIN in the list. Press Enter to look it up anyway." : "No matching fund in this build.";
      list.append(h("li", { class: "empty", role: "option", "aria-disabled": "true", id: "opt-empty" }, tip));
      return openList();
    }
    results.forEach((r, i) => {
      const e = r.e;
      const ids = [e.ticker, e.isin || e.id, e.issuer].filter(Boolean).join(", ");
      const li = h("li", { role: "option", id: `opt-${i}`, "aria-selected": i === active ? "true" : "false" },
        h("div", { class: "opt-main" }, h("span", { class: "opt-name" }, highlight(e.name, q)),
          h("span", { class: "opt-src", title: sourceName(e.source) },
            e.status === "local_only" ? "Run locally" : sourceLabel(e.source))),
        h("div", { class: "opt-meta" }, ids, r.via ? `, share class ${r.via}` : null,
          e.as_of ? `, as of ${e.as_of}` : null));
      li.addEventListener("mousedown", (ev) => ev.preventDefault());
      li.addEventListener("click", () => choose(i));
      list.append(li);
    });
    openList();
  }

  function setActive(i) {
    if (!results.length) return;
    active = (i + results.length) % results.length;
    list.querySelectorAll("li[role=option]").forEach((li, j) => li.setAttribute("aria-selected", j === active ? "true" : "false"));
    const li = $(`#opt-${active}`);
    input.setAttribute("aria-activedescendant", li.id);
    li.scrollIntoView({ block: "nearest" });
  }

  function choose(i) {
    const r = results[i];
    if (!r) return;
    input.value = r.e.name;
    closeList();
    openFund(r.via || r.e.id, { focus: true });
  }

  function update() {
    const q = input.value;
    if (!state.index) {
      loadIndex().then(update, () => {});
      return;
    }
    results = search(q);
    active = -1;
    renderList(q);
  }

  function submit() {
    const c = compact(input.value);
    if (active >= 0) return choose(active);
    if (ISIN_RE.test(c) || SERIES_RE.test(c)) {
      closeList();
      return openFund(c, { focus: true });
    }
    if (results.length) return choose(0);
    if (c) setStatus("No matching fund. Try a ticker, part of the name, or a full ISIN.");
  }

  function setupSearch() {
    input.addEventListener("focus", () => {
      loadIndex().catch(() => {});
      if (input.value.trim() && results.length) openList();
    });
    input.addEventListener("input", () => {
      clearTimeout(timer);
      timer = setTimeout(update, 110);
    });
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        ev.preventDefault();
        if (list.hidden && input.value.trim()) update();
        setActive(active < 0 ? (ev.key === "ArrowDown" ? 0 : -1) : active + (ev.key === "ArrowDown" ? 1 : -1));
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        clearTimeout(timer);
        if (state.index && active < 0) results = search(input.value);
        submit();
      } else if (ev.key === "Escape") {
        if (!list.hidden) closeList();
        else input.value = "";
      } else if (ev.key === "Tab") {
        closeList();
      }
    });
    input.addEventListener("blur", () => setTimeout(closeList, 120));
    $("#search-form").addEventListener("submit", (ev) => {
      ev.preventDefault();
      submit();
    });
    document.querySelectorAll("a[data-isin]").forEach((a) =>
      a.addEventListener("click", (ev) => {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey) return;
        ev.preventDefault();
        openFund(a.dataset.isin, { focus: true });
      }));
  }

  /* ---------- routing ---------- */

  const idFromLocation = () => core.idFromUrl(location.search, location.hash);

  /** Put the fund in the address: a new history entry, or with ``replace`` the current one rewritten. */
  function pushId(id, { replace = false } = {}) {
    const href = core.fundHref(location.href, id);
    if (href === location.href) return;
    if (replace) history.replaceState({ id }, "", href);
    else history.pushState({ id }, "", href);
  }

  /* ---------- fund view ---------- */

  const section = $("#fund");
  const view = $("#fund-view");

  /** One short sentence for screen readers; the fund view itself is not a live region. */
  function announce(text) {
    const el = $("#fund-status");
    if (!el) return;
    el.textContent = "";
    setTimeout(() => (el.textContent = text), 30);
  }

  function show(...nodes) {
    section.hidden = false;
    body.classList.add("has-fund");
    view.replaceChildren(...nodes.flat(Infinity).filter(Boolean));
  }

  function focusHeading() {
    const hd = $("#fund-view h2");
    if (hd) {
      hd.setAttribute("tabindex", "-1");
      hd.focus({ preventScroll: true });
    }
  }

  async function openFund(raw, opts = {}) {
    const requested = compact(raw);
    if (!requested) return;
    // A fund opened from a #ISIN hash moves to ?isin= in place; otherwise in-page links
    // (#api, #top) would replace the hash and lose it.
    if (opts.replace) pushId(requested, { replace: true });
    else if (opts.push !== false) pushId(requested);
    const token = ++state.token;
    state.shownId = requested;
    state.redrawTable = null;
    section.hidden = false;
    body.classList.add("has-fund");
    // The fund opens just under the search; scroll only when it starts below the first half of the window.
    if (opts.scroll !== false) {
      const top = section.getBoundingClientRect().top;
      if (top < 0 || top > innerHeight * 0.55) section.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    if (!ISIN_RE.test(requested) && !SERIES_RE.test(requested)) return renderInvalid(requested, "is not an ISIN or an SEC series ID");
    if (ISIN_RE.test(requested) && !isValidIsin(requested)) return renderInvalid(requested, "has a wrong check digit, so it is not a valid ISIN");

    show(h("div", { class: "state" }, h("h2", {}, requested),
      h("p", {}, "Loading the holdings…")));
    announce(`Loading ${requested}`);
    // The index tells which holdings are funds with their own look-through; load it alongside.
    const indexReady = loadIndex().catch(() => null);
    try {
      let id = requested;
      if (state.index && state.index.aliases[id]) id = state.index.aliases[id];
      let data = await getJSON(fundUrl(id));
      if (data.__notFound) {
        const idx = await indexReady;
        if (idx && idx.aliases[requested] && idx.aliases[requested] !== id) data = await getJSON(fundUrl((id = idx.aliases[requested])));
      }
      if (data && data.alias_of) data = await getJSON(fundUrl((id = compact(data.alias_of))));
      if (token !== state.token) return;
      if (data.__notFound) return renderNotCovered(requested, opts);
      if (!Array.isArray(data.constituents)) throw new Error("This file is not a fund file.");
      state.fund = data;
      renderFund(data, requested);
      if (opts.focus) focusHeading();
      indexReady.then((idx) => {
        if (idx && token === state.token && state.redrawTable) state.redrawTable();
      });
    } catch (err) {
      if (token !== state.token) return;
      renderError(requested, err);
    }
  }

  function renderInvalid(id, why) {
    fieldHome();
    document.title = "openbasket";
    show(h("div", { class: "state" }, h("h2", {}, `${id} is not an identifier`),
      h("p", {}, `“${id}” ${why}. Search by fund name or ticker instead, or check the ISIN: twelve characters, two letters, nine letters or digits and a check digit.`)));
    announce(`${id} ${why}.`);
  }

  function renderNotCovered(id, opts) {
    fieldHome();
    document.title = `${id} not covered, openbasket`;
    show(h("div", { class: "state" }, h("h2", {}, `${id} is not covered`),
      h("p", {}, "This build has no fund file for this identifier. It may be a single stock or bond (which is its own constituent), a fund that none of the sources covers yet, or a share class whose ISIN no source reports."),
      h("p", {}, "The sources used are listed under ", h("a", { href: "#coverage" }, "Coverage"), "; what is and is not covered is described in the ",
        h("a", { href: `${DOCS}sources/` }, "sources documentation"), ".")));
    announce(`${id} is not covered by this build.`);
    if (opts && opts.focus) focusHeading();
  }

  function renderError(id, err) {
    document.title = "openbasket";
    const retry = h("button", { class: "btn btn-ghost btn-sm", type: "button" }, "Try again");
    retry.addEventListener("click", () => openFund(id, { push: false, focus: true }));
    show(h("div", { class: "state" }, h("h2", {}, `${id} could not be loaded`),
      h("p", {}, `The fund file could not be loaded (${err && err.message ? err.message : "network error"}).`), retry));
    announce(`The fund file for ${id} could not be loaded.`);
  }

  function rowSourceSummary(rows) {
    const m = new Map();
    for (const r of rows) {
      const x = m.get(r.source) || { id: r.source, weight: 0, n: 0, min: r.as_of, max: r.as_of };
      x.weight += r.weight;
      x.n++;
      if (r.as_of && (!x.min || r.as_of < x.min)) x.min = r.as_of;
      if (r.as_of && (!x.max || r.as_of > x.max)) x.max = r.as_of;
      m.set(r.source, x);
    }
    return [...m.values()].sort((a, b) => b.weight - a.weight);
  }

  /** The fund's name, identifiers, share classes and status: the same for every kind of fund file. */
  function fundHead(f, requested) {
    const label = f.isin || f.id;
    const otherIsins = (f.isins || []).filter((x) => x !== f.isin);
    const issuerTitle = f.source === "nport" ? "Registrant named in the fund's SEC Form N-PORT filing" : null;
    const local = f.status === "local_only";
    return h("div", { class: "fund-head" },
      h("p", { class: "crumbs" }, h("a", { href: "./" }, "Funds"), f.issuer ? ` / ${f.issuer}` : null),
      h("h2", {}, f.name || label),
      h("ul", { class: "ids" },
        h("li", {}, h("b", {}, "ISIN"), f.isin ? h("code", {}, f.isin) : "not known"),
        f.ticker ? h("li", {}, h("b", {}, "Ticker"), f.ticker) : null,
        f.issuer ? h("li", { title: issuerTitle }, h("b", {}, f.source === "nport" ? "Registrant" : "Issuer"), f.issuer) : null,
        f.id !== f.isin ? h("li", {}, h("b", {}, "SEC series"), h("code", {}, f.id)) : null),
      otherIsins.length ? h("p", { class: "also" }, `Also covers share classes: ${otherIsins.slice(0, 12).join(", ")}${otherIsins.length > 12 ? ` and ${otherIsins.length - 12} more` : ""}.`) : null,
      requested && requested !== f.id && requested !== f.isin
        ? h("p", { class: "notice" }, "You looked up ", h("code", {}, requested),
          `, a share class of this fund. Share classes hold the same portfolio, so ${local ? "it has the same holdings" : "these are its holdings"}.`)
        : null,
      statusLine(f.status));
  }

  /** The status in words, with its meaning in plain words (data-api.md, Status). */
  function statusLine(status) {
    if (!status) return null;
    const [label, why] = STATUS[status] || [titleCase(status), "A status this page does not know; see the Data API documentation."];
    return h("p", { class: "status-line" }, h("b", {}, `Status: ${label}.`), " ", why);
  }

  /** A fund whose holdings come only from a local_only source: identity, the issuer, and how to run it yourself. */
  function renderLocalOnly(f, requested) {
    const issuer = f.issuer || sourceName(f.source);
    const src = state.sources[f.source] || {};
    document.title = `${f.name} (${f.ticker || f.isin || f.id}), openbasket`;
    const id = f.isin || f.id;
    const commands = [
      `git clone ${REPO} && cd openbasket`,
      "uv venv --python 3.12 .venv && source .venv/bin/activate && uv pip install -e '.[docs]' && cp .env.example .env",
      "kedro run --pipeline=full && python scripts/serve.py",
    ].join("\n");
    const code = h("code", {}, commands);
    const copyBtn = h("button", { class: "copy", type: "button", "aria-label": "Copy the commands" }, "Copy");
    copyBtn.addEventListener("click", () => copy(commands, copyBtn));
    const panel = h("aside", { class: "source-panel", "aria-label": "Where this fund is listed" },
      h("p", { class: "source-name" }, "Listed by ", safeUrl(f.source_url) ? ext(f.source_url, issuer) : issuer),
      f.credit ? h("p", { class: "credit" }, linkify(f.credit)) : null,
      h("dl", { class: "kv" },
        h("dt", {}, "Listed on"), h("dd", {}, fmtDate(f.as_of)),
        h("dt", {}, "Matched via"), h("dd", {}, matchedVia(f.matched_via)),
        src.licence ? [h("dt", {}, "Terms"), h("dd", {}, licence(src.licence))] : null),
      h("p", { class: "links" },
        safeUrl(f.source_url) ? ext(f.source_url, `This fund on the ${issuer} website`) : null));
    const local = h("section", { class: "local-panel", "aria-labelledby": "local-title" },
      h("h3", { id: "local-title" }, "Running openbasket on your computer"),
      h("p", { class: "local-lede" },
        `Holdings for this fund come from ${issuer}, whose terms do not allow us to republish them. `,
        "Clone openbasket and run it yourself to see the full breakdown."),
      h("div", { class: "code" },
        h("p", { class: "code-title" }, "Three commands: get the code, install it, look this fund through"),
        h("pre", {}, code, copyBtn)),
      h("p", { class: "local-foot" },
        "The first run downloads SEC N-PORT data and each issuer's files, so it takes a while. ",
        h("a", { href: `${DOCS}${RUN_LOCALLY}` }, "How to run openbasket locally"),
        ", including the local site with every source switched on."));
    show(fundHead(f, requested), renderAggregates(f), h("div", { class: "local-grid" }, local, panel));
    announce(`${f.name}: holdings available from ${issuer} when you run openbasket yourself.`);
  }

  /** Dimensions of openbasket's own coarse splits (aggregates.py): no holdings behind them on this site. */
  const AGG_DIMS = [
    { key: "sector", title: "By sector", label: (v) => (unknown(v) ? NOT_STATED : v) },
    { key: "region", title: "By region", label: (v) => (unknown(v) ? NOT_STATED : v) },
    { key: "country", title: "By country", label: (v) => (unknown(v) ? NOT_STATED : countryName(v)) },
    { key: "asset_class", title: "By asset class", label: (v) => (unknown(v) ? NOT_STATED : v) },
  ];

  /** Blocks only (no company tiles): a squarified map of one coarse split, unresolved in grey. */
  function aggregateBlocks(list, dim) {
    const W = 960, H = 420;
    const items = (list || []).filter((p) => p[1] > 0).map(([label, value]) => ({ label, value }));
    const colour = (it) => (it.label === UNRESOLVED ? TM.unresolved : unknown(it.label) || it.label === "Other" ? TM.unknown
      : colourOf(dim.key, it.label));
    const coloured = items.map((it) => ({ ...it, fill: colour(it) }));
    const rects = tm.squarify(coloured, 0, 0, W, H);
    return s("svg", { class: "agg-map", viewBox: `0 0 ${W} ${H}`, role: "img",
      "aria-label": `${dim.title}: ${items.map((it) => `${dim.label(it.label)} ${it.value}%`).join(", ")}` },
      rects.map((r) => {
        const fs = Math.max(13, Math.min(24, Math.sqrt(r.w * r.h) / 8));
        const big = r.w > 60 && r.h > fs * 2.6;
        const dark = r.item.label === UNRESOLVED;
        const fill = dark ? TM.ink2 : tm.textOn(r.item.fill, TM.ink, "#ffffff");
        const name = big ? fitText(dim.label(r.item.label), r.w - 20, `600 ${fs}px "IBM Plex Sans", system-ui, sans-serif`) : "";
        return s("g", {},
          s("rect", { x: r.x + 1, y: r.y + 1, width: Math.max(r.w - 2, 0), height: Math.max(r.h - 2, 0), fill: r.item.fill }),
          name ? s("text", { x: r.x + 10, y: r.y + 8 + fs, class: "agg-label", fill, style: `font-size:${fs.toFixed(1)}px` }, name) : null,
          name ? s("text", { x: r.x + 10, y: r.y + 12 + fs * 2.1, class: "agg-value", fill, style: `font-size:${(fs * 0.9).toFixed(1)}px` }, `${r.item.value}%`) : null,
          s("title", {}, `${dim.label(r.item.label)}: ${r.item.value}%`));
      }));
  }

  /** A local_only fund's coarse splits, computed by openbasket from holdings this site does not carry. */
  function renderAggregates(f) {
    const b = f.breakdowns || {};
    if (b.basis !== "openbasket_aggregate") return null;
    const dims = AGG_DIMS.filter((d) => (b[d.key] || []).length);
    if (!dims.length) return null;
    let current = dims[0];
    const mapHost = h("div", { class: "agg-map-host" }, aggregateBlocks(b[current.key], current));
    const switches = h("div", { class: "tm-switch", role: "group", "aria-label": "Split by" },
      dims.map((d) => {
        const btn = h("button", { type: "button", class: "tm-opt-btn", "aria-pressed": d === current ? "true" : "false" }, d.title.replace(/^By (\w)/, (m, c) => c.toUpperCase()));
        btn.addEventListener("click", () => {
          current = d;
          mapHost.replaceChildren(aggregateBlocks(b[d.key], d));
          switches.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === btn ? "true" : "false"));
        });
        return btn;
      }));
    const tables = dims.map((d) => altTable(`${d.title.toLowerCase()}, whole percent of net assets`,
      [d.title.replace(/^By /, ""), "%"], (b[d.key] || []).map(([label, v]) => ({ cells: [d.label(label), `${v}`], unresolved: label === UNRESOLVED }))));
    return h("section", { class: "dist agg", "aria-labelledby": "agg-title" },
      h("h3", { id: "agg-title" }, "Holdings by sector, region, country and asset class, in whole percent"),
      h("p", { class: "dist-intro" }, b.note || "Computed by openbasket from the issuer's published holdings; holdings not shown.",
        " Whole percent of net assets; small groups are folded into Other.",
        b.updated_at || b.computed_at ? h("span", { class: "agg-updated" }, ` Splits last updated ${fmtDate(String(b.updated_at || b.computed_at).slice(0, 10))}.`) : null),
      switches, mapHost,
      h("details", { class: "agg-tables" }, h("summary", {}, "The same splits as tables"), tables));
  }

  function renderFund(f, requested) {
    fieldShow(f);
    if (f.status === "local_only") return renderLocalOnly(f, requested);
    const rows = rowsOf(f);
    const t = totals(f, rows);
    const noHoldings = t.noHoldings;
    const fof = rows.some((r) => r.depth > 0);
    const src = state.sources[f.source] || {};
    const label = f.isin || f.id;
    document.title = `${f.name} (${f.ticker || label}), openbasket`;
    const head = fundHead(f, requested);

    const age = ageText(f.as_of);
    const rowSources = rowSourceSummary(rows);
    const panel = h("aside", { class: "source-panel", "aria-label": "Source of this fund's holdings" },
      h("p", { class: "source-name" }, safeUrl(f.source_url) ? ext(f.source_url, src.name || sourceLabel(f.source)) : src.name || sourceLabel(f.source)),
      f.credit ? h("p", { class: "credit" }, linkify(f.credit)) : null,
      h("dl", { class: "kv" },
        h("dt", {}, noHoldings ? "Listed on" : "Holdings as of"),
        h("dd", {}, fmtDate(f.as_of), age ? h("span", { class: "muted" }, ` (${age})`) : null),
        h("dt", {}, "Matched via"), h("dd", {}, matchedVia(f.matched_via)),
        f.unidentified_lines_pct != null
          ? [h("dt", {}, "Lines without ISIN"), h("dd", {}, `${fmtPct(f.unidentified_lines_pct, 2)}% of net assets (cash, derivatives, pools), part of the unresolved weight`)]
          : null,
        src.licence ? [h("dt", {}, "Licence"), h("dd", {}, licence(src.licence))] : null),
      f.note ? h("p", { class: "notice notice-warn" }, h("strong", {}, "Note: "), f.note) : null,
      h("p", { class: "links" },
        safeUrl(f.source_url) ? ext(f.source_url, "This fund's file at the source") : null,
        safeUrl(src.url) ? ext(src.url, `The ${sourceLabel(f.source)} website`) : null),
      rowSources.length
        ? h("div", { class: "row-sources" }, h("h3", {}, t.truncated ? "Listed rows by source" : "Rows in this file by source"),
          h("ul", {}, rowSources.map((x) => h("li", {}, h("span", { title: sourceName(x.id) }, sourceLabel(x.id)), ": ",
            `${fmtPct(x.weight)}% of net assets in ${fmtInt(x.n)} rows, as of ${x.min === x.max ? x.min : `${x.min} to ${x.max}`}`,
            x.id !== f.source && state.sources[x.id] ? [". ", linkify(state.sources[x.id].credit)] : null))))
        : null);

    const chips = summarySentence(f, rows, t);

    const notices = [];
    if (f.status === "stand_in") {
      notices.push(h("p", { class: "notice notice-warn" }, h("strong", {}, "Stand-in holdings. "),
        "This fund's own holdings are not available on this site, so these are the holdings of a US fund on the same index, ",
        `from its SEC Form N-PORT filing as of ${fmtDate(f.as_of)}. A fund that replicates its index physically holds much the same; `,
        "one that uses a swap holds something else and only returns the index. Weights are percent of the US fund's net assets. ",
        h("a", { href: `${DOCS}sources/stand-ins.html` }, "How stand-ins are chosen and how close they are"), "."));
    }
    if (noHoldings) {
      notices.push(h("p", { class: "notice notice-warn" }, h("strong", {}, "No holdings available. "),
        `${sourceLabel(f.source)} lists this fund, but no holdings could be read from it on ${fmtDate(f.as_of)}, so all of its weight is unresolved. `,
        safeUrl(f.source_url) ? ext(f.source_url, "What the source shows for this fund") : null));
    }
    if (t.truncated) {
      notices.push(h("p", { class: "notice notice-warn" }, h("strong", {}, "Shortened list. "),
        `This fund has ${fmtInt(t.nRows)} rows${f.n_constituents != null ? ` (${fmtInt(f.n_constituents)} distinct ISINs; an ISIN held through more than one source or sub-fund has a row for each)` : ""}. `,
        `This page lists the ${fmtInt(rows.length)} largest, ${fmtPct(t.listed, 2)}% of net assets; the other ${fmtPct(t.notListed, 2)}% is in the `,
        safeUrl(f.full_data_url) ? ext(f.full_data_url, "full Parquet file of this release") : "release Parquet file",
        ". The distribution charts below cover every row."));
    }
    if (t.unresolved < 0) {
      notices.push(h("p", { class: "notice" }, h("strong", {}, "Negative unresolved weight. "),
        "The positions add up to more than 100% of net assets, for example when the fund has liabilities or purchases not yet settled. Nothing is rescaled. ",
        h("a", { href: `${DOCS}output.html#unresolved-weight` }, "More on unresolved weight"), "."));
    }

    const own = f.status === "stand_in" && f.breakdowns && f.breakdowns.own ? renderAggregates({ breakdowns: f.breakdowns.own }) : null;
    show(h("div", { class: "fund-grid" }, h("div", {}, head, chips), panel), notices, own,
      noHoldings ? null : renderDistribution(f, rows, t),
      noHoldings ? null : renderTable(f, rows, fof, t));
    announce(noHoldings
      ? `${f.name}: no holdings available from ${sourceLabel(f.source)}.`
      : `Loaded ${f.name}: ${fmtInt(f.n_constituents)} constituents, ${fmtPct(t.resolved, 2)}% resolved, as of ${fmtDate(f.as_of)}.`);
  }

  /** The fund's totals in plain sentences: how much resolves to how many securities, and what is left. */
  function summarySentence(f, rows, t) {
    const pc = (v) => `${fmtPct(v, 2)}%`;
    const n = f.n_constituents;
    const parts = [
      `${pc(t.resolved)} of the fund's net assets resolves to `,
      h("b", {}, n === 1 ? "1 security with an ISIN" : `${fmtInt(n)} securities with an ISIN`),
      t.truncated ? `; this page lists the largest ${fmtInt(rows.length)} rows.` : ".",
    ];
    if (t.unexpanded) parts.push(` ${pc(t.unexpanded)} is held in funds that could not be looked through.`);
    if (f.reported_total_pct != null && Math.abs(f.reported_total_pct - 100) > 0.005) {
      parts.push(` The source's lines add up to ${pc(f.reported_total_pct)} of net assets.`);
    }
    if (t.unresolved < 0) parts.push(` The positions come to ${pc(-t.unresolved)} more than net assets, shown as negative unresolved weight.`);
    else if (t.unresolved > 0) parts.push(` The remaining ${pc(t.unresolved)}, which the source does not tie to an ISIN, is shown as unresolved.`);
    return h("p", { class: "summary" }, parts);
  }

  /* ---------- distribution charts ---------- */

  const NOT_STATED = "Not stated by the source";
  /* The publish pipeline labels rows without a value "Unknown"; older files may use null. */
  const unknown = (v) => v == null || v === "" || v === "Unknown";
  const DIMENSIONS = [
    { key: "asset_class", title: "By asset class", label: (v) => (unknown(v) ? NOT_STATED : v.charAt(0).toUpperCase() + v.slice(1)) },
    { key: "country", title: "By country", label: (v) => (unknown(v) ? NOT_STATED : countryName(v)) },
    { key: "sector", title: "By sector", label: (v) => (unknown(v) ? NOT_STATED : v) },
    { key: "source", title: "By source", label: (v) => (unknown(v) ? NOT_STATED : sourceName(v)) },
  ];

  /** Entries of one breakdown (core.chartEntries), coloured: wine fading to paper, others stone. */
  function chartEntries(list, unresolved, label) {
    const { all, shown } = core.chartEntries(list, unresolved, label, MAX_BARS);
    let i = 0;
    const paint = (e) => (e.unresolved ? e : { ...e, color: e.other ? C.stone : SERIES[Math.min(i++, SERIES.length - 1)] });
    const painted = shown.map(paint);
    return { all, shown: painted };
  }

  /** A horizontal composition strip of the entries' shares (only drawn when nothing is negative). */
  function strip(entries, aria) {
    if (entries.some((e) => e.value < 0)) return null;
    const total = sum(entries.map((e) => e.value));
    if (!(total > 0)) return null;
    let x = 0;
    const parts = entries.map((e) => {
      const w = (e.value / total) * 100;
      const r = e.unresolved
        ? s("rect", { x: x.toFixed(3), y: 0.5, width: Math.max(w, 0).toFixed(3), height: 9, fill: C.paper2, stroke: C.muted,
          "stroke-width": 1, "stroke-dasharray": "3 2", "vector-effect": "non-scaling-stroke" })
        : s("rect", { x: x.toFixed(3), y: 0, width: Math.max(w, 0).toFixed(3), height: 10, fill: e.color });
      x += w;
      return r;
    });
    return s("svg", { class: "dist-strip", viewBox: "0 0 100 10", preserveAspectRatio: "none", role: "img", "aria-label": aria, focusable: "false" }, parts);
  }

  /** One bar row: label, value and an SVG bar drawn from zero (to the left for a negative value). */
  function barRow(e, lo, hi) {
    const span = hi - lo || 1;
    const zero = ((0 - lo) / span) * 100;
    const end = ((e.value - lo) / span) * 100;
    const x = Math.min(zero, end);
    const w = Math.max(Math.abs(end - zero), e.value === 0 ? 0 : 0.6);
    const bar = e.unresolved
      ? s("rect", { x: x.toFixed(3), y: 1, width: w.toFixed(3), height: 8, fill: C.paper2, stroke: C.muted, "stroke-width": 1,
        "stroke-dasharray": "3 2", "vector-effect": "non-scaling-stroke" })
      : s("rect", { x: x.toFixed(3), y: 0, width: w.toFixed(3), height: 10, fill: e.other ? C.stone : C.data });
    const svg = s("svg", { class: "bar", viewBox: "0 0 100 10", preserveAspectRatio: "none", focusable: "false" },
      s("rect", { x: 0, y: 4.5, width: 100, height: 1, fill: C.line }),
      bar,
      lo < 0 ? s("rect", { x: (zero - 0.15).toFixed(3), y: 0, width: 0.3, height: 10, fill: C.muted }) : null);
    return h("li", { class: e.unresolved ? "bar-row is-unresolved" : e.other ? "bar-row is-other" : "bar-row" },
      h("span", { class: "bar-label" },
        h("i", { class: "sw", style: e.unresolved ? null : `background:${e.color || C.data}` }), e.label),
      h("span", { class: `bar-val${e.value < 0 ? " neg" : ""}` }, `${fmtPct(e.value)}%`),
      svg);
  }

  function bars(entries) {
    const lo = Math.min(0, ...entries.map((e) => e.value));
    const hi = Math.max(0, ...entries.map((e) => e.value));
    return h("ol", { class: "bars", "aria-hidden": "true" }, entries.map((e) => barRow(e, lo, hi)));
  }

  function altTable(caption, head, rows) {
    return h("details", { class: "dist-table" },
      h("summary", {}, `Table: ${caption}`),
      h("div", { class: "table-wrap" },
        h("table", {},
          h("caption", { class: "sr-only" }, caption),
          h("thead", {}, h("tr", {}, head.map((x, i) => h("th", { scope: "col", class: i === head.length - 1 ? "num" : null }, x)))),
          h("tbody", {}, rows.map((r) => h("tr", { class: r.unresolved ? "is-unresolved" : null },
            r.cells.map((c, i) => (i === 0 ? h("th", { scope: "row" }, c) : h("td", { class: i === r.cells.length - 1 ? "num" : null }, c)))))))));
  }

  function provenance(f, rows) {
    const ids = ((f.breakdowns && f.breakdowns.source) || []).map((p) => p[0]).filter((x) => x && x !== UNRESOLVED && x !== "Unknown");
    const srcIds = ids.length ? [...new Set(ids)] : [f.source];
    const dates = rows.map((r) => r.as_of).filter(Boolean).sort();
    const lo = dates[0] || f.as_of;
    const hi = dates[dates.length - 1] || f.as_of;
    return h("p", { class: "dist-source" }, "Source: ",
      srcIds.map((id, i) => [i ? ", " : null,
        id === f.source && safeUrl(f.source_url) ? ext(f.source_url, sourceName(id))
          : safeUrl((state.sources[id] || {}).url) ? ext(state.sources[id].url, sourceName(id)) : sourceName(id)]),
      `, as of ${fmtRange(lo, hi)}.`,
      ((f.breakdowns && f.breakdowns.sector_from) || []).map(([id, w]) => [" Sectors for ", `${fmtPct(w)}%`,
        " of net assets, where the source gives none: ",
        safeUrl((state.sources[id] || {}).url) ? ext(state.sources[id].url, sourceName(id)) : sourceName(id), ", by company ISIN."]));
  }

  function renderDistribution(f, rows, t) {
    const b = f.breakdowns;
    const nRows = t.nRows != null ? t.nRows : rows.length;
    let fromListed = false;
    let bd = b;
    if (!bd) {
      if (t.truncated) return null; // an older file without breakdowns: the listed rows are not the whole fund
      fromListed = true;
      bd = core.localBreakdowns(rows, t.unresolved);
    }
    const scope = fromListed ? `the ${fmtInt(rows.length)} rows of this file` : `all ${fmtInt(nRows)} rows of the fund${t.truncated ? ", not only those listed below" : ""}`;
    const cards = DIMENSIONS.map((d) => {
      const { all, shown } = chartEntries(bd[d.key], t.unresolved, d.label);
      const top = shown.filter((e) => !e.unresolved).slice(0, 3).map((e) => `${e.label} ${fmtPct(e.value)}%`).join(", ");
      const un = shown[shown.length - 1];
      const aria = `${d.title}: ${top || "no resolved holdings"}; ${UNRESOLVED} ${fmtPct(un.value)}%.`;
      const bar = strip(shown, aria);
      const resolvedEntries = all.filter((e) => !e.unresolved);
      const noLabels = resolvedEntries.length > 0 && resolvedEntries.every((e) => unknown(e.key));
      return h("figure", { class: bar ? "dist-card" : "dist-card no-strip", role: bar ? null : "group", "aria-label": bar ? null : aria },
        h("figcaption", {}, h("h4", {}, d.title),
          noLabels ? h("p", { class: "dist-sub" }, `The source gives no ${d.title.replace(/^By /, "")} for these holdings.`) : null),
        bar || h("p", { class: "dist-nostrip" }, "Some entries are negative, so no share bar is drawn; the bars start at zero."),
        bars(shown),
        altTable(`${d.title.toLowerCase()}, percent of net assets`, [d.title.replace(/^By /, "").replace(/^\w/, (c) => c.toUpperCase()), "% of net assets"],
          all.map((e) => ({ cells: [e.label, fmtPct(e.value)], unresolved: e.unresolved }))),
        provenance(f, rows));
    });
    cards.push(topTenCard(f, rows, t, bd));
    return h("section", { class: "dist", "aria-labelledby": "dist-title" },
      h("h3", { id: "dist-title" }, "Holdings by sector, country and asset class"),
      h("p", { class: "dist-intro" },
        `Percent of the fund's net assets over ${scope}, as the source reports them and never rescaled. `,
        "Each tile is one holding and its area is its weight; Unresolved, the weight the source does not tie to an ISIN, is always its own grey tile."),
      renderTreemap(f, rows, t),
      h("h4", { class: "dist-alt-title", id: "dist-alt" }, "The same weights as bars and tables"),
      h("div", { class: "dist-grid" }, cards));
  }

  /* ---------- treemap ---------- */

  function blockLabel(dim, key) {
    if (key === tm.DIRECT) return "Held directly";
    if (key === tm.NOT_LISTED) return "Not listed in this file";
    if (unknown(key)) return NOT_STATED;
    if (dim === "country") return countryName(key);
    if (dim === "asset") return key.charAt(0).toUpperCase() + key.slice(1);
    if (dim === "source") return sourceName(key);
    return key;
  }

  /** Block colours: the same label has the same colour in every fund (see colourOf). */
  function blockColours(blocks, dim) {
    const out = new Map();
    for (const b of blocks) {
      if (unknown(b.key) || b.key === tm.NOT_LISTED) out.set(b.key, TM.unknown);
      else out.set(b.key, colourOf(dim, b.key));
    }
    return out;
  }

  /* Text widths for fitting tile labels, measured with the page fonts on a canvas. */
  let measureCtx = null;
  function textWidth(text, font) {
    if (!measureCtx) {
      try {
        measureCtx = document.createElement("canvas").getContext("2d");
      } catch (e) {
        measureCtx = null;
      }
    }
    if (!measureCtx) return String(text).length * (parseFloat(font.split(" ")[1]) || 12) * 0.6;
    measureCtx.font = font;
    return measureCtx.measureText(String(text)).width;
  }

  /** The longest start of `text` that fits in `width` pixels, with an ellipsis when cut. */
  function fitText(text, width, font) {
    const str = String(text || "");
    if (width <= 0 || !str) return "";
    if (textWidth(str, font) <= width) return str;
    let lo = 0;
    let hi = str.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (textWidth(`${str.slice(0, mid).trimEnd()}…`, font) <= width) lo = mid;
      else hi = mid - 1;
    }
    return lo >= 2 ? `${str.slice(0, lo).trimEnd()}…` : "";
  }

  /** Mix a #rrggbb colour with paper: 0 keeps it, 1 is paper. */
  function tint(hex, amount) {
    const a = /^#(..)(..)(..)$/.exec(hex);
    const b = /^#(..)(..)(..)$/.exec(TM.paper);
    if (!a) return hex;
    return `#${[1, 2, 3].map((i) => Math.round(parseInt(a[i], 16) * (1 - amount) + parseInt(b[i], 16) * amount)
      .toString(16).padStart(2, "0")).join("")}`;
  }

  /**
   * The treemap: the fund's rows as tiles, area = weight, grouped into blocks by
   * sector, country, asset class, source or route. Blocks zoom in on click or tap;
   * negative weights are listed beside it, never drawn. The bars and tables below
   * it are its text alternative.
   */
  function renderTreemap(f, rows, t) {
    const dims = TM_DIMS.filter((d) => d.id !== "route" || tm.hasRoutes(rows));
    const st = { dim: tm.defaultDimension(f, rows), zoom: null, pinned: null, width: 0 };
    const uid = `tm${state.token}`;
    const map = h("div", { class: "tm-map" });
    const tip = h("div", { class: "tm-tip", role: "tooltip", id: `${uid}-tip`, hidden: true });
    const crumbs = h("nav", { class: "tm-crumbs", "aria-label": "Treemap level" });
    const side = h("div", { class: "tm-side" });
    const chips = h("div", { class: "tm-chips", role: "group", "aria-label": "Blocks" });
    const detail = h("p", { class: "tm-detail", "aria-live": "polite" });
    const hoverable = typeof matchMedia === "function" && matchMedia("(hover: hover)").matches;
    let infos = [];

    const radios = h("div", { class: "tm-switch", role: "radiogroup", "aria-label": "Group the holdings by" },
      h("span", { class: "tm-switch-label", "aria-hidden": "true" }, "Group by"),
      dims.map((d) => {
        const input = h("input", { type: "radio", name: `${uid}-dim`, value: d.id, id: `${uid}-${d.id}` });
        input.checked = d.id === st.dim;
        input.addEventListener("change", () => {
          if (!input.checked) return;
          st.dim = d.id;
          st.zoom = null;
          draw();
          announce(`Holdings grouped by ${d.short.toLowerCase()}.`);
        });
        return h("label", { class: "tm-opt", for: `${uid}-${d.id}` }, input, h("span", {}, d.label));
      }));

    const pct = (v) => `${fmtPct(v)}%`;
    const dimInfo = () => dims.find((d) => d.id === st.dim) || TM_DIMS[0];
    /** A block's label and size; with short positions in it, its long weight and its net weight. */
    const blockSummary = (b, lbl) => (Math.abs(b.net - b.value) > 0.005
      ? `${lbl}, ${pct(b.value)} long, ${pct(b.net)} net` : `${lbl}, ${pct(b.value)}`);

    function rowInfo(r, block) {
      return {
        title: r.name || r.isin || "Unnamed holding",
        lines: [
          r.isin ? ["ISIN", r.isin] : null,
          ["Weight", `${pct(r.weight)} of net assets`],
          ["Source", sourceName(r.source)],
          ["As of", r.as_of ? fmtDate(r.as_of) : "–"],
          r.depth > 0 && r.via ? ["Via", r.via] : null,
          r.asset === "fund" ? ["Note", "A fund no source has holdings for: not looked through"] : null,
          [dimInfo().short, block],
        ].filter(Boolean),
        isin: r.isin,
      };
    }

    function tileInfo(tile, block, blockKey) {
      if (tile.kind === "row" || tile.kind === "unexpanded") return rowInfo(tile.row, block);
      if (tile.kind === "small") {
        return { title: `${fmtInt(tile.n)} smaller holdings`, lines: [["Weight", `${pct(tile.value)} of net assets together`],
          [dimInfo().short, block], ["Note", "Too small to draw one by one; each is in the table below"]] };
      }
      if (blockKey === tm.NOT_LISTED) {
        return { title: "Not listed in this file", lines: [["Weight", `${pct(tile.value)} of net assets`],
          ["Note", `The other ${fmtInt(t.nRows - rows.length)} rows are in the full data of the release`]] };
      }
      return { title: `Others in ${block}`, lines: [["Weight", `${pct(tile.value)} of net assets`],
        ["Note", "Rows this file does not list (in the full data of the release)"]] };
    }

    function unresolvedInfo(v) {
      const un = f.unresolved || {};
      return { title: UNRESOLVED, lines: [["Weight", `${pct(v)} of net assets`],
        ["Note", un.note || "What the source does not tie to an ISIN: cash, derivatives, pools and lines without an identifier"],
        ["Source", sourceName(un.source || f.source)], ["As of", fmtDate(un.as_of || f.as_of)]] };
    }

    const ariaOf = (info) => `${info.title}: ${info.lines.map(([k, v]) => `${k} ${v}`).join("; ")}`;

    function showTip(info, x, y) {
      tip.replaceChildren(h("strong", {}, info.title),
        h("dl", {}, info.lines.map(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])));
      tip.hidden = false;
      const mw = map.clientWidth;
      const tw = tip.offsetWidth;
      const th = tip.offsetHeight;
      let left = x + 14;
      if (left + tw > mw) left = Math.max(0, x - tw - 14);
      let top = y + 14;
      if (top + th > map.clientHeight + 40) top = Math.max(0, y - th - 14);
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
    }
    const hideTip = () => (tip.hidden = true);

    function setDetail(info) {
      if (!info) return detail.replaceChildren();
      const fundIsin = info.isin && state.index && state.index.aliases[info.isin] && info.isin;
      detail.replaceChildren(h("span", {}, h("strong", {}, info.title), ". ",
        info.lines.map(([k, v], i) => [i ? "; " : null, `${k}: ${v}`]),
        fundIsin ? [". ", h("a", { href: `?isin=${encodeURIComponent(fundIsin)}`, onclick: (ev) => {
          if (ev.metaKey || ev.ctrlKey) return;
          ev.preventDefault();
          openFund(fundIsin, { focus: true });
        } }, "Open its look-through")] : null));
    }

    function zoomTo(key, focusFirst) {
      st.zoom = key;
      st.pinned = null;
      hideTip();
      draw();
      const b = st.model.blocks.find((x) => x.key === key);
      if (b) announce(`${blockLabel(st.dim, key)}: ${pct(b.value)} of net assets in ${fmtInt(b.tiles.length)} tiles. Escape goes back.`);
      if (focusFirst) {
        const first = map.querySelector("[data-tile]");
        if (first) first.focus({ preventScroll: true });
      }
    }

    function zoomOut() {
      const back = st.zoom;
      st.zoom = null;
      hideTip();
      draw();
      announce(`${dimInfo().all}.`);
      const el = back != null ? [...map.querySelectorAll("[data-block]")].find((g) => g.dataset.block === back) : null;
      if (el) el.focus({ preventScroll: true });
    }

    function label(g, x, y, w, hgt, fill, lines, opts) {
      const o = opts || {};
      const fs = Math.max(9.5, Math.min(o.max || 30, Math.sqrt(w * hgt) / 6.5));
      if (w < 30 || hgt < fs * 1.45) return;
      const colour = o.colour || tm.textOn(fill, TM.ink, TM.paper);
      const pad = Math.max(5, Math.min(10, fs * 0.45));
      const first = fitText(lines[0], w - pad * 2, `600 ${fs}px "IBM Plex Sans", system-ui, sans-serif`);
      if (!first) return;
      g.append(s("text", { x: (x + pad).toFixed(1), y: (y + pad * 0.6 + fs).toFixed(1), "font-size": fs.toFixed(1), fill: colour,
        class: "tm-label" }, first));
      if (lines[1] && hgt >= fs * 2.6) {
        const fs2 = Math.max(9, fs * 0.78);
        g.append(s("text", { x: (x + pad).toFixed(1), y: (y + pad * 0.6 + fs + fs2 * 1.2).toFixed(1), "font-size": fs2.toFixed(1),
          fill: colour, class: "tm-value" }, fitText(lines[1], w - pad * 2, `400 ${fs2}px "IBM Plex Sans", system-ui, sans-serif`)));
      }
    }

    function tileFill(tile, colour) {
      if (tile.kind === "small") return tint(colour, 0.38);
      if (tile.kind === "others") return tint(colour, 0.55);
      if (tile.kind === "unexpanded") return tint(colour, 0.25);
      return colour;
    }

    function drawTiles(parent, block, colour, x, y, w, hgt, interactive) {
      const lbl = blockLabel(st.dim, block.key);
      for (const c of tm.squarify(block.tiles, x, y, w, hgt)) {
        const tile = c.item;
        const fill = tileFill(tile, colour);
        const info = tileInfo(tile, lbl, block.key);
        const idx = infos.push(info) - 1;
        const g = s("g", { "data-tile": idx, class: `tm-tile tm-${tile.kind}` });
        if (interactive) {
          g.setAttribute("tabindex", "0");
          g.setAttribute("role", "button");
          g.setAttribute("aria-label", ariaOf(info));
        }
        g.append(s("rect", { x: c.x.toFixed(2), y: c.y.toFixed(2), width: Math.max(0, c.w).toFixed(2),
          height: Math.max(0, c.h).toFixed(2), fill, class: "tm-cell" }));
        if (tile.kind === "others" || tile.kind === "unexpanded") {
          g.append(s("rect", { x: c.x.toFixed(2), y: c.y.toFixed(2), width: Math.max(0, c.w).toFixed(2),
            height: Math.max(0, c.h).toFixed(2), fill: `url(#${uid}-hatch)`, "pointer-events": "none" }));
        }
        const name = tile.kind === "row" || tile.kind === "unexpanded" ? tile.row.name || tile.row.isin
          : tile.kind === "small" ? `${fmtInt(tile.n)} smaller`
            : block.key === tm.NOT_LISTED ? "Not listed here" : "Others";
        const second = tile.kind === "others" ? `${pct(tile.value)} in the full data`
          : tile.kind === "unexpanded" ? `${pct(tile.value)} not looked through` : pct(tile.value);
        label(g, c.x, c.y, c.w, c.h, fill, [name, second]);
        parent.append(g);
      }
    }

    function drawUnresolved(svg, c, v) {
      const info = unresolvedInfo(v);
      const idx = infos.push(info) - 1;
      const g = s("g", { "data-tile": idx, class: "tm-tile tm-unresolved", tabindex: 0, role: "button", "aria-label": ariaOf(info) },
        s("rect", { x: c.x.toFixed(2), y: c.y.toFixed(2), width: c.w.toFixed(2), height: c.h.toFixed(2), fill: TM.unresolved, class: "tm-cell" }));
      label(g, c.x, c.y, c.w, c.h, TM.unresolved, [UNRESOLVED, pct(v)], { colour: TM.ink2 });
      svg.append(g);
    }

    function measure() {
      const w = Math.max(280, Math.round(map.clientWidth || 640));
      const hgt = w >= 640 ? Math.round(Math.min(620, Math.max(340, w * 0.56))) : Math.round(Math.min(560, w * 1.15));
      return [w, hgt];
    }

    function draw() {
      const [W, H] = measure();
      st.width = W;
      infos = [];
      const area = W * H;
      const rough = tm.model(f, rows, t, st.dim);
      let zoomBlock = st.zoom != null ? rough.blocks.find((b) => b.key === st.zoom) : null;
      if (st.zoom != null && !zoomBlock) st.zoom = null;
      // Tiles under about 10 square pixels at this level are merged into one "smaller holdings" tile.
      const scope = zoomBlock ? zoomBlock.value : rough.total;
      const m = tm.model(f, rows, t, st.dim, { minValue: scope > 0 ? (scope * 10) / area : 0 });
      st.model = m;
      const colours = blockColours(m.blocks, st.dim);
      zoomBlock = st.zoom != null ? m.blocks.find((b) => b.key === st.zoom) : null;

      const svg = s("svg", { class: "tm-svg", viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "group",
        "aria-label": zoomBlock
          ? `Treemap of ${blockLabel(st.dim, zoomBlock.key)}, ${pct(zoomBlock.value)} of net assets. Each holding is a button; Escape goes back.`
          : `Treemap of the fund's holdings by ${dimInfo().short.toLowerCase()}. Each block is a button that zooms in.` },
        s("defs", {}, s("pattern", { id: `${uid}-hatch`, width: 6, height: 6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
          s("rect", { width: 2, height: 6, fill: TM.paper, opacity: 0.55 }))));

      if (zoomBlock) {
        drawTiles(svg, zoomBlock, colours.get(zoomBlock.key), 0, 0, W, H, true);
      } else {
        const items = m.blocks.map((b) => ({ block: b, value: b.value }));
        if (m.unresolved) items.push({ unresolved: true, value: m.unresolved });
        for (const c of tm.squarify(items, 0, 0, W, H)) {
          if (c.item.unresolved) {
            drawUnresolved(svg, c, c.item.value);
            continue;
          }
          const b = c.item.block;
          const colour = colours.get(b.key);
          const lbl = blockLabel(st.dim, b.key);
          const g = s("g", { class: "tm-block", "data-block": b.key, tabindex: 0, role: "button",
            "aria-label": `${lbl}: ${pct(b.value)} of net assets${Math.abs(b.net - b.value) > 0.005 ? ` in long positions, ${pct(b.net)} net` : ""}, ${fmtInt(b.n)} holdings${b.tiles.some((x) => x.kind === "others") ? " and others in the full data" : ""}. Zoom in.` });
          const band = c.h > 64 && c.w > 70 ? Math.min(22, Math.max(17, c.h * 0.08)) : 0;
          if (band) {
            g.append(s("rect", { x: c.x.toFixed(2), y: c.y.toFixed(2), width: c.w.toFixed(2), height: band.toFixed(2), fill: colour, class: "tm-band" }));
            const fs = Math.min(12.5, band * 0.62);
            const font = `600 ${fs}px "IBM Plex Sans", system-ui, sans-serif`;
            // The share always shows; the label gives way first.
            const need = Math.min(textWidth(lbl, font), fs * 7);
            const tail = [blockSummary(b, ""), `, ${pct(b.value)}`].find((x) => c.w - 10 - textWidth(x, font) >= need) || `, ${pct(b.value)}`;
            const room = c.w - 10 - textWidth(tail, font);
            const head = room > fs * 2 ? fitText(lbl, room, font) : "";
            g.append(s("text", { x: (c.x + 5).toFixed(1), y: (c.y + band * 0.5 + fs * 0.36).toFixed(1), "font-size": fs.toFixed(1),
              fill: tm.textOn(colour, TM.ink, TM.paper), class: "tm-block-label" },
              head ? `${head}${tail}` : fitText(tail.replace(/^, /, ""), c.w - 10, font)));
          }
          drawTiles(g, b, colour, c.x, c.y + band, c.w, c.h - band, false);
          g.append(s("rect", { x: c.x.toFixed(2), y: c.y.toFixed(2), width: c.w.toFixed(2), height: c.h.toFixed(2), class: "tm-outline" }));
          g.addEventListener("click", (ev) => {
            ev.stopPropagation();
            zoomTo(b.key, false);
          });
          g.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter" || ev.key === " ") {
              ev.preventDefault();
              zoomTo(b.key, true);
            }
          });
          svg.append(g);
        }
      }
      map.replaceChildren(svg, tip);
      tip.hidden = true;
      drawCrumbs(zoomBlock);
      drawChips(m, colours, zoomBlock);
      drawSide(m, colours, zoomBlock);
      if (!zoomBlock) setDetail(null);
    }

    function drawCrumbs(zoomBlock) {
      const all = dimInfo().all;
      if (!zoomBlock) {
        crumbs.replaceChildren(h("span", { class: "tm-crumb", "aria-current": "true" }, all),
          h("span", { class: "tm-hint" }, hoverable ? "Click a block to zoom in." : "Tap a block to zoom in."));
        return;
      }
      const back = h("button", { type: "button", class: "tm-crumb tm-back" }, all);
      back.addEventListener("click", zoomOut);
      crumbs.replaceChildren(back, h("span", { class: "tm-sep", "aria-hidden": "true" }, "›"),
        h("span", { class: "tm-crumb", "aria-current": "true" }, blockSummary(zoomBlock, blockLabel(st.dim, zoomBlock.key))),
        h("span", { class: "tm-hint" }, hoverable ? "Esc or the first link goes back." : "Tap a tile for its details."));
    }

    /** One colour chip per block under the map; a chip zooms into its block, the pressed one back out. */
    function drawChips(m, colours, zoomBlock) {
      const shown = m.blocks.slice(0, 16);
      chips.replaceChildren(...shown.map((b) => {
        const on = zoomBlock && zoomBlock.key === b.key;
        const btn = h("button", { type: "button", class: "tm-chip", "aria-pressed": on ? "true" : "false",
          style: `--chip:${colours.get(b.key)}` },
          h("i", { class: "sw" }), h("span", {}, blockLabel(st.dim, b.key)), h("b", {}, pct(b.value)));
        btn.addEventListener("click", () => (on ? zoomOut() : zoomTo(b.key, false)));
        return btn;
      }),
      m.unresolved ? h("span", { class: "tm-chip is-unresolved" }, h("i", { class: "sw sw-unresolved" }),
        h("span", {}, UNRESOLVED), h("b", {}, pct(m.unresolved))) : "",
      m.blocks.length > shown.length ? h("span", { class: "tm-more" },
        `+ ${fmtInt(m.blocks.length - shown.length)} smaller, ${pct(sum(m.blocks.slice(shown.length).map((b) => b.value)))}`) : "");
    }

    function drawSide(m, colours, zoomBlock) {
      const parts = [];
      const negs = zoomBlock ? m.negatives.filter((x) => x.key === zoomBlock.key) : m.negatives;
      const unlisted = zoomBlock ? m.unlisted.filter((x) => x.key === zoomBlock.key) : m.unlisted;
      if (negs.length || unlisted.length) {
        const top = negs.slice(0, 10);
        const total = sum(negs.map((x) => x.row.weight)) + sum(unlisted.map((x) => x.value));
        parts.push(h("h4", {}, "Short positions and written options"),
          h("p", { class: "tm-side-note" }, `Negative weights have no area, so they are listed here and not drawn: ${pct(total)} together${zoomBlock ? " in this block" : ""}.`),
          h("ol", { class: "tm-negs" },
            top.map((x) => h("li", {}, h("span", { class: "tm-neg-name" }, x.row.name || x.row.isin,
              h("span", { class: "sub" }, [x.row.isin, x.row.depth > 0 && x.row.via ? `via ${x.row.via}` : null, sourceLabel(x.row.source)].filter(Boolean).join(", "))),
            h("span", { class: "tm-neg-val neg" }, pct(x.row.weight)))),
            unlisted.map((x) => h("li", {}, h("span", { class: "tm-neg-name" }, `Rows not listed here, ${blockLabel(st.dim, x.key)}`,
              h("span", { class: "sub" }, "net, in the full data")), h("span", { class: "tm-neg-val neg" }, pct(x.value))))),
          negs.length > top.length ? h("p", { class: "tm-more" }, `and ${fmtInt(negs.length - top.length)} more, all in the table below`) : null);
      }
      if (m.unresolvedNegative) {
        parts.push(h("p", { class: "tm-side-note" }, h("strong", {}, `${UNRESOLVED} ${pct(m.unresolvedNegative)}. `),
          "The positions add up to more than the fund's net assets, so the unresolved weight is negative and has no tile."));
      }
      const nodes = parts.filter(Boolean);
      side.replaceChildren(...nodes);
      side.hidden = !nodes.length;
    }

    map.addEventListener("pointermove", (ev) => {
      if (ev.pointerType !== "mouse") return;
      const g = ev.target.closest && ev.target.closest("[data-tile]");
      if (!g) return hideTip();
      const box = map.getBoundingClientRect();
      showTip(infos[Number(g.dataset.tile)], ev.clientX - box.left, ev.clientY - box.top);
    });
    map.addEventListener("pointerleave", hideTip);
    map.addEventListener("click", (ev) => {
      const g = ev.target.closest && ev.target.closest("[data-tile]");
      if (!g || g.closest("[data-block]")) return;
      const info = infos[Number(g.dataset.tile)];
      setDetail(info);
      if (!hoverable) {
        // A second tap on the same tile closes its tooltip.
        if (st.pinned === g.dataset.tile && !tip.hidden) {
          st.pinned = null;
          return hideTip();
        }
        st.pinned = g.dataset.tile;
        const box = map.getBoundingClientRect();
        const r = g.getBoundingClientRect();
        showTip(info, r.left - box.left + Math.min(r.width / 2, 40), r.top - box.top + Math.min(r.height / 2, 30));
      }
    });
    map.addEventListener("focusin", (ev) => {
      const g = ev.target.closest && ev.target.closest("[data-tile]");
      if (!g) return hideTip();
      const info = infos[Number(g.dataset.tile)];
      const box = map.getBoundingClientRect();
      const r = g.getBoundingClientRect();
      showTip(info, r.left - box.left + Math.min(r.width / 2, 40), r.top - box.top + Math.min(r.height / 2, 30));
    });
    map.addEventListener("focusout", hideTip);
    map.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && st.zoom != null) {
        ev.preventDefault();
        zoomOut();
      } else if ((ev.key === "Enter" || ev.key === " ") && ev.target.closest && ev.target.closest("[data-tile]")) {
        ev.preventDefault();
        setDetail(infos[Number(ev.target.closest("[data-tile]").dataset.tile)]);
      }
    });

    const wrap = h("figure", { class: "tm", "aria-labelledby": `${uid}-cap` },
      h("div", { class: "tm-head" },
        h("div", {},
          h("figcaption", { id: `${uid}-cap`, class: "tm-cap" }, "Holdings as tiles"),
          h("p", { class: "tm-total" }, h("strong", {}, `${fmtPct(t.resolved, 2)}%`), " of net assets resolved",
            Number.isFinite(t.unresolved) ? `, ${fmtPct(t.unresolved, 2)}% unresolved` : null)),
        radios),
      crumbs,
      h("div", { class: "tm-body" }, map, side),
      chips,
      detail,
      h("p", { class: "tm-note" },
        "Area is percent of net assets. Hatched tiles are rows this file does not list (in the full data of the release) or funds that could not be looked through. ",
        h("a", { href: "#dist-alt" }, "The same weights as bars and tables"), "."),
      provenance(f, rows));

    // Draw once the figure is in the page and its width is known; redraw when the width changes.
    // A timer, not only an animation frame, so a page opened in a background tab draws too.
    let started = false;
    const start = () => {
      if (started || !wrap.isConnected) return;
      started = true;
      draw();
      // A tap anywhere outside the map closes a tooltip opened by tapping a tile.
      const outside = (ev) => {
        if (!wrap.isConnected) return document.removeEventListener("pointerdown", outside);
        if (!map.contains(ev.target)) hideTip();
      };
      document.addEventListener("pointerdown", outside);
      if (typeof ResizeObserver === "function") {
        let pending = 0;
        const ro = new ResizeObserver(() => {
          if (!wrap.isConnected) return ro.disconnect();
          clearTimeout(pending);
          pending = setTimeout(() => {
            if (Math.abs(Math.round(map.clientWidth) - st.width) > 2) draw();
          }, 80);
        });
        ro.observe(map);
      }
    };
    requestAnimationFrame(start);
    setTimeout(start, 30);
    return wrap;
  }

  function topTenCard(f, rows, t, bd) {
    const tops = topHoldings(rows).map((x) => ({ ...x, color: C.data }));
    const top10 = bd.top10_pct != null ? Number(bd.top10_pct) : sum(tops.map((x) => x.value));
    const others = t.inRows - top10;
    const summary = [
      { label: "Ten largest together", value: top10, color: C.data },
      { label: "All other holdings", value: others, color: C.stone, other: true },
      { label: UNRESOLVED, value: t.unresolved, unresolved: true },
    ];
    const aria = `Ten largest holdings: ${fmtPct(top10)}% of net assets; all other holdings ${fmtPct(others)}%; ${UNRESOLVED} ${fmtPct(t.unresolved)}%.`;
    const bar = strip(summary, aria);
    return h("figure", { class: bar ? "dist-card dist-card-wide" : "dist-card dist-card-wide no-strip", role: bar ? null : "group", "aria-label": bar ? null : aria },
      h("figcaption", {}, h("h4", {}, "Ten largest holdings"),
        h("p", { class: "dist-sub" }, `Together ${fmtPct(top10, 2)}% of net assets.`)),
      bar || h("p", { class: "dist-nostrip" }, "Some totals are negative, so no share bar is drawn."),
      bars(tops.concat(summary.slice(1))),
      altTable("ten largest holdings, percent of net assets", ["Holding", "ISIN", "% of net assets"],
        tops.map((x) => ({ cells: [x.label, x.isin, fmtPct(x.value)] }))
          .concat(summary.map((x) => ({ cells: [x.label, "", fmtPct(x.value)], unresolved: x.unresolved })))),
      provenance(f, rows));
  }

  /* ---------- holdings table ---------- */

  function renderTable(f, rows, fof, tot) {
    const cols = [
      { key: "isin", label: "ISIN", type: "s", cls: "col-isin" },
      { key: "name", label: "Name", type: "s" },
      { key: "weight", label: "Weight %", type: "n", num: true },
      { key: "asset", label: "Asset class", type: "s", opt: true },
      { key: "country", label: "Country", type: "s", opt: true },
      { key: "sector", label: "Sector", type: "s", opt: true },
      { key: "source", label: "Source", type: "s" },
      { key: "as_of", label: "As of", type: "s", opt: true },
    ];
    if (fof) cols.push({ key: "via", label: "Via", type: "s", opt: true });

    const t = { sort: null, dir: -1, all: false, filter: "" };
    const tbody = h("tbody");
    const more = h("button", { class: "btn btn-ghost btn-sm", type: "button" });
    const count = h("p", {});
    const ths = cols.map((c) => {
      const btn = h("button", { type: "button" }, c.label);
      const th = h("th", { scope: "col", class: [c.num ? "num" : "", c.opt ? "col-opt" : "", c.cls || ""].join(" ").trim() || null,
        "aria-sort": c.key === "weight" ? "descending" : "none" }, btn);
      btn.addEventListener("click", () => {
        const current = t.sort || "weight";
        t.dir = current === c.key ? -t.dir : c.type === "n" ? -1 : 1;
        t.sort = c.key;
        ths.forEach((x) => x.setAttribute("aria-sort", "none"));
        th.setAttribute("aria-sort", t.dir > 0 ? "ascending" : "descending");
        draw();
        announce(`Sorted by ${c.label.toLowerCase()}, ${t.dir > 0 ? "ascending" : "descending"}.`);
      });
      return th;
    });

    function sorted() {
      const q = norm(t.filter);
      const out = q ? rows.filter((r) => norm(`${r.isin || ""} ${r.name} ${r.asset} ${r.via} ${r.country} ${countryName(r.country) || ""} ${r.sector}`).includes(q)) : rows.slice();
      if (t.sort) {
        const c = cols.find((x) => x.key === t.sort);
        out.sort((a, b) => {
          const x = a[c.key], y = b[c.key];
          if (x == null || x === "") return 1;
          if (y == null || y === "") return -1;
          return (c.type === "n" ? x - y : String(x).localeCompare(String(y))) * t.dir || a.i - b.i;
        });
      }
      return out;
    }

    function draw() {
      const out = sorted();
      const shown = t.all ? out : out.slice(0, FIRST_ROWS);
      tbody.replaceChildren(...shown.map((r) => rowEl(r, cols, f)));
      more.hidden = out.length <= FIRST_ROWS || t.all;
      more.textContent = `Show all ${fmtInt(out.length)} rows`;
      count.textContent = `Showing ${fmtInt(shown.length)} of ${fmtInt(out.length)} rows${t.filter ? " matching the filter" : ""}` +
        (tot.truncated ? `, the largest ${fmtInt(rows.length)} of the fund's ${fmtInt(tot.nRows)} rows.` : ".");
    }
    state.redrawTable = draw;

    more.addEventListener("click", () => {
      t.all = true;
      draw();
      announce(`Showing all ${fmtInt(rows.length)} rows.`);
    });

    const filter = h("input", { class: "filter", type: "search", placeholder: "Filter rows by ISIN, name, country…", "aria-label": "Filter rows" });
    let ft = 0;
    filter.addEventListener("input", () => {
      t.filter = filter.value;
      draw();
      clearTimeout(ft);
      ft = setTimeout(() => announce(count.textContent), 500);
    });

    const csv = h("button", { class: "btn btn-ghost btn-sm", type: "button" }, "Download CSV");
    csv.addEventListener("click", () => downloadCsv(f, rows, tot));
    const src = state.sources[f.source] || {};

    const footRow = (name, why, weight, srcId, asOf, cls) => {
      const cells = {
        isin: h("td", { class: "isin col-isin" }, "—"),
        name: h("td", { class: "name" }, name, h("span", { class: "why" }, why)),
        weight: h("td", { class: `num${weight < 0 ? " neg" : ""}` }, fmtPct(weight)),
        source: h("td", { class: "src" }, badge(srcId)),
        as_of: h("td", { class: "col-opt dim" }, asOf || ""),
      };
      return h("tr", { class: cls }, cols.map((c) => cells[c.key] || h("td", { class: c.opt ? "col-opt" : null }, "")));
    };
    const un = f.unresolved || {};
    const unWhy = [un.note, `100 minus the resolved weight of all ${fmtInt(tot.nRows != null ? tot.nRows : rows.length)} rows: what the source does not tie to an ISIN.`]
      .filter(Boolean).join(" ");
    const foot = h("tfoot", {},
      tot.truncated
        ? footRow("Not listed here", h("span", {}, `The other ${fmtInt(tot.nRows - rows.length)} rows, all resolved to ISINs, are in the `,
          safeUrl(f.full_data_url) ? ext(f.full_data_url, "full Parquet file") : "full Parquet file", "."),
          tot.notListed, f.source, f.as_of, "not-listed")
        : null,
      footRow("Unresolved weight", unWhy, tot.unresolved, un.source || f.source, un.as_of || f.as_of, "unresolved"));

    const captionText = `Constituents of ${f.name}, largest first. Weights are percent of net assets, never rescaled. Source: ${src.name || sourceLabel(f.source)}, as of ${f.as_of || "unknown"}.`;
    const table = h("table", { class: "holdings" }, h("caption", { class: "sr-only" }, captionText), h("thead", {}, h("tr", {}, ths)), tbody, foot);
    draw();

    return h("details", { class: "holdings-block" },
      h("summary", {}, h("span", { class: "holdings-sum-title" }, `All ${fmtInt(tot.nRows != null ? tot.nRows : rows.length)} holdings as a table`),
        h("span", { class: "holdings-sum-hint" }, "Sort, filter, CSV")),
      h("div", { class: "toolbar" }, filter,
        h("div", { class: "actions" }, csv,
          h("a", { class: "btn btn-ghost btn-sm", href: fundUrl(f.id), type: "application/json" }, "JSON"),
          safeUrl(f.source_url) ? h("a", { class: "btn btn-ghost btn-sm", href: f.source_url, rel: "noopener" }, "Source file") : null)),
      h("p", { class: "table-caption" }, captionText),
      h("div", { class: "table-wrap" }, table),
      h("div", { class: "table-foot" }, count, more),
      h("p", { class: "table-foot" },
        h("span", {}, "Data: ", safeUrl(f.source_url) ? ext(f.source_url, src.name || sourceLabel(f.source)) : src.name || sourceLabel(f.source),
          f.credit ? [". ", linkify(f.credit)] : null, `. As of ${f.as_of || "unknown"}. openbasket only gathers this data; check the source before relying on it.`)));
  }

  function rowEl(r, cols, f) {
    const fundLink = r.isin && state.index && state.index.aliases[r.isin];
    const isinCell = r.isin
      ? fundLink
        ? h("a", { href: `?isin=${encodeURIComponent(r.isin)}`, title: "This holding is a fund: open its look-through",
          onclick: (ev) => { if (!ev.metaKey && !ev.ctrlKey) { ev.preventDefault(); openFund(r.isin, { focus: true }); } } }, h("code", {}, r.isin))
        : h("code", {}, r.isin)
      : "—";
    // On phones the optional columns are hidden, so the ISIN, as-of date and route go under the name.
    const sub = [r.isin || "no ISIN", r.as_of ? `as of ${r.as_of}` : null, r.depth > 0 && r.via ? `via ${r.via}` : null].filter(Boolean).join(", ");
    const cells = {
      isin: h("td", { class: "isin col-isin" }, isinCell),
      name: h("td", { class: "name" }, r.name, h("span", { class: "sub" }, sub)),
      weight: h("td", { class: `num${r.weight < 0 ? " neg" : ""}` }, fmtPct(r.weight)),
      asset: h("td", { class: "col-opt dim" }, r.asset),
      country: h("td", { class: "col-opt dim", title: countryName(r.country) !== r.country ? countryName(r.country) : null }, r.country),
      sector: h("td", { class: "col-opt dim" }, r.sector),
      source: h("td", { class: "src" }, badge(r.source)),
      as_of: h("td", { class: "col-opt dim" }, r.as_of || ""),
      via: h("td", { class: "col-opt dim" }, r.depth > 0 ? r.via : "direct"),
    };
    return h("tr", {}, cols.map((c) => cells[c.key]));
  }

  /* ---------- CSV ---------- */

  const csvCell = core.csvCell;

  function downloadCsv(f, rows, tot) {
    const header = ["fund_id", "fund_isin", "fund_name", "constituent_isin", "name", "weight_pct", "asset_class", "country", "sector",
      "source", "source_name", "source_licence", "credit", "as_of", "depth", "via", "fund_source_url", "file_truncated", "full_data_url"];
    const credit = (x) => (x === f.source ? f.credit : state.sources[x] && state.sources[x].credit) || "";
    const line = (r) => [f.id, f.isin, f.name, r.isin, r.name, r.weight, r.asset, r.country, r.sector, r.source, sourceName(r.source),
      (state.sources[r.source] || {}).licence || "", credit(r.source), r.as_of, r.depth, r.via, f.source_url, tot.truncated,
      f.full_data_url].map(csvCell).join(",");
    const lines = [header.join(","), ...rows.map(line), ...core.closingRows(f, rows, tot).map(line)];
    const blob = new Blob(["﻿" + lines.join("\r\n") + "\r\n"], { type: "text/csv;charset=utf-8" });
    const a = h("a", { download: `openbasket_${f.id}_${f.as_of || "undated"}${tot.truncated ? "_largest" : ""}.csv` });
    a.href = URL.createObjectURL(blob);
    document.body.append(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 0);
  }

  /* ---------- the field behind the search ---------- */

  /* The home page shows the fund named in <canvas data-fund>; a fund page shows that fund. */
  const fieldCanvas = $("canvas.field");
  const field = fieldCanvas && window.OpenbasketField ? window.OpenbasketField.start(fieldCanvas, { alpha: 0.9, centerX: 0.56, centerY: 0.6 }) : null;
  let homeWeights = null;
  function fieldShow(f) {
    if (!field) return;
    const ws = window.OpenbasketField.weightsOf(f);
    if (ws.length >= 3) field.setWeights(ws);
    else fieldHome();
  }
  function fieldHome() {
    if (!field || !fieldCanvas.dataset.fund) return;
    if (homeWeights) return field.setWeights(homeWeights);
    const token = state.token;
    getJSON(fundUrl(fieldCanvas.dataset.fund)).then((f) => {
      homeWeights = window.OpenbasketField.weightsOf(f);
      if (token === state.token && homeWeights.length) field.setWeights(homeWeights);
    }).catch(() => {});
  }

  /* ---------- start ---------- */

  function start() {
    const year = $("#year");
    if (year) year.textContent = new Date().getFullYear();
    setupApi();
    setupSearch();
    const metaReady = loadMeta();
    const route = (opts) => {
      const id = idFromLocation();
      const replace = core.fundFromHash(location.search, location.hash);
      if (id) metaReady.finally(() => openFund(id, { push: false, replace, ...opts }));
      else {
        state.shownId = null;
        state.token++;
        section.hidden = true;
        body.classList.remove("has-fund");
        document.title = "openbasket: fund holdings from public filings";
        fieldHome();
      }
    };
    // Back and forward between funds. A click on an in-page link (#api, #top) also fires popstate;
    // it leaves the fund in the address unchanged, so nothing is reloaded and the browser scrolls.
    window.addEventListener("popstate", () => {
      if (idFromLocation() !== state.shownId) route({ scroll: true });
    });
    // #ISIN deep links typed into the address bar. Other hashes are left to the browser.
    window.addEventListener("hashchange", () => {
      const id = core.hashRoute(location.hash, state.shownId);
      if (id) metaReady.finally(() => openFund(id, { push: false, replace: true, scroll: true }));
    });
    route({ scroll: true });
  }

  start();
})();
