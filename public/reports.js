// Results & Reports — «النتائج والتقارير» · Momentum Nova.
// Read-only: this page reads reports and saved test runs. It never places, changes or cancels an order.

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ------------------------------------------------------------------ constants
const LS = { source: 'reports.source', seen: 'reports.seenNotifs' };
const TABS = ['summary', 'backtests', 'trades', 'analysis', 'compare'];
const SYMBOL_RE = /^[A-Z][A-Z0-9.]{0,9}$/;
const ARABIC_RE = /[؀-ۿ]/;
const MINUS = '−';
const PAGE = 25;
const GREEN = '#2ee57c';
const RED = '#ff4d63';
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const WEEKDAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const PERIOD_LABEL = { '1m': 'آخر شهر', '3m': 'آخر 3 أشهر', '6m': 'آخر 6 أشهر', '12m': 'آخر 12 شهرًا', ytd: 'منذ بداية السنة', all: 'كل الفترة' };
const SOURCE_LABEL = { sample: 'عيّنة العرض', account: 'صفقات الحساب', backtest: 'اختبار تاريخي' };
const RUN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATA_LABEL = { alpaca: 'Alpaca', polygon: 'Massive (Polygon)', ibkr: 'Interactive Brokers', demo: 'Demo' };
const QUALITY_AR = { ok: 'لحظية', partial: 'جزئية', delayed: 'متأخرة', verifying: 'قيد التحقق', unavailable: 'غير متاحة', simulated: 'محاكاة' };
const SUBTITLE = 'تحليل الأداء، تقارير مفصلة، واختبارات تاريخية للاستراتيجيات';
const CMP_COLORS = ['#2ee57c', '#59b2ff', '#a78bfa', '#ffb020', '#ff6b9a', '#34d3c9'];
// Plain colored monograms (no company logos).
const LOGO_BG = { NVDA: '#5c9a06', TSLA: '#cf2230', PLTR: '#2a303c', AMD: '#15181d', IONQ: '#4b2d9c', AAPL: '#3a4150', MSFT: '#1f6fc4', META: '#1d5fd1', AMZN: '#c77812', GOOGL: '#2f7de1' };

const SECTIONS = {
  home: {
    title: 'الرئيسية',
    text: 'ستجمع الصفحة الرئيسية ملخّص يومك: أقوى أسهم الزخم الآن، مراكزك المفتوحة، وآخر التنبيهات. إلى أن تكتمل، استخدم ماسح الأسهم أو النتائج والتقارير.',
    links: [['/', 'افتح ماسح الأسهم'], ['#/reports/summary', 'النتائج والتقارير']],
  },
  watchlist: {
    title: 'قائمة المتابعة',
    text: 'متابعة الأسهم التي تختارها من الماسح بسعرها وحجمها لحظة بلحظة. هذا القسم قيد البناء؛ الأسهم المرشّحة تظهر الآن في ماسح الأسهم.',
    links: [['/', 'افتح ماسح الأسهم']],
  },
  charts: {
    title: 'تحليل الرسوم',
    text: 'رسوم الشموع مع VWAP ومستويات ما قبل الافتتاح لكل سهم. هذا القسم قيد البناء.',
    links: [['/', 'افتح ماسح الأسهم']],
  },
  alerts: {
    title: 'التنبيهات والإشعارات',
    text: 'سجل كامل للتنبيهات: إشارات الدخول، الخروج التلقائي، وتحذيرات جودة البيانات. هذا القسم قيد البناء؛ آخر الإشعارات تظهر الآن من زر الجرس في الأعلى.',
    links: [['#/reports/summary', 'النتائج والتقارير']],
  },
  strategies: {
    title: 'الاستراتيجيات',
    text: 'عرض الاستراتيجيات ونسخها المحفوظة. شروط الدخول السبعة المعتمدة في الماسح لا تتغيّر من هنا. هذا القسم قيد البناء؛ يمكنك الآن مقارنة الاستراتيجيات من تبويب «مقارنة الاستراتيجيات».',
    links: [['#/reports/compare', 'مقارنة الاستراتيجيات']],
  },
  paper: {
    title: 'التداول التجريبي',
    text: 'أوامر حساب Alpaca التجريبي (Paper) تُرسل الآن من ماسح الأسهم عبر تذكرة الشراء، مع الخروج التلقائي. صفحة مستقلة للأوامر والمراكز قيد البناء.',
    links: [['/', 'افتح ماسح الأسهم']],
  },
  risk: {
    title: 'إدارة المخاطر',
    text: 'حدود المخاطرة لكل صفقة وأقصى قيمة للمركز مطبّقة الآن في الماسح عند حساب كمية الشراء. صفحة مستقلة لعرضها قيد البناء.',
    links: [['/', 'افتح ماسح الأسهم']],
  },
};

const state = {
  meta: null,
  status: null,
  statusOk: false,
  runs: null,
  view: 'reports',
  tab: 'summary',
  params: null,
  report: null,
  reportKey: '',
  compare: null,
  compareKey: '',
  seq: 0,
  cseq: 0,
  animate: false,
  hidden: new Set(),
  t: { q: '', outcome: 'all', sort: 'closedAt', dir: -1, page: 1 },
};

// ------------------------------------------------------------------ formatting
const NF = new Map();
function nf(d) {
  if (!NF.has(d)) NF.set(d, new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
  return NF.get(d);
}
const round = (v, d = 0) => Math.round(v * 10 ** d) / 10 ** d;
const ok = (v) => v != null && Number.isFinite(v);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function num(v, d = 0) {
  if (!ok(v)) return '—';
  const r = round(v, d);
  return (r < 0 ? MINUS : '') + nf(d).format(Math.abs(r));
}
function money(v, d = 2, sign = false) {
  if (!ok(v)) return '—';
  const r = round(v, d);
  const s = `$${nf(d).format(Math.abs(r))}`;
  return r < 0 ? MINUS + s : sign && r > 0 ? `+${s}` : s;
}
function pct(v, d = 1, sign = true) {
  if (!ok(v)) return '—';
  const r = round(v, d);
  const s = `${nf(d).format(Math.abs(r))}%`;
  return r < 0 ? MINUS + s : sign && r > 0 ? `+${s}` : s;
}
function moneyK(v) {
  const a = Math.abs(v);
  const s = a >= 1000 ? `$${round(a / 1000, 1)}k` : `$${round(a)}`;
  return (v < 0 ? MINUS : '') + s;
}
const cls = (v) => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const price = (v) => (ok(v) ? nf(v < 1 ? 4 : 2).format(v) : '—');
const qtyFmt = (q) => (Number.isInteger(q) ? nf(0).format(q) : String(round(q, 4)));
/** Arabic counted nouns: 3–10 take the plural form (دقائق، صفقات)، the rest the singular. */
const few = (n) => {
  const k = Math.abs(Math.round(n)) % 100;
  return k >= 3 && k <= 10;
};
const tradesN = (n) => `${nf(0).format(n)} ${few(n) ? 'صفقات' : 'صفقة'}`;
function dur(min) {
  if (!ok(min)) return '—';
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} ${few(m) ? 'دقائق' : 'دقيقة'}`;
  if (m < 1440) {
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `${h} س ${r} د` : `${h} ${few(h) ? 'ساعات' : 'ساعة'}`;
  }
  const d = Math.round(m / 1440);
  return `${d} ${few(d) ? 'أيام' : 'يوم'}`;
}

const ETF = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
function et(ms) {
  const o = {};
  for (const p of ETF.formatToParts(ms)) o[p.type] = p.value;
  return { y: +o.year, mo: +o.month, d: +o.day, ymd: `${o.year}-${o.month}-${o.day}`, hm: `${o.hour}:${o.minute}` };
}
function dateAr(ymd, withYear = true) {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}
function monthAr(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
}

function brokerLabel() {
  const b = state.status?.broker ?? state.meta?.broker?.name;
  const live = state.status ? state.status.live : state.meta?.broker?.live;
  if (b === 'demo') return 'محاكي التطبيق (Demo)';
  if (b === 'alpaca') return live ? 'Alpaca Live' : 'Alpaca Paper';
  return b || '—';
}
const emptyHtml = (msg) => `<div class="empty">${esc(msg)}</div>`;
const emptyText = () => (state.params?.source === 'account' ? 'لا توجد صفقات مغلقة في حسابك خلال هذه الفترة' : 'لا توجد صفقات في هذه الفترة');

function logo(sym) {
  let h = 0;
  for (const ch of sym) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const bg = LOGO_BG[sym] || `hsl(${h % 360} 50% 36%)`;
  return `<span class="logo" style="background:${bg}" aria-hidden="true">${esc(sym[0])}</span>`;
}
const ARROW_UP = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 9.5 9.5 2.5M4 2.5h5.5V8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ARROW_DN = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 2.5 9.5 9.5M9.5 4v5.5H4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const sideAr = (side) => (side === 'short' ? 'بيع' : 'شراء');
const dirCell = (side) => (side === 'short' ? `<span class="dir short">بيع ${ARROW_DN}</span>` : `<span class="dir long">شراء ${ARROW_UP}</span>`);

// ------------------------------------------------------------------ server
async function api(path, opts = {}) {
  const res = await fetch(path, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  let body = null;
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) throw new Error(body?.error || `HTTP ${res.status}`);
  return body;
}

// ------------------------------------------------------------------ small UI helpers
function notice(html, kind = 'error') {
  const n = $('#notice');
  if (!html) {
    n.hidden = true;
    return;
  }
  n.className = kind === 'info' ? 'notice is-info' : 'notice';
  n.innerHTML = html;
  n.hidden = false;
}
let toastTimer = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 3200);
}
function showTip(html, x, y) {
  const t = $('#chartTip');
  t.innerHTML = html;
  t.hidden = false;
  const w = t.offsetWidth;
  const h = t.offsetHeight;
  let left = x + 14;
  let top = y + 14;
  if (left + w > innerWidth - 8) left = x - w - 14;
  if (top + h > innerHeight - 8) top = y - h - 14;
  t.style.left = `${Math.max(8, left)}px`;
  t.style.top = `${Math.max(8, top)}px`;
}
const hideTip = () => ($('#chartTip').hidden = true);
function fillSelect(sel, items, value) {
  sel.innerHTML = items.map((x) => `<option value="${esc(x.id)}">${esc(x.name ?? x.label)}</option>`).join('');
  if (value != null) sel.value = value;
}
const strategiesFor = (source) => (source === 'account' ? state.meta.accountStrategies : source === 'backtest' ? state.meta.backtestStrategies : state.meta.strategies);
const tfLabel = (id) => state.meta.timeframes.find((t) => t.id === id)?.label || id;
const strategyName = (source, id) => strategiesFor(source).find((s) => s.id === id)?.name || id;

// ------------------------------------------------------------------ routing
function query(p, keys = ['source', 'period', 'tf', 'strategy', 'symbol', 'capital', 'run']) {
  const u = new URLSearchParams();
  for (const k of keys) if (p[k] != null && p[k] !== '') u.set(k, p[k]);
  return u.toString();
}
const hashFor = (tab, p) => `#/reports/${tab}?${query(p)}`;

function defaults(source) {
  const bt = source === 'backtest';
  return { source, period: bt ? 'all' : '3m', tf: bt ? '1m' : '5m', strategy: strategiesFor(source)[0].id, symbol: 'ALL', capital: '' };
}
function readParams(q) {
  if (![...q.keys()].length && state.params) return { ...state.params };
  const m = state.meta;
  const s0 = q.get('source') || localStorage.getItem(LS.source);
  const p = defaults(m.sources.includes(s0) ? s0 : 'sample');
  const period = q.get('period');
  if (m.periods.includes(period)) p.period = period;
  const tf = q.get('tf');
  if (m.timeframes.some((t) => t.id === tf)) p.tf = tf;
  const strategy = q.get('strategy');
  if (strategiesFor(p.source).some((s) => s.id === strategy)) p.strategy = strategy;
  const sym = String(q.get('symbol') || 'ALL').toUpperCase();
  if (sym === 'ALL' || SYMBOL_RE.test(sym)) p.symbol = sym;
  const cap = Number(q.get('capital'));
  if (q.get('capital') && cap >= 100 && cap <= 1e9) p.capital = String(cap);
  if (p.source === 'backtest') {
    p.tf = '1m';
    if (RUN_RE.test(q.get('run') || '')) p.run = q.get('run');
  }
  return p;
}

function go(tab, p, replace = false) {
  const h = hashFor(tab, p);
  if (location.hash === h) return route();
  if (replace) {
    history.replaceState(null, '', h);
    route();
  } else {
    location.hash = h;
  }
}

function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, qs = ''] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  closePops();
  closeSidebar();
  hideTip();
  if (parts[0] && parts[0] !== 'reports' && SECTIONS[parts[0]]) return showSoon(parts[0]);
  const tab = TABS.includes(parts[1]) ? parts[1] : 'summary';
  const p = readParams(new URLSearchParams(qs));
  const canonical = hashFor(tab, p);
  if (location.hash !== canonical) history.replaceState(null, '', canonical);
  showReports(tab, p);
}

function setActiveNav(routeId) {
  for (const a of $$('#nav a[data-route]')) {
    const on = a.dataset.route === routeId;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}
function setTitle(title, subHtml) {
  $('#pageTitle').textContent = title;
  $('#pageSub').innerHTML = subHtml;
  document.title = `${title} · Momentum Nova`;
}
function sourceChip() {
  if (state.params.source === 'sample') {
    return ' <span class="chip c-sample" title="صفقات توضيحية مولّدة لعرض التصميم — ليست صفقات حقيقية ولا محاكاة على أسعار السوق">عيّنة عرض · ليست صفقات حقيقية</span>';
  }
  if (state.params.source === 'backtest') {
    return ' <span class="chip c-backtest" title="محاكاة لقواعد الماسح على أسعار تاريخية حقيقية — ليست صفقات منفّذة، ولا يُرسل أي أمر">اختبار تاريخي · محاكاة على بيانات حقيقية</span>';
  }
  return ` <span class="chip c-account">صفقات حسابك · ${esc(brokerLabel())}</span>`;
}

function showSoon(id) {
  const s = SECTIONS[id];
  state.view = id;
  $('#view-reports').hidden = true;
  $('#view-soon').hidden = false;
  setActiveNav(id);
  setTitle(s.title, 'هذا القسم قيد البناء');
  $('#soonIcon').innerHTML = $(`#nav a[data-route="${id}"] svg`)?.outerHTML || '';
  $('#soonTitle').textContent = s.title;
  $('#soonText').textContent = s.text;
  $('#soonLinks').innerHTML = s.links
    .map(([href, label]) => {
      const tab = href.startsWith('#/reports/') ? href.slice(10) : null;
      const url = tab && state.params ? hashFor(tab, state.params) : href;
      return `<a class="ghost-btn" href="${esc(url)}">${esc(label)}</a>`;
    })
    .join('');
}

function showReports(tab, p) {
  state.view = 'reports';
  $('#view-reports').hidden = false;
  $('#view-soon').hidden = true;
  setActiveNav('reports');
  const sourceChanged = p.source !== state.params?.source;
  state.params = p;
  localStorage.setItem(LS.source, p.source);
  if (sourceChanged) {
    state.compare = null;
    state.compareKey = '';
  }
  setTitle('النتائج والتقارير', esc(SUBTITLE) + sourceChip());
  syncFilters(sourceChanged);
  setTab(tab);
  const key = query(p);
  if (key !== state.reportKey) {
    state.t.page = 1;
    loadReport();
  } else {
    renderTab();
  }
  if (tab === 'compare') loadCompare();
  if (tab === 'backtests') loadRuns();
}

function setTab(tab) {
  state.tab = tab;
  for (const b of $$('.tab')) {
    const on = b.dataset.tab === tab;
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  }
  for (const panel of $$('[data-panel]')) panel.hidden = panel.dataset.panel !== tab;
}

function syncFilters(refillStrategies) {
  const p = state.params;
  if (refillStrategies || !$('#fStrategy').options.length) fillSelect($('#fStrategy'), strategiesFor(p.source));
  $('#fPeriod').value = p.period;
  $('#fTf').value = p.tf;
  $('#fTf').disabled = p.source !== 'sample';
  $('#fTf').closest('.field').title =
    p.source === 'account' ? 'الإطار الزمني يخص استراتيجيات عيّنة العرض؛ صفقات الحساب تُقرأ كما نُفّذت' : p.source === 'backtest' ? 'الاختبار التاريخي يعمل على شموع الدقيقة الواحدة' : '';
  $('#fStrategy').value = p.strategy;
  fillSymbols();
}
function fillSymbols() {
  const sel = $('#fSymbol');
  const cur = state.params.symbol;
  const syms = state.report?.symbols || [];
  const list = cur !== 'ALL' && !syms.includes(cur) ? [cur, ...syms] : syms;
  sel.innerHTML = '<option value="ALL">الكل</option>' + list.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
  sel.value = cur;
}

// ------------------------------------------------------------------ data loading
async function loadReport() {
  const seq = ++state.seq;
  const key = query(state.params);
  state.reportKey = key;
  setLoading(true);
  try {
    const r = await api(`/api/reports?${key}`);
    if (seq !== state.seq) return;
    state.report = r;
    state.animate = true;
    fillSymbols();
    reportNotice();
    renderTab();
    renderNotifs();
  } catch (e) {
    if (seq !== state.seq) return;
    state.report = null;
    state.reportKey = '';
    notice(esc(e.message));
    clearSummary();
  } finally {
    if (seq === state.seq) setLoading(false);
  }
}

function setLoading(on) {
  $('#view-reports').classList.toggle('busy', on && !!state.report);
  $('[data-panel="summary"]').classList.toggle('loading', on && !state.report);
}

function reportNotice() {
  const r = state.report;
  const p = state.params;
  if (p.source === 'backtest') return notice(backtestNotice(r), 'info');
  if (p.source === 'account') {
    const b = brokerLabel();
    if (!r.summary.trades) {
      return notice(esc(`لا توجد صفقات مغلقة (شراء ثم بيع) في حساب ${b} خلال «${PERIOD_LABEL[p.period]}»${p.symbol !== 'ALL' ? ` للرمز ${p.symbol}` : ''}. ستظهر التقارير هنا بعد أول صفقة مكتملة.`), 'info');
    }
    const basis =
      r.capitalBasis === 'equity'
        ? ' رأس المال الابتدائي = رصيد الحساب الآن ناقص أرباح الفترة.'
        : r.capitalBasis === 'default'
          ? ' تعذّرت قراءة رصيد الحساب، فاستُخدم رأس مال افتراضي.'
          : '';
    return notice(esc(`التقارير من صفقاتك المنفّذة فعلًا في حساب ${b} — قراءة فقط، هذه الصفحة لا ترسل أي أوامر.${basis}`), 'info');
  }
  if (!r.summary.trades) return notice(esc(`لا توجد صفقات${p.symbol !== 'ALL' ? ` للرمز ${p.symbol}` : ''} في هذه الفترة.`), 'info');
  notice('');
}

// Every backtest result says it is a simulation and shows its assumptions, data quality and the costs it charged.
const FEED_AR = { ok: 'موحّدة من كل البورصات الأمريكية (SIP)', partial: 'جزئية: بورصة IEX وحدها — النتائج تقريبية' };
function backtestNotice(r) {
  const bt = r.backtest;
  if (!bt?.id) return esc('لا يوجد اختبار تاريخي محفوظ بعد. اضغط «تشغيل اختبار جديد» واختر «اختبار تاريخي» لمحاكاة قواعد الماسح على أسعار تاريخية حقيقية.');
  const q = bt.quality || {};
  const ct = bt.costTotals || {};
  const list = bt.assumptions || [];
  const blocked = bt.diag?.shariaBlocked || [];
  const sym = state.params.symbol;
  let html = `<b>محاكاة على بيانات تاريخية حقيقية — ليست صفقات منفّذة.</b> «<bdi>${esc(bt.name)}</bdi>» من ${dateAr(bt.range.from)} إلى ${dateAr(bt.range.to)} · شموع الدقيقة · البيانات: ${esc(FEED_AR[q.status] || QUALITY_AR[q.status] || '—')}.`;
  html += ` التكاليف في هذا العرض: عمولة <span class="num">${money(ct.commission || 0, 2)}</span> · سبريد <span class="num">${money(ct.spread || 0, 2)}</span> · انزلاق <span class="num">${money(ct.slippage || 0, 2)}</span>.`;
  if (!r.summary.trades) html += ` لا توجد صفقات${sym !== 'ALL' ? ` للرمز ${esc(sym)}` : ''} في هذا العرض.`;
  html += `<details><summary>الافتراضات (${num(list.length)})</summary><ul class="bt-list">${list.map((a) => `<li><b>${esc(a.k)}:</b> ${esc(a.v)}</li>`).join('')}</ul></details>`;
  if (blocked.length) {
    const rows = blocked
      .map((b) => `<li><span class="num">${esc(b.symbol)}</span> · ${num(b.days.length)} يوم، أولها ${dateAr(b.days[0])}<span>${['halal', 'not'].map((s) => `<button type="button" data-halal="${s}" data-sym="${esc(b.symbol)}">${s === 'halal' ? 'متوافق' : 'غير متوافق'}</button>`).join('')}</span></li>`)
      .join('');
    html += `<details${r.summary.trades ? '' : ' open'}><summary>${num(blocked.length)} رمز اجتاز بقية الشروط ولم يُتداول لأنه غير مراجَع شرعيًا</summary>القاعدة المعتمدة: يُتداول فقط ما في قائمتك «متوافق». راجع كل رمز بنفسك؛ يُحفظ اختيارك في قائمتك الشرعية (نفس قائمة الماسح)، ثم أعد تشغيل الاختبار.<ul class="bt-list">${rows}</ul></details>`;
  }
  return html;
}

async function loadRuns() {
  try {
    state.runs = await api('/api/backtests');
  } catch (e) {
    state.runs ||= [];
    if (state.tab === 'backtests') notice(esc(e.message));
  }
  if (state.view === 'reports' && state.tab === 'backtests') renderRuns();
  renderNotifs();
}

async function loadCompare() {
  const key = query(state.params, ['source', 'period', 'tf', 'symbol', 'capital', 'run']);
  if (state.compare && state.compareKey === key) return renderCompare();
  const seq = ++state.cseq;
  state.compareKey = key;
  $('#cmpChart').innerHTML = emptyHtml('جارٍ حساب المقارنة…');
  try {
    const c = await api(`/api/reports/compare?${key}`);
    if (seq !== state.cseq) return;
    state.compare = c;
    if (state.view === 'reports' && state.tab === 'compare') renderCompare();
  } catch (e) {
    if (seq !== state.cseq) return;
    state.compareKey = '';
    $('#cmpChart').innerHTML = emptyHtml(e.message);
  }
}

async function loadStatus() {
  try {
    state.status = await api('/api/status');
    state.statusOk = true;
  } catch {
    state.statusOk = false;
  }
  renderConn();
  renderAccountPill();
  renderNotifs();
}

// ------------------------------------------------------------------ rendering: tabs
function renderTab() {
  if (state.view !== 'reports') return;
  if (state.tab === 'backtests') return renderRuns();
  if (state.tab === 'compare') return renderCompare();
  if (!state.report) return;
  if (state.tab === 'summary') renderSummary();
  else if (state.tab === 'trades') renderTrades();
  else if (state.tab === 'analysis') renderAnalysis();
}

function setVal(sel, text, neg = false) {
  const el = $(sel);
  el.textContent = text;
  el.classList.toggle('neg', neg);
}

function clearSummary() {
  for (const id of ['#kNet', '#kRet', '#kWin', '#kDd', '#kTrades', '#mAvgWin', '#mAvgLoss', '#mRr', '#mSharpe', '#mVol']) $(id).textContent = '—';
  for (const id of ['#kNetSub', '#kTradesSub']) $(id).innerHTML = '&nbsp;';
  $('#distLegend').innerHTML = '';
  $('#donut').innerHTML = '';
  for (const id of ['#equityChart', '#monthlyChart']) $(id).innerHTML = emptyHtml('تعذّر تحميل التقرير');
  $('#recentTable tbody').innerHTML = '';
}

function renderSummary() {
  const r = state.report;
  const s = r.summary;
  setVal('#kNet', money(s.netProfit, Math.abs(s.netProfit) >= 1000 ? 0 : 2, true), s.netProfit < 0);
  $('#kNetSub').innerHTML = `من رأس مال <span class="num">${money(s.capital, 0)}</span>`;
  setVal('#kRet', pct(s.totalReturn), s.totalReturn < 0);
  setVal('#kWin', s.trades ? pct(s.winRate, 1, false) : '—');
  setVal('#kDd', s.trades ? pct(s.maxDrawdown) : '—');
  setVal('#kTrades', num(s.trades));
  $('#kTradesSub').textContent = `${num(s.wins)} رابحة | ${num(s.losses)} خاسرة${s.breakeven ? ` | ${num(s.breakeven)} متعادلة` : ''}`;

  const avgWin = $('#mAvgWin');
  avgWin.textContent = money(s.avgWin, 2, true);
  avgWin.className = ok(s.avgWin) ? 'up' : '';
  const avgLoss = $('#mAvgLoss');
  avgLoss.textContent = ok(s.avgLoss) ? money(-s.avgLoss, 2) : '—';
  avgLoss.className = ok(s.avgLoss) ? 'down' : '';
  $('#mRr').textContent = ok(s.rr) ? `1 : ${s.rr.toFixed(2)}` : '—';
  $('#mSharpe').textContent = ok(s.sharpe) ? s.sharpe.toFixed(2) : '—';
  $('#mVol').textContent = pct(s.volatility, 1, false);

  drawDonut();
  const animate = state.animate;
  state.animate = false;
  lineChart($('#equityChart'), $('#chartMode').value, animate);
  drawMonthly();
  renderRecent();
}

function drawDonut() {
  const s = state.report.summary;
  const total = s.trades;
  const segs = [
    { v: s.wins, c: GREEN, label: 'رابحة' },
    { v: s.losses, c: RED, label: 'خاسرة' },
    { v: s.breakeven, c: '#8d9bc0', label: 'متعادلة' },
  ].filter((g) => g.v > 0);
  const R = 37;
  const C = 2 * Math.PI * R;
  const gap = segs.length > 1 ? 1.4 : 0;
  let off = 0;
  let arcs = '';
  for (const g of segs) {
    const len = (g.v / total) * C;
    arcs += `<circle cx="50" cy="50" r="${R}" fill="none" stroke="${g.c}" stroke-width="16" stroke-dasharray="${Math.max(0.1, len - gap).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 50 50)"/>`;
    off += len;
  }
  const label = segs.map((g) => `${g.label} ${pct((g.v / total) * 100, 1, false)}`).join('، ');
  $('#donut').innerHTML = `<svg viewBox="0 0 100 100" role="img" aria-label="${esc(`${tradesN(total)}: ${label}`)}">
    <defs><filter id="donutGl" filterUnits="userSpaceOnUse" x="-10" y="-10" width="120" height="120"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
    <circle cx="50" cy="50" r="${R}" fill="none" stroke="rgba(120,140,200,.14)" stroke-width="16"/>
    <g filter="url(#donutGl)">${arcs}</g>
    <text x="50" y="52" text-anchor="middle" font-size="19" font-weight="800" fill="#fff">${num(total)}</text>
    <text x="50" y="66" text-anchor="middle" font-size="10" fill="#c9d3ee" direction="rtl">${few(total) ? 'صفقات' : 'صفقة'}</text>
  </svg>`;
  $('#distLegend').innerHTML = total
    ? segs
        .map(
          (g) =>
            `<li><i class="sw" style="background:${g.c}"></i><b class="v num">${pct((g.v / total) * 100, 1, false)}</b><span>${g.label} <small class="num">(${num(g.v)})</small></span></li>`,
        )
        .join('')
    : '<li class="muted">لا توجد صفقات</li>';
}

function renderRecent() {
  const rows = state.report.recent;
  $('#recentTable tbody').innerHTML = rows.length
    ? rows
        .map(
          (t, i) => `<tr>
        <td class="num">${i + 1}</td>
        <td class="sym"><span class="symcell">${logo(t.symbol)}<span class="s">${esc(t.symbol)}</span></span></td>
        <td>${dirCell(t.side)}</td>
        <td class="num">${price(t.entry)}</td>
        <td class="num">${price(t.exit)}</td>
        <td class="num">${qtyFmt(t.qty)}</td>
        <td class="num ${cls(t.pnl)}">${money(t.pnl, 2, true)}</td>
        <td class="num ${cls(t.pnl)}">${pct(t.pct, 2)}</td>
        <td>${dur((t.closedAt - t.openedAt) / 60_000)}</td>
      </tr>`,
        )
        .join('')
    : `<tr><td colspan="9" class="empty-row">${esc(emptyText())}</td></tr>`;
}

function drawMonthly() {
  const m = state.report.monthly;
  if (!state.report.summary.trades) {
    $('#monthlyChart').innerHTML = emptyHtml(emptyText());
    return;
  }
  vbars(
    $('#monthlyChart'),
    m.map((x) => ({
      label: MONTHS[Number(x.month.slice(5)) - 1],
      value: x.pct ?? 0,
      tip: `<b>${monthAr(x.month)}</b><br><span class="num ${cls(x.pnl)}">${money(x.pnl, 2, true)}</span> · <span class="num">${pct(x.pct, 2)}</span><br>${tradesN(x.trades)}${x.trades ? ` · نجاح <span class="num">${pct(x.winRate, 1, false)}</span>` : ''}`,
    })),
    { domain: [-5, 15], step: 5, yFmt: (v) => `${v < 0 ? MINUS : ''}${Math.abs(v)}%`, values: (v) => pct(v), glow: true, padL: 42, empty: emptyText() },
  );
}

// ---------- backtests
function renderRuns() {
  const tb = $('#runsTable tbody');
  const runs = state.runs;
  if (!runs) {
    tb.innerHTML = `<tr><td colspan="13" class="empty-row">جارٍ التحميل…</td></tr>`;
    return;
  }
  $('#runsCount').textContent = `(${runs.length})`;
  if (!runs.length) {
    tb.innerHTML = `<tr><td colspan="13" class="empty-row">لا توجد اختبارات محفوظة بعد</td></tr>`;
    return;
  }
  tb.innerHTML = runs
    .map((run) => {
      const s = run.summary;
      const p = run.params;
      const tag = run.sample
        ? '<span class="tag t-sample">عيّنة</span>'
        : p.source === 'account'
          ? '<span class="tag t-account">حساب</span>'
          : p.source === 'backtest'
            ? '<span class="tag t-backtest">محاكاة</span>'
            : '';
      return `<tr data-id="${esc(run.id)}">
        <td class="name"><b><bdi>${esc(run.name)}</bdi></b> ${tag}</td>
        <td>${SOURCE_LABEL[p.source] || esc(p.source)}</td>
        <td>${run.backtest ? `${dateAr(run.backtest.from)} – ${dateAr(run.backtest.to)}` : PERIOD_LABEL[p.period] || esc(p.period)}</td>
        <td>${p.source === 'account' ? '—' : esc(tfLabel(p.tf))}</td>
        <td>${p.symbol === 'ALL' ? 'الكل' : `<span class="num">${esc(p.symbol)}</span>`}</td>
        <td class="num">${num(s.trades)}</td>
        <td class="num">${pct(s.winRate, 1, false)}</td>
        <td class="num ${cls(s.netProfit)}">${money(s.netProfit, 0, true)}</td>
        <td class="num ${cls(s.totalReturn)}">${pct(s.totalReturn)}</td>
        <td class="num down">${pct(s.maxDrawdown)}</td>
        <td class="num">${ok(s.sharpe) ? s.sharpe.toFixed(2) : '—'}</td>
        <td>${dateAr(et(run.createdAt).ymd)}</td>
        <td><span class="row-actions"><button type="button" class="ghost-btn" data-act="open">عرض</button>${run.sample ? '' : '<button type="button" class="ghost-btn danger" data-act="del">حذف</button>'}</span></td>
      </tr>`;
    })
    .join('');
}

function paramsFromRun(run) {
  const p = run.params;
  const capital = p.capital == null || (p.source === 'sample' && p.capital === state.meta.sample.capital) ? '' : String(p.capital);
  if (p.source === 'backtest') return { source: p.source, period: p.period, tf: '1m', strategy: p.strategy, symbol: p.symbol, capital: '', run: run.id };
  return { source: p.source, period: p.period, tf: p.tf, strategy: p.strategy, symbol: p.symbol, capital };
}

// ---------- trade reports
function filteredTrades() {
  const f = state.t;
  const q = f.q.trim().toUpperCase();
  let list = state.report.trades.map((t, i) => ({ ...t, n: i + 1, dur: (t.closedAt - t.openedAt) / 60_000 }));
  if (q) list = list.filter((t) => t.symbol.includes(q));
  if (f.outcome === 'win') list = list.filter((t) => t.pnl > 0);
  else if (f.outcome === 'loss') list = list.filter((t) => t.pnl < 0);
  const k = f.sort;
  list.sort((a, b) => (typeof a[k] === 'string' ? a[k].localeCompare(b[k]) : a[k] - b[k]) * f.dir || (a.n - b.n) * f.dir);
  return list;
}

function pageList(cur, n) {
  const arr = [...new Set([1, n, cur - 1, cur, cur + 1].filter((p) => p >= 1 && p <= n))].sort((a, b) => a - b);
  const out = [];
  arr.forEach((p, i) => {
    if (i && p - arr[i - 1] > 1) out.push('…');
    out.push(p);
  });
  return out;
}

function renderTrades() {
  const f = state.t;
  const list = filteredTrades();
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  f.page = Math.min(Math.max(1, f.page), pages);
  const rows = list.slice((f.page - 1) * PAGE, f.page * PAGE);

  const net = list.reduce((a, t) => a + t.pnl, 0);
  const wins = list.filter((t) => t.pnl > 0).length;
  const avg = list.length ? list.reduce((a, t) => a + t.dur, 0) / list.length : null;
  $('#tChips').innerHTML = `<span>الصفقات<b class="num">${num(list.length)}</b></span>
    <span>صافي الربح<b class="num ${cls(net)}">${money(net, 2, true)}</b></span>
    <span>نسبة النجاح<b class="num">${list.length ? pct((wins / list.length) * 100, 1, false) : '—'}</b></span>
    <span>متوسط المدة<b>${dur(avg)}</b></span>`;

  for (const th of $$('#tradesTable th[data-sort]')) {
    th.querySelector('.arrow')?.remove();
    const on = th.dataset.sort === f.sort;
    if (on) th.insertAdjacentHTML('beforeend', `<span class="arrow">${f.dir > 0 ? '▲' : '▼'}</span>`);
    th.setAttribute('aria-sort', on ? (f.dir > 0 ? 'ascending' : 'descending') : 'none');
  }

  $('#tradesTable tbody').innerHTML = rows.length
    ? rows
        .map((t) => {
          const e = et(t.closedAt);
          return `<tr>
          <td class="num">${t.n}</td>
          <td class="num">${e.ymd} ${e.hm}</td>
          <td class="sym"><span class="symcell">${logo(t.symbol)}<span class="s">${esc(t.symbol)}</span></span></td>
          <td>${dirCell(t.side)}</td>
          <td class="num">${price(t.entry)}</td>
          <td class="num">${price(t.exit)}</td>
          <td class="num">${qtyFmt(t.qty)}</td>
          <td class="num ${cls(t.pnl)}">${money(t.pnl, 2, true)}</td>
          <td class="num ${cls(t.pnl)}">${pct(t.pct, 2)}</td>
          <td>${dur(t.dur)}</td>
        </tr>`;
        })
        .join('')
    : `<tr><td colspan="10" class="empty-row">${state.report.trades.length ? 'لا توجد صفقات تطابق البحث' : esc(emptyText())}</td></tr>`;

  const from = list.length ? (f.page - 1) * PAGE + 1 : 0;
  const to = Math.min(f.page * PAGE, list.length);
  const btns = pageList(f.page, pages)
    .map((p) => (p === '…' ? '<span>…</span>' : `<button type="button" data-page="${p}" class="${p === f.page ? 'on' : ''}">${p}</button>`))
    .join('');
  $('#tPager').innerHTML = `<span>عرض <span class="num">${from}–${to}</span> من <span class="num">${num(list.length)}</span> · التوقيت بتوقيت نيويورك</span>
    <div class="pages"><button type="button" data-page="${f.page - 1}" ${f.page <= 1 ? 'disabled' : ''}>السابق</button>${btns}<button type="button" data-page="${f.page + 1}" ${f.page >= pages ? 'disabled' : ''}>التالي</button></div>`;
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function exportCsv() {
  if (!state.report) return;
  const list = filteredTrades();
  const head = ['#', 'التاريخ (نيويورك)', 'الرمز', 'الاتجاه', 'الدخول', 'الخروج', 'الكمية', 'الربح/الخسارة ($)', 'العائد %', 'المدة (دقيقة)', 'الاستراتيجية'];
  const rows = list.map((t) => {
    const e = et(t.closedAt);
    return [t.n, `${e.ymd} ${e.hm}`, t.symbol, sideAr(t.side), t.entry, t.exit, t.qty, t.pnl.toFixed(2), t.pct.toFixed(2), Math.round(t.dur), t.strategy];
  });
  const csv = `﻿${[head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const p = state.params;
  a.download = `trades-${p.source}-${p.strategy}-${p.period}${p.symbol === 'ALL' ? '' : `-${p.symbol}`}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- performance analysis
function renderAnalysis() {
  const r = state.report;
  const s = r.summary;
  const best = r.bestDays[0];
  const worst = r.worstDays[0];
  const tiles = [
    ['معامل الربح', ok(s.profitFactor) ? s.profitFactor.toFixed(2) : '—', 'إجمالي الأرباح ÷ إجمالي الخسائر', ''],
    ['متوسط نتيجة الصفقة', money(s.expectancy, 2, true), 'صافي الربح ÷ عدد الصفقات', cls(s.expectancy)],
    ['متوسط مدة الصفقة', dur(s.avgHoldMin), s.trades ? `على ${tradesN(s.trades)}` : '', ''],
    ['أطول سلسلة رابحة', tradesN(s.maxWinStreak), 'صفقات رابحة متتالية', 'up'],
    ['أطول سلسلة خاسرة', tradesN(s.maxLossStreak), 'صفقات خاسرة متتالية', 'down'],
    ['أفضل يوم', best ? money(best.pnl, 2, true) : '—', best ? `${dateAr(best.day)}${worst && worst.pnl < 0 ? ` · أسوأ يوم ${money(worst.pnl, 0, true)}` : ''}` : '', best ? cls(best.pnl) : ''],
  ];
  $('#aKpis').innerHTML = tiles.map(([t, v, sub, c]) => `<div class="mk"><span>${t}</span><b class="${c}">${v}</b><small>${esc(sub)}</small></div>`).join('');

  lineChart($('#ddChart'), 'dd');
  drawHist();
  drawHour();
  drawWeekday();
  renderBySymbol();
  $('#bestTrades').innerHTML = rankHtml(r.bestTrades.filter((t) => t.pnl > 0)) || '<li class="muted">لا توجد صفقات رابحة</li>';
  $('#worstTrades').innerHTML = rankHtml(r.worstTrades.filter((t) => t.pnl < 0)) || '<li class="muted">لا توجد صفقات خاسرة</li>';
}

function rankHtml(list) {
  return list
    .map((t, i) => {
      const e = et(t.closedAt);
      return `<li><span class="r-n">${i + 1}</span>${logo(t.symbol)}<span class="r-sym">${esc(t.symbol)}<small>${dateAr(e.ymd, false)} · ${sideAr(t.side)} · <span class="num">${pct(t.pct, 2)}</span></small></span><span class="r-v ${cls(t.pnl)}">${money(t.pnl, 2, true)}</span></li>`;
    })
    .join('');
}

function drawHist() {
  const bins = state.report.histogram;
  const lab = (b, i) => {
    if (i === 0) return `<${MINUS}${Math.abs(b.to)}`;
    if (i === bins.length - 1) return `≥+${b.from}`;
    return `${b.from > 0 ? '+' : b.from < 0 ? MINUS : ''}${Math.abs(b.from)}`;
  };
  const range = (b, i) => {
    if (i === 0) return `أقل من ${MINUS}${Math.abs(b.to)}%`;
    if (i === bins.length - 1) return `+${b.from}% فأكثر`;
    return `من ${pct(b.from, 0)} إلى ${pct(b.to, 0)}`;
  };
  vbars(
    $('#histChart'),
    bins.map((b, i) => ({
      label: lab(b, i),
      value: b.wins + b.losses,
      parts: [
        { value: b.losses, fill: 'ls' },
        { value: b.wins, fill: 'up' },
      ],
      tip: `<b>${range(b, i)}</b><br>${tradesN(b.wins + b.losses)}${b.wins ? ` · <span class="up">${num(b.wins)} رابحة</span>` : ''}${b.losses ? ` · <span class="down">${num(b.losses)} خاسرة</span>` : ''}`,
    })),
    { yFmt: (v) => num(v), padL: 36, fill: 0.7, empty: emptyText() },
  );
}

const groupTip = (title, g) =>
  `<b>${title}</b><br>${tradesN(g.trades)} · نجاح <span class="num">${pct(g.winRate, 1, false)}</span><br><span class="num ${cls(g.pnl)}">${money(g.pnl, 2, true)}</span>`;

function drawHour() {
  vbars(
    $('#byHour'),
    state.report.byHour.map((h) => ({ label: String(h.hour), value: h.pnl, tip: groupTip(`الساعة ${h.hour}:00–${h.hour}:59 (نيويورك)`, h) })),
    { yFmt: moneyK, padL: 50, fill: 0.62, empty: emptyText() },
  );
}
function drawWeekday() {
  vbars(
    $('#byWeekday'),
    state.report.byWeekday.map((w) => ({ label: WEEKDAYS[w.weekday], value: w.pnl, tip: groupTip(WEEKDAYS[w.weekday], w) })),
    { yFmt: moneyK, padL: 50, maxBar: 38, empty: emptyText() },
  );
}

function renderBySymbol() {
  const all = state.report.bySymbol;
  if (!all.length) {
    $('#bySymbol').innerHTML = emptyHtml(emptyText());
    return;
  }
  const rows = all.length > 12 ? [...all.slice(0, 7), null, ...all.slice(-5)] : all;
  const max = Math.max(...all.map((x) => Math.abs(x.pnl)), 1);
  $('#bySymbol').innerHTML = rows
    .map((x) =>
      x
        ? `<div class="bl-row" title="${esc(`${tradesN(x.trades)} · نجاح ${pct(x.winRate, 0, false)}`)}"><span class="bl-sym">${logo(x.symbol)}${esc(x.symbol)}</span><div class="bl-track"><div class="bl-bar ${x.pnl >= 0 ? 'up' : 'down'}" style="width:${((Math.abs(x.pnl) / max) * 100).toFixed(1)}%"></div></div><span class="bl-v ${cls(x.pnl)}">${money(x.pnl, 0, true)}</span></div>`
        : '<div class="bl-gap" aria-hidden="true">⋯</div>',
    )
    .join('');
}

// ---------- strategy comparison
function compareRows() {
  return (state.compare?.rows || []).map((row, i) => ({ ...row, color: CMP_COLORS[i % CMP_COLORS.length] }));
}

function renderCompare() {
  const c = state.compare;
  if (!c) return;
  const rows = compareRows();
  $('#cmpLegend').innerHTML = rows
    .map((row) => `<li data-id="${esc(row.id)}" class="${state.hidden.has(row.id) ? 'off' : ''}" role="button" tabindex="0" title="إظهار/إخفاء"><i class="sw" style="background:${row.color}"></i>${esc(row.name)}</li>`)
    .join('');
  drawCompare();
  const cap = rows[0]?.summary.capital;
  const p = c.params;
  $('#cmpNote').innerHTML = `نفس الإعدادات لكل صف: ${PERIOD_LABEL[p.period]}${p.source === 'sample' ? ` · ${esc(tfLabel(p.tf))}` : ''} · ${p.symbol === 'ALL' ? 'كل الرموز' : `<span class="num">${esc(p.symbol)}</span>`} · رأس مال <span class="num">${money(cap, 0)}</span>`;

  const live = rows.filter((row) => row.summary.trades > 0);
  const best = {};
  for (const k of ['winRate', 'netProfit', 'totalReturn', 'maxDrawdown', 'sharpe', 'rr', 'profitFactor']) {
    const v = live.map((row) => row.summary[k]).filter(ok);
    best[k] = v.length > 1 ? Math.max(...v) : null;
  }
  const td = (row, k, text, extra = '') => `<td class="num ${extra}${best[k] != null && row.summary[k] === best[k] ? ' best' : ''}">${text}</td>`;
  $('#cmpTable tbody').innerHTML = rows
    .map((row) => {
      const s = row.summary;
      return `<tr class="${row.id === state.params.strategy ? 'sel' : ''}">
        <td class="name"><i class="sw" style="background:${row.color}"></i>${esc(row.name)}</td>
        <td class="num">${num(s.trades)}</td>
        ${td(row, 'winRate', s.trades ? pct(s.winRate, 1, false) : '—')}
        ${td(row, 'netProfit', money(s.netProfit, 0, true), cls(s.netProfit))}
        ${td(row, 'totalReturn', pct(s.totalReturn), cls(s.totalReturn))}
        ${td(row, 'maxDrawdown', s.trades ? pct(s.maxDrawdown) : '—', 'down')}
        ${td(row, 'sharpe', ok(s.sharpe) ? s.sharpe.toFixed(2) : '—')}
        ${td(row, 'rr', ok(s.rr) ? `1 : ${s.rr.toFixed(2)}` : '—')}
        ${td(row, 'profitFactor', ok(s.profitFactor) ? s.profitFactor.toFixed(2) : '—')}
        <td><button type="button" class="ghost-btn" data-strategy="${esc(row.id)}">عرض الملخص</button></td>
      </tr>`;
    })
    .join('');
}

// ------------------------------------------------------------------ charts
const textW = (s, size) => String(s).length * size * 0.56;
function niceStep(x) {
  if (!(x > 0)) return 1;
  const m = 10 ** Math.floor(Math.log10(x));
  const f = x / m;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * m;
}
const isMultiple = (v, step) => Math.abs(v / step - Math.round(v / step)) < 1e-6;
const glowFilter = (id, W, H, sd = 2.6) =>
  `<filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><feGaussianBlur stdDeviation="${sd}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
const vGrad = (id, top, bottom, o1 = 1, o2 = 1) =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}" stop-opacity="${o1}"/><stop offset="1" stop-color="${bottom}" stop-opacity="${o2}"/></linearGradient>`;

/** y axis for the line charts: return (%), equity ($) or drawdown (%). */
function yScale(mode, min, max, cap = 0) {
  let lo;
  let hi;
  let step;
  if (mode === 'return') {
    const top = Math.max(max, 0);
    const bot = Math.min(min, 0);
    step = niceStep((top - bot) / 3 || 1);
    const half = step / 2;
    lo = bot < 0 ? Math.floor(bot / half + 1e-9) * half : 0;
    hi = Math.max(step, Math.ceil(top / step - 1e-9) * step);
  } else if (mode === 'equity') {
    step = niceStep((max - min) / 3 || Math.max(1, cap * 0.01));
    lo = Math.floor(min / step + 1e-9) * step;
    hi = Math.ceil(max / step - 1e-9) * step;
    if (hi <= lo) hi = lo + step;
  } else {
    step = niceStep(-min / 3 || 1);
    lo = Math.min(-step, Math.floor(min / step + 1e-9) * step);
    hi = 0;
  }
  const ticks = [];
  if (!isMultiple(lo, step)) ticks.push(lo);
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-6; v += step) ticks.push(round(v, 6));
  return { lo, hi, ticks };
}
function tickFmt(mode, v) {
  if (mode === 'equity') return moneyK(v);
  const s = `${round(Math.abs(v), 2)}%`;
  if (v < 0) return MINUS + s;
  return v > 0 && mode === 'return' ? `+${s}` : s;
}

/** Month ticks between two times: the 1st and 15th for short windows, fewer for long ones. */
function monthTicks(t0, t1) {
  const a = et(t0);
  const b = et(t1);
  const span = (b.y - a.y) * 12 + (b.mo - a.mo);
  const every = span <= 4 ? 0 : span <= 8 ? 1 : span <= 16 ? 2 : 3;
  const out = [];
  for (let i = 0; i <= span; i++) {
    if (every > 1 && i % every) continue;
    const mi = a.mo - 1 + i;
    const y = a.y + Math.floor(mi / 12);
    const mo = (mi % 12) + 1;
    const name = MONTHS[mo - 1];
    out.push({ ms: Date.UTC(y, mo - 1, 1, 5), d: 1, label: every ? (mo === 1 ? `${name} ${y}` : name) : null, name });
    if (!every) out.push({ ms: Date.UTC(y, mo - 1, 15, 5), d: 15, label: `15 ${name}`, name });
  }
  const kept = out.filter((c) => c.ms >= t0 - 12 * 3_600_000 && c.ms <= t1);
  kept.forEach((c, i) => {
    if (c.label == null) c.label = i === 0 ? c.name : `1 ${c.name}`;
  });
  return kept;
}
function spaced(ticks, minGap, xmax) {
  const out = [];
  let last = -Infinity;
  for (const t of ticks) {
    if (t.x - last >= minGap && t.x <= xmax) {
      out.push(t);
      last = t.x;
    }
  }
  return out;
}
const xLabel = (x, y, label) =>
  `<text class="xl" x="${x.toFixed(1)}" y="${y}" text-anchor="middle"${ARABIC_RE.test(label) ? ' direction="rtl"' : ''}>${esc(label)}</text>`;

/** Index-based line chart of the report's closed-trade series (summary curve and the drawdown chart). */
function lineChart(el, mode, animate = false) {
  const r = state.report;
  const W = el.clientWidth;
  const H = el.clientHeight;
  if (!r || W < 60 || H < 60) return;
  const s = r.series;
  const cap = r.summary.capital;
  if (!s.t.length) {
    el.innerHTML = emptyHtml(emptyText());
    return;
  }
  const val = (k) => (mode === 'equity' ? cap + s.cum[k] : mode === 'dd' ? s.dd[k] : (s.cum[k] / cap) * 100);
  const ys = [mode === 'equity' ? cap : 0];
  for (let k = 0; k < s.t.length; k++) ys.push(val(k));
  const n = ys.length;
  let min = Infinity;
  let max = -Infinity;
  for (const v of ys) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const sc = yScale(mode, min, max, cap);
  const pad = { l: mode === 'equity' ? 58 : 50, r: mode === 'dd' ? 14 : 72, t: 12, b: 28 };
  const pw = W - pad.l - pad.r;
  const ph = H - pad.t - pad.b;
  const X = (k) => pad.l + (n > 1 ? (k / (n - 1)) * pw : pw);
  const Y = (v) => pad.t + ((sc.hi - v) / (sc.hi - sc.lo)) * ph;
  const color = mode !== 'dd' && ys[n - 1] >= ys[0] ? GREEN : RED;
  const id = el.id;

  let line = '';
  for (let k = 0; k < n; k++) line += `${k ? 'L' : 'M'}${X(k).toFixed(1)},${Y(ys[k]).toFixed(1)}`;
  const baseY = (mode === 'dd' ? Y(0) : Y(sc.lo)).toFixed(1);
  const area = `${line}L${X(n - 1).toFixed(1)},${baseY}L${X(0).toFixed(1)},${baseY}Z`;

  let grid = '';
  for (const t of sc.ticks) {
    const y = Y(t).toFixed(1);
    grid += `<line class="${t === 0 ? 'g0' : 'g'}" x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}"/><text class="yl" x="${pad.l - 9}" y="${y}" dy="4" text-anchor="end">${tickFmt(mode, t)}</text>`;
  }
  const t0 = ok(r.range?.from) ? Math.min(r.range.from, s.t[0]) : s.t[0];
  const xt = [];
  for (const c of monthTicks(t0, s.t[s.t.length - 1])) {
    let k = 0;
    if (c.ms > s.t[0]) {
      const j = s.t.findIndex((t) => t >= c.ms);
      if (j < 0) continue;
      k = j + 1;
    }
    xt.push({ x: X(k), label: c.label });
  }
  const xl = spaced(xt, 62, W - 20)
    .map((t) => xLabel(t.x, H - 7, t.label))
    .join('');

  let extra = '';
  const lx = X(n - 1);
  const ly = Y(ys[n - 1]);
  if (mode !== 'dd') {
    const txt = mode === 'equity' ? money(ys[n - 1], 0) : pct(ys[n - 1]);
    const bw = Math.max(54, textW(txt, 12.5) + 14);
    const bx = Math.min(W - bw - 2, lx + 12);
    extra += `<circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="8" fill="${color}" opacity=".22"/><circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="4" fill="${color}" stroke="#eafff2" stroke-width="1.4"/>`;
    extra += `<g transform="translate(${bx.toFixed(1)},${ly.toFixed(1)})"><rect y="-12" width="${bw.toFixed(1)}" height="24" rx="7" fill="${color}"/><text class="badge-t" x="${(bw / 2).toFixed(1)}" y="4.5" text-anchor="middle">${txt}</text></g>`;
  } else {
    let km = 0;
    for (let k = 1; k < n; k++) if (ys[k] < ys[km]) km = k;
    if (ys[km] < 0) {
      const x = X(km);
      const y = Y(ys[km]);
      const right = x < W - 140;
      // RTL text: anchor "end" is its left edge, "start" its right edge.
      extra += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="${RED}" stroke="#ffe3e7" stroke-width="1.4"/><text class="vl" x="${(right ? x + 9 : x - 9).toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${right ? 'end' : 'start'}" direction="rtl" unicode-bidi="embed" fill="#ff8a98">أقصى تراجع <tspan direction="ltr" unicode-bidi="embed">${pct(ys[km])}</tspan></text>`;
    }
  }

  const label = mode === 'equity' ? 'رصيد الحساب' : mode === 'dd' ? 'التراجع من القمة' : 'العائد التراكمي';
  el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">
    <defs>${mode === 'dd' ? vGrad(`${id}-ga`, color, color, 0.04, 0.34) : vGrad(`${id}-ga`, color, color, 0.34, 0)}${glowFilter(`${id}-gl`, W, H)}</defs>
    ${grid}${xl}
    <path d="${area}" fill="url(#${id}-ga)"${animate ? ' class="fade-in"' : ''}/>
    <path class="ln" d="${line}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" filter="url(#${id}-gl)"/>
    ${extra}
    <line class="guide" x1="0" x2="0" y1="${pad.t}" y2="${pad.t + ph}" opacity="0"/><circle class="hdot" cx="0" cy="0" r="4.5" fill="${color}" stroke="#fff" stroke-width="1.5" opacity="0"/>
  </svg>`;
  const svg = el.firstElementChild;
  if (animate) {
    const path = svg.querySelector('.ln');
    path.style.setProperty('--len', String(Math.ceil(path.getTotalLength())));
    path.classList.add('draw-line');
  }
  const guide = svg.querySelector('.guide');
  const dot = svg.querySelector('.hdot');
  const fmt = (v) => (mode === 'equity' ? money(v, 2) : pct(v, 2));
  svg.addEventListener('pointermove', (e) => {
    const b = svg.getBoundingClientRect();
    const k = Math.max(0, Math.min(n - 1, Math.round(((e.clientX - b.left - pad.l) / pw) * (n - 1))));
    const x = X(k).toFixed(1);
    guide.setAttribute('x1', x);
    guide.setAttribute('x2', x);
    dot.setAttribute('cx', x);
    dot.setAttribute('cy', Y(ys[k]).toFixed(1));
    guide.setAttribute('opacity', '1');
    dot.setAttribute('opacity', '1');
    let html;
    if (k === 0) {
      html = `<b>بداية الفترة</b><br>${label}: <span class="num">${fmt(ys[0])}</span>`;
    } else {
      const t = r.trades[s.i[k - 1]];
      const d = et(t.closedAt);
      html = `<b>${dateAr(d.ymd)} · <span class="num">${d.hm}</span></b><br><span class="num">${esc(t.symbol)}</span> ${sideAr(t.side)} <span class="num ${cls(t.pnl)}">${money(t.pnl, 2, true)}</span><br>${label}: <span class="num">${fmt(ys[k])}</span>`;
    }
    showTip(html, e.clientX, e.clientY);
  });
  svg.addEventListener('pointerleave', () => {
    guide.setAttribute('opacity', '0');
    dot.setAttribute('opacity', '0');
    hideTip();
  });
}

function barPath(x, y, w, h, up) {
  const r = Math.min(5, w / 2, h);
  const f = (v) => v.toFixed(1);
  return up
    ? `M${f(x)},${f(y + h)}V${f(y + r)}Q${f(x)},${f(y)} ${f(x + r)},${f(y)}H${f(x + w - r)}Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + r)}V${f(y + h)}Z`
    : `M${f(x)},${f(y)}V${f(y + h - r)}Q${f(x)},${f(y + h)} ${f(x + r)},${f(y + h)}H${f(x + w - r)}Q${f(x + w)},${f(y + h)} ${f(x + w)},${f(y + h - r)}V${f(y)}Z`;
}

/** Vertical bar chart (monthly, by hour, by weekday) — items: {label, value, tip, parts?}. */
function vbars(el, items, o = {}) {
  const W = el.clientWidth;
  const H = el.clientHeight;
  if (W < 60 || H < 60) return;
  if (!items.length) {
    el.innerHTML = emptyHtml(o.empty || 'لا توجد بيانات');
    return;
  }
  const vals = items.map((i) => i.value);
  let lo = Math.min(0, ...vals);
  let hi = Math.max(0, ...vals);
  if (o.domain) {
    lo = Math.min(lo, o.domain[0]);
    hi = Math.max(hi, o.domain[1]);
  }
  let step = o.step || niceStep((hi - lo) / 4 || 1);
  while ((hi - lo) / step > 6) step *= 2;
  lo = Math.floor(lo / step + 1e-9) * step;
  hi = Math.ceil(hi / step - 1e-9) * step;
  if (hi - lo < step) hi = lo + step;
  const id = el.id;
  const pad = { l: o.padL ?? 44, r: 6, t: o.values ? 24 : 10, b: 26 };
  const pw = W - pad.l - pad.r;
  const ph = H - pad.t - pad.b;
  const Y = (v) => pad.t + ((hi - v) / (hi - lo)) * ph;
  const band = pw / items.length;
  const bw = Math.max(3, Math.min(o.maxBar ?? 46, band * (o.fill ?? 0.56)));
  let out = '';
  for (let v = lo; v <= hi + step * 1e-6; v += step) {
    const vv = round(v, 6);
    const y = Y(vv).toFixed(1);
    out += `<line class="${vv === 0 ? 'g0' : 'g'}" x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}"/><text class="yl" x="${pad.l - 8}" y="${y}" dy="4" text-anchor="end">${o.yFmt ? o.yFmt(vv) : vv}</text>`;
  }
  const lw = Math.max(...items.map((i) => textW(i.label, 11.5)));
  const every = Math.max(1, Math.ceil((lw + 8) / band));
  const y0 = Y(0);
  items.forEach((it, k) => {
    const cx = pad.l + band * (k + 0.5);
    const x = cx - bw / 2;
    out += `<g data-k="${k}"><rect x="${(pad.l + band * k).toFixed(1)}" y="${pad.t}" width="${band.toFixed(1)}" height="${ph}" fill="transparent"/>`;
    if (it.parts) {
      let acc = 0;
      for (const p of it.parts) {
        if (!p.value) continue;
        const ya = Y(acc + p.value);
        const h = Y(acc) - ya;
        acc += p.value;
        out += `<rect x="${x.toFixed(1)}" y="${ya.toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(0.5, h).toFixed(1)}" rx="2" fill="url(#${id}-${p.fill})"/>`;
      }
    } else if (it.value) {
      const y1 = Y(it.value);
      const up = it.value > 0;
      const h = Math.max(1, Math.abs(y1 - y0));
      out += `<path d="${barPath(x, up ? y0 - h : y0, bw, h, up)}" fill="url(#${id}-${up ? 'up' : 'dn'})"${o.glow ? ` filter="url(#${id}-gl)"` : ''}/>`;
      if (o.values) out += `<text class="vl" x="${cx.toFixed(1)}" y="${(up ? y0 - h - 8 : y0 + h + 16).toFixed(1)}" text-anchor="middle" fill="${up ? '#5ff59f' : '#ff7d8d'}">${o.values(it.value)}</text>`;
    }
    if (k % every === 0) out += xLabel(cx, H - 7, it.label);
    out += '</g>';
  });
  const defs = `<defs>${vGrad(`${id}-up`, '#47f597', '#0f8f47')}${vGrad(`${id}-dn`, '#b3172f', '#ff5a6e')}${vGrad(`${id}-ls`, '#ff5a6e', '#b3172f')}${o.glow ? glowFilter(`${id}-gl`, W, H, 3.2) : ''}</defs>`;
  el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${defs}${out}</svg>`;
  const svg = el.firstElementChild;
  svg.addEventListener('pointermove', (e) => {
    const g = e.target.closest('[data-k]');
    if (!g) return hideTip();
    showTip(items[Number(g.dataset.k)].tip, e.clientX, e.clientY);
  });
  svg.addEventListener('pointerleave', hideTip);
}

/** Time-based multi-line chart: cumulative return of every strategy over the same window. */
function drawCompare() {
  const el = $('#cmpChart');
  const W = el.clientWidth;
  const H = el.clientHeight;
  if (!state.compare || W < 60 || H < 60) return;
  const rows = compareRows();
  const ends = rows.flatMap((row) => (row.series.t.length ? [row.series.t[0], row.series.t[row.series.t.length - 1]] : []));
  if (!ends.length) {
    el.innerHTML = emptyHtml(emptyText());
    return;
  }
  const from = state.report?.range?.from;
  const t0 = Math.min(...ends, ...(ok(from) ? [from] : []));
  const t1 = Math.max(...ends);
  const vis = rows
    .filter((row) => !state.hidden.has(row.id) && row.series.t.length)
    .map((row) => {
      const cap = row.summary.capital;
      const pts = [[t0, 0]];
      row.series.t.forEach((t, k) => pts.push([t, (row.series.cum[k] / cap) * 100]));
      return { row, pts };
    });
  let min = 0;
  let max = 0;
  for (const { pts } of vis) {
    for (const [, v] of pts) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  const sc = yScale('return', min, max);
  const pad = { l: 52, r: 18, t: 12, b: 28 };
  const pw = W - pad.l - pad.r;
  const ph = H - pad.t - pad.b;
  const X = (t) => pad.l + ((t - t0) / (t1 - t0 || 1)) * pw;
  const Y = (v) => pad.t + ((sc.hi - v) / (sc.hi - sc.lo)) * ph;
  let out = '';
  for (const t of sc.ticks) {
    const y = Y(t).toFixed(1);
    out += `<line class="${t === 0 ? 'g0' : 'g'}" x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}"/><text class="yl" x="${pad.l - 9}" y="${y}" dy="4" text-anchor="end">${tickFmt('return', t)}</text>`;
  }
  out += spaced(
    monthTicks(t0, t1).map((c) => ({ x: X(Math.max(c.ms, t0)), label: c.label })),
    62,
    W - 20,
  )
    .map((t) => xLabel(t.x, H - 7, t.label))
    .join('');
  const sel = state.params.strategy;
  for (const { row, pts } of [...vis].sort((a, b) => (a.row.id === sel) - (b.row.id === sel))) {
    const d = pts.map(([t, v], k) => `${k ? 'L' : 'M'}${X(t).toFixed(1)},${Y(v).toFixed(1)}`).join('');
    const on = row.id === sel;
    out += `<path d="${d}" fill="none" stroke="${row.color}" stroke-width="${on ? 2.8 : 1.7}" stroke-linejoin="round" opacity="${on ? 1 : 0.85}"${on ? ' filter="url(#cmpGl)"' : ''}/>`;
    const [lt, lv] = pts[pts.length - 1];
    out += `<circle cx="${X(lt).toFixed(1)}" cy="${Y(lv).toFixed(1)}" r="${on ? 4 : 3}" fill="${row.color}"/>`;
  }
  out += `<line class="guide" x1="0" x2="0" y1="${pad.t}" y2="${pad.t + ph}" opacity="0"/>`;
  el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="تراكم العائد لكل استراتيجية"><defs>${glowFilter('cmpGl', W, H, 2.4)}</defs>${out}</svg>`;
  const svg = el.firstElementChild;
  const guide = svg.querySelector('.guide');
  svg.addEventListener('pointermove', (e) => {
    const b = svg.getBoundingClientRect();
    const x = Math.max(pad.l, Math.min(W - pad.r, e.clientX - b.left));
    const tm = t0 + ((x - pad.l) / pw) * (t1 - t0);
    guide.setAttribute('x1', x.toFixed(1));
    guide.setAttribute('x2', x.toFixed(1));
    guide.setAttribute('opacity', '1');
    const lines = vis
      .map(({ row, pts }) => {
        let lo = 0;
        let hi = pts.length - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (pts[mid][0] <= tm) lo = mid;
          else hi = mid - 1;
        }
        return { row, v: pts[lo][1] };
      })
      .sort((a, b) => b.v - a.v)
      .map(({ row, v }) => `<i class="sw" style="display:inline-block;width:9px;height:9px;border-radius:2px;background:${row.color}"></i> ${esc(row.name)}: <span class="num ${cls(v)}">${pct(v, 2)}</span>`);
    showTip(`<b>${dateAr(et(tm).ymd)}</b><br>${lines.join('<br>')}`, e.clientX, e.clientY);
  });
  svg.addEventListener('pointerleave', () => {
    guide.setAttribute('opacity', '0');
    hideTip();
  });
}

function redraw() {
  if (state.view !== 'reports' || !state.report) return;
  if (state.tab === 'summary') {
    lineChart($('#equityChart'), $('#chartMode').value);
    drawMonthly();
  } else if (state.tab === 'analysis') {
    lineChart($('#ddChart'), 'dd');
    drawHist();
    drawHour();
    drawWeekday();
  } else if (state.tab === 'compare') {
    drawCompare();
  }
}

// ------------------------------------------------------------------ header: account, notifications, data connection
function renderAccountPill() {
  const b = state.status?.broker ?? state.meta?.broker?.name;
  const live = state.status ? state.status.live : state.meta?.broker?.live;
  let name = 'تجريبي (Paper)';
  let dot = '';
  if (!b) {
    name = '—';
    dot = 'sim';
  } else if (b === 'demo') {
    name = 'محاكاة (Demo)';
    dot = 'sim';
  } else if (live) {
    name = 'حقيقي (Live)';
    dot = 'live';
  }
  $('#accName').textContent = name;
  $('#accDot').className = `dot ${dot}`;
  $('#accountBtn').title = `${brokerLabel()} — التداول من الماسح فقط؛ هذه الصفحة للقراءة`;
}

function renderAccountPop() {
  const src = state.params?.source || 'sample';
  const can = !!state.meta?.broker?.canReadFills;
  const hist = state.meta?.backtest || {};
  const b = brokerLabel();
  const opt = (id, title, sub, disabled = false) =>
    `<button type="button" class="opt${src === id ? ' on' : ''}" data-source="${id}" role="menuitemradio" aria-checked="${src === id}"${disabled ? ' disabled' : ''}><i class="radio"></i><span>${title}<small>${sub}</small></span></button>`;
  $('#accountPop').innerHTML = `<h4>الحساب</h4>
    <div class="acc-line">${esc(b)}<small>${state.status?.live ? 'تنبيه: الحساب حقيقي (Live)' : 'لا يوجد تداول حقيقي — حساب تجريبي فقط'}</small></div>
    <hr />
    <h4>مصدر بيانات التقارير</h4>
    ${opt('sample', 'عيّنة العرض', 'بيانات توضيحية تطابق التصميم — ليست صفقات حقيقية')}
    ${opt('account', `صفقات حسابي · ${esc(b)}`, can ? 'صفقاتك المنفّذة فعلًا — قراءة فقط' : 'غير متاح لهذا الوسيط', !can)}
    ${opt('backtest', 'اختبار تاريخي · محاكاة', hist.available ? 'قواعد الماسح على أسعار تاريخية حقيقية — بلا أوامر' : esc(hist.reason || 'غير متاح'), !hist.available)}
    <hr />
    <a href="/setup.html" role="menuitem">إعداد المفاتيح ومصدر البيانات</a>`;
}

function notifList() {
  const out = [];
  const st = state.status;
  if (st) {
    const q = st.quality || {};
    const src = DATA_LABEL[st.provider] || st.provider;
    if (st.providerError) {
      out.push({ id: `err:${st.provider}`, kind: 'warn', title: 'تعذّر الاتصال بمصدر البيانات', text: `${src}: ${st.providerError}` });
    } else if (st.demoData) {
      out.push({ id: 'q:demo', kind: 'info', title: 'وضع المحاكاة', text: 'الماسح يعمل على بيانات محاكاة (Demo) للتجربة فقط.' });
    } else if (q.decisionGrade) {
      out.push({ id: `q:ok:${st.provider}`, kind: 'ok', title: 'البيانات لحظية', text: `${src} — بيانات لحظية وموحّدة، صالحة لقرارات الدخول.` });
    } else {
      out.push({
        id: `q:${q.status}:${st.provider}:${q.feed || ''}`,
        kind: 'warn',
        title: `جودة البيانات: ${QUALITY_AR[q.status] || q.label || '—'}`,
        text: `${src}${q.feed ? ` · ${String(q.feed).toUpperCase()}` : ''} — الشراء والخروج التلقائي مقفلان حتى تصبح البيانات لحظية وموحّدة.`,
      });
    }
  }
  const run = state.runs?.[0];
  if (run) {
    out.push({
      id: `run:${run.id}`,
      kind: 'info',
      title: 'آخر اختبار تاريخي',
      html: `<bdi>${esc(run.name)}</bdi> — <span class="num">${pct(run.summary.totalReturn)}</span> · ${tradesN(run.summary.trades)}${run.sample ? ' (عيّنة)' : ''}`,
    });
  }
  const m = state.report?.monthly?.at(-1);
  if (m && m.trades) {
    out.push({
      id: `m:${state.params.source}:${m.month}`,
      kind: m.pnl >= 0 ? 'ok' : 'warn',
      title: `تقرير ${monthAr(m.month)} جاهز`,
      text: `${pct(m.pct)} · ${money(m.pnl, 2, true)} · ${tradesN(m.trades)} · نجاح ${pct(m.winRate, 1, false)}${state.params.source === 'sample' ? ' (عيّنة)' : ''}`,
    });
  }
  return out;
}
const seenSet = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem(LS.seen) || '[]'));
  } catch {
    return new Set();
  }
};
function renderNotifs() {
  const list = notifList();
  const seen = seenSet();
  const unread = list.filter((n) => !seen.has(n.id)).length;
  for (const b of $$('[data-notif-count]')) {
    b.textContent = String(unread);
    b.hidden = !unread;
  }
  const icon = { ok: '✓', warn: '!', info: 'i' };
  $('#notifPop').innerHTML =
    '<h4>الإشعارات</h4>' +
    (list.length
      ? list
          .map((n) => `<div class="notif${seen.has(n.id) ? '' : ' unread'}"><span class="n-ico ${n.kind}" aria-hidden="true">${icon[n.kind]}</span><div><b>${esc(n.title)}</b><p>${n.html ?? esc(n.text)}</p></div></div>`)
          .join('')
      : '<p class="muted" style="padding:6px 10px">لا توجد إشعارات</p>');
}
function markSeen() {
  const seen = seenSet();
  for (const n of notifList()) seen.add(n.id);
  localStorage.setItem(LS.seen, JSON.stringify([...seen].slice(-60)));
  for (const b of $$('[data-notif-count]')) b.hidden = true;
}

function renderConn() {
  const el = $('#connState');
  const st = state.status;
  let kind = 'bad';
  let text = 'غير متصل';
  let title = 'تعذّر الاتصال بخادم التطبيق';
  if (st && state.statusOk) {
    const q = st.quality || {};
    const src = DATA_LABEL[st.provider] || st.provider;
    title = `${src} — ${q.label || ''}${q.feed ? ` · ${q.feed}` : ''}${q.reason ? ` — ${q.reason}` : ''}`;
    if (st.providerError) {
      text = 'خطأ';
      title = `${src}: ${st.providerError}`;
    } else if (st.demoData || q.status === 'simulated') {
      kind = 'warn';
      text = 'محاكاة';
    } else if (q.decisionGrade) {
      kind = 'ok';
      text = 'Live';
    } else {
      kind = q.status === 'unavailable' ? 'bad' : 'warn';
      text = QUALITY_AR[q.status] || q.label || '—';
    }
  }
  el.className = `conn-state ${kind}`;
  el.querySelector('span').textContent = text;
  el.title = title;
  for (const s of $$('#connSources .src')) {
    const id = s.dataset.src;
    const info = st?.sources?.find((x) => x.id === id);
    const on = !!st && st.provider === id;
    s.classList.toggle('on', on);
    s.classList.toggle('ready', !!info && !info.unavailable && !on);
    s.title = `${DATA_LABEL[id]} — ${on ? 'المصدر الحالي' : info?.unavailable ? 'غير مُعد (أضف المفاتيح من الإعدادات)' : info ? 'جاهز للاختيار من الماسح' : ''}`;
  }
}

// ------------------------------------------------------------------ popovers, sidebar
function closePops() {
  for (const p of $$('.popover')) p.hidden = true;
  for (const b of ['#bellBtn', '#accountBtn', '#avatarBtn']) $(b).setAttribute('aria-expanded', 'false');
}
function togglePop(popSel, btnSel) {
  const pop = $(popSel);
  const open = pop.hidden;
  closePops();
  if (!open) return;
  if (popSel === '#notifPop') renderNotifs();
  if (popSel === '#accountPop') renderAccountPop();
  pop.hidden = false;
  $(btnSel).setAttribute('aria-expanded', 'true');
  if (popSel === '#notifPop') markSeen();
}
function openSidebar() {
  $('#sidebar').classList.add('open');
  $('#scrim').hidden = false;
}
function closeSidebar() {
  $('#sidebar').classList.remove('open');
  $('#scrim').hidden = true;
}

// ------------------------------------------------------------------ new test dialog
function fillDialog(source) {
  const p = state.params;
  fillSelect($('#rStrategy'), strategiesFor(source), source === p.source ? p.strategy : undefined);
  const bt = source === 'backtest';
  $('#rTf').disabled = source !== 'sample';
  for (const id of ['#rTf', '#rPeriod', '#rSymbol']) $(id).closest('label').hidden = bt;
  $('#btFields').hidden = !bt;
  for (const el of $$('#btFields input, #btFields select')) el.disabled = !bt;
  $('#rCapital').placeholder = source === 'account' ? 'تلقائي من رصيد الحساب' : String(state.meta.sample.capital);
  $('#runHint').textContent =
    source === 'account'
      ? `يُحسب الاختبار من صفقاتك المنفّذة فعلًا في حساب ${brokerLabel()} (قراءة فقط) ويُحفظ في «الاختبارات التاريخية».`
      : bt
        ? 'محاكاة قواعد الماسح (شروط الدخول السبعة) على شموع الدقيقة التاريخية الحقيقية: كل قرار من الشموع المكتملة فقط، والتنفيذ على الشمعة التالية مع العمولة والانزلاق والسبريد. تُحاكى طريقتا الوقف معًا للمقارنة. لا يُرسل أي أمر.'
        : 'عيّنة العرض: صفقات توضيحية مولّدة لعرض التصميم، وليست محاكاة على أسعار السوق التاريخية. يُحفظ الاختبار في «الاختبارات التاريخية».';
}
function openRunDialog() {
  const p = state.params;
  const f = $('#runForm');
  f.reset();
  $('#rSource').value = p.source;
  $('#rSource').querySelector('option[value="account"]').disabled = !state.meta.broker.canReadFills;
  $('#rSource').querySelector('option[value="backtest"]').disabled = !state.meta.backtest?.available;
  fillDialog(p.source);
  $('#rTf').value = p.tf;
  $('#rPeriod').value = p.period;
  $('#rSymbol').value = p.symbol === 'ALL' ? '' : p.symbol;
  $('#rSymbols').innerHTML = (state.report?.symbols || []).map((s) => `<option value="${esc(s)}"></option>`).join('');
  $('#rCapital').value = p.capital || (p.source === 'sample' ? String(state.meta.sample.capital) : '');
  fillBacktestFields();
  $('#runErr').hidden = true;
  $('#runDlg').showModal();
  pollJob();
}
async function submitRun(e) {
  if (e.submitter?.value === 'cancel') return;
  e.preventDefault();
  const fd = new FormData($('#runForm'));
  if (fd.get('source') === 'backtest') return submitBacktest(fd);
  const body = {
    name: String(fd.get('name') || '').trim(),
    source: fd.get('source'),
    strategy: fd.get('strategy'),
    period: fd.get('period'),
    symbol: String(fd.get('symbol') || '').trim().toUpperCase() || 'ALL',
  };
  if (body.source === 'sample') body.tf = fd.get('tf');
  const cap = String(fd.get('capital') || '').trim();
  if (cap) body.capital = Number(cap);
  const err = $('#runErr');
  if (body.symbol !== 'ALL' && !SYMBOL_RE.test(body.symbol)) {
    err.textContent = 'رمز السهم غير صالح — اكتب الرمز بالإنجليزية مثل NVDA أو اتركه فارغًا للكل.';
    err.hidden = false;
    return;
  }
  const btn = $('#runSubmit');
  btn.disabled = true;
  try {
    const run = await api('/api/backtests', { method: 'POST', body: JSON.stringify(body) });
    $('#runDlg').close();
    toast(`تم تشغيل «${run.name}» وحفظه في الاختبارات التاريخية`);
    loadRuns();
    go('summary', paramsFromRun(run));
  } catch (x) {
    err.textContent = x.message;
    err.hidden = false;
  } finally {
    btn.disabled = false;
  }
}

// ---------- historical backtest jobs (a simulation: the server never sends an order for them)
const BT_SETTINGS = ['market', 'minChangePct', 'minPmVol', 'minRvol', 'minPrice', 'maxPrice', 'maxSpreadPct', 'minRR', 'maxSymbols', 'riskPerTrade', 'maxPositionValue'];
const BT_COSTS = ['commissionPerShare', 'minCommission', 'slippagePct', 'spreadPct', 'entryMinutes', 'maxEntries'];
const BT_STAGE = { start: 'بدء الاختبار…', prepare: 'تجهيز البيانات: التغذية وأنواع الأسهم…', daily: 'تحميل الشموع اليومية لكل السوق…' };
let jobTimer = 0;
const shiftYmd = (ymd, n) => new Date(Date.parse(ymd) + n * 86_400_000).toISOString().slice(0, 10);

// Defaults: the last four weeks of complete sessions, the scanner's current settings and the default costs.
function fillBacktestFields() {
  const m = state.meta.backtest;
  if (!m?.lastDay) return;
  const f = $('#runForm').elements;
  for (const el of [f.from, f.to]) Object.assign(el, { min: m.firstDay, max: m.lastDay });
  f.to.value = m.lastDay;
  const from = shiftYmd(m.lastDay, -28);
  f.from.value = from < m.firstDay ? m.firstDay : from;
  for (const k of BT_SETTINGS) if (m.settings) f[`s_${k}`].value = m.settings[k] ?? '';
  for (const k of BT_COSTS) f[`c_${k}`].value = m.costs?.[k] ?? '';
}

async function submitBacktest(fd) {
  const err = $('#runErr');
  const v = (k) => String(fd.get(k) ?? '').trim();
  const body = { source: 'backtest', name: v('name'), strategy: v('strategy'), from: v('from'), to: v('to'), settings: {}, costs: {} };
  for (const k of BT_SETTINGS) if (v(`s_${k}`) !== '') body.settings[k] = k === 'market' ? v(`s_${k}`) : Number(v(`s_${k}`));
  for (const k of BT_COSTS) body.costs[k] = v(`c_${k}`) === '' ? null : Number(v(`c_${k}`));
  if (v('capital')) body.capital = Number(v('capital'));
  if (!body.from || !body.to) {
    err.textContent = 'اختر تاريخ البداية وتاريخ النهاية.';
    err.hidden = false;
    return;
  }
  const btn = $('#runSubmit');
  btn.disabled = true;
  err.hidden = true;
  try {
    const { job } = await api('/api/backtests', { method: 'POST', body: JSON.stringify(body) });
    state.jobWatch = job.id;
    showJob(job);
    jobTimer = setTimeout(pollJob, 1200);
  } catch (x) {
    err.textContent = x.message;
    err.hidden = false;
  } finally {
    btn.disabled = false;
  }
}

function showJob(job) {
  const running = job?.status === 'running';
  $('#btProgress').hidden = !running;
  if (!running) return;
  const done = job.total ? Math.round((job.done / job.total) * 100) : 0;
  $('#btBar').style.width = `${Math.max(3, done)}%`;
  const where = job.stage === 'day' && job.day ? `يوم ${num(job.done + 1)} من ${num(job.total)} · ${dateAr(job.day)}` : BT_STAGE[job.stage] || 'جارٍ التشغيل…';
  $('#btText').textContent = `${job.cancelling ? 'جارٍ الإيقاف… ' : ''}«${job.name}»: ${where} · ${num(job.calls)} طلب بيانات · ${num(Math.round(job.elapsedMs / 1000))} ث. يمكنك إغلاق النافذة؛ يستمر الاختبار ويُحفظ عند انتهائه. التشغيل الأول لفترة جديدة أبطأ لأنه يحفظ البيانات محليًا.`;
  $('#btStop').disabled = !!job.cancelling;
}

async function pollJob() {
  clearTimeout(jobTimer);
  let job = null;
  try {
    ({ job } = await api('/api/backtests/job'));
  } catch {
    jobTimer = setTimeout(pollJob, 4000);
    return;
  }
  showJob(job);
  if (!job) return;
  if (job.status === 'running') {
    state.jobWatch = job.id;
    jobTimer = setTimeout(pollJob, 1500);
    return;
  }
  if (state.jobWatch !== job.id) return;
  state.jobWatch = null;
  const open = $('#runDlg').open;
  if (job.status === 'done') {
    loadRuns();
    toast(`اكتمل «${job.name}» وحُفظ في الاختبارات التاريخية — ${num(job.run.backtest.trades)} صفقة محاكاة`);
    if (open) {
      $('#runDlg').close();
      go('summary', paramsFromRun(job.run));
    }
    return;
  }
  const msg = job.status === 'cancelled' ? 'أُوقف الاختبار التاريخي ولم يُحفظ.' : `تعذّر إكمال الاختبار التاريخي: ${job.error}`;
  if (!open) return toast(msg);
  $('#runErr').textContent = msg;
  $('#runErr').hidden = false;
}

// ------------------------------------------------------------------ events
function bindUi() {
  $('#filters').addEventListener('submit', (e) => e.preventDefault());
  $('#filters').addEventListener('change', (e) => {
    const p = { ...state.params };
    const f = e.target;
    if (f === $('#fPeriod')) p.period = f.value;
    else if (f === $('#fTf')) p.tf = f.value;
    else if (f === $('#fStrategy')) p.strategy = f.value;
    else if (f === $('#fSymbol')) p.symbol = f.value;
    else return;
    go(state.tab, p, true);
  });
  $('#runBtn').addEventListener('click', openRunDialog);
  $('[data-action="new-run"]').addEventListener('click', openRunDialog);

  $('.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('.tab');
    if (b) go(b.dataset.tab, state.params);
  });
  $('.tabs').addEventListener('keydown', (e) => {
    const keys = { ArrowLeft: 1, ArrowRight: -1 };
    let j;
    const i = TABS.indexOf(state.tab);
    if (e.key in keys) j = (i + keys[e.key] + TABS.length) % TABS.length;
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = TABS.length - 1;
    else return;
    e.preventDefault();
    go(TABS[j], state.params);
    $(`.tab[data-tab="${TABS[j]}"]`).focus();
  });

  $('#chartMode').addEventListener('change', () => lineChart($('#equityChart'), $('#chartMode').value, true));
  $('#metricsInfo').addEventListener('click', () => $('#metricsTip').classList.toggle('show'));

  // backtests
  $('#runsTable').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const id = btn.closest('tr').dataset.id;
    const run = state.runs?.find((x) => x.id === id);
    if (!run) return;
    if (btn.dataset.act === 'open') return go('summary', paramsFromRun(run));
    if (!confirm(`حذف الاختبار «${run.name}»؟`)) return;
    try {
      await api('/api/backtests/delete', { method: 'POST', body: JSON.stringify({ id }) });
      toast('تم حذف الاختبار');
      loadRuns();
    } catch (x) {
      notice(esc(x.message));
    }
  });

  // trades
  $('#tSearch').addEventListener('input', (e) => {
    state.t.q = e.target.value;
    state.t.page = 1;
    if (state.report) renderTrades();
  });
  $('#tOutcome').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    for (const x of $$('#tOutcome button')) {
      x.classList.toggle('on', x === b);
      x.setAttribute('aria-checked', String(x === b));
    }
    state.t.outcome = b.dataset.v;
    state.t.page = 1;
    if (state.report) renderTrades();
  });
  $('#tradesTable thead').addEventListener('click', (e) => {
    const th = e.target.closest('th[data-sort]');
    if (!th || !state.report) return;
    const k = th.dataset.sort;
    if (state.t.sort === k) state.t.dir *= -1;
    else {
      state.t.sort = k;
      state.t.dir = k === 'symbol' ? 1 : -1;
    }
    state.t.page = 1;
    renderTrades();
  });
  $('#tPager').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-page]');
    if (!b || b.disabled) return;
    state.t.page = Number(b.dataset.page);
    renderTrades();
    $('[data-panel="trades"]').scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  $('#csvBtn').addEventListener('click', exportCsv);

  // compare
  $('#cmpLegend').addEventListener('click', (e) => {
    const li = e.target.closest('li[data-id]');
    if (!li) return;
    const id = li.dataset.id;
    if (state.hidden.has(id)) state.hidden.delete(id);
    else state.hidden.add(id);
    li.classList.toggle('off', state.hidden.has(id));
    drawCompare();
  });
  $('#cmpLegend').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.target.closest('li[data-id]')?.click();
    }
  });
  $('#cmpTable').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-strategy]');
    if (b) go('summary', { ...state.params, strategy: b.dataset.strategy });
  });

  // header
  $('#bellBtn').addEventListener('click', () => togglePop('#notifPop', '#bellBtn'));
  $('#accountBtn').addEventListener('click', () => togglePop('#accountPop', '#accountBtn'));
  $('#avatarBtn').addEventListener('click', () => togglePop('#avatarPop', '#avatarBtn'));
  $('#accountPop').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-source]');
    if (!b || b.disabled) return;
    closePops();
    const source = b.dataset.source;
    if (source === state.params.source) return;
    go(state.tab, source === 'backtest' ? defaults(source) : { ...defaults(source), period: state.params.period, tf: state.params.tf });
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.popover, #bellBtn, #accountBtn, #avatarBtn')) closePops();
    if (!e.target.closest('#metricsInfo')) $('#metricsTip').classList.remove('show');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closePops();
      closeSidebar();
      hideTip();
    }
  });
  $('#menuBtn').addEventListener('click', openSidebar);
  $('#scrim').addEventListener('click', closeSidebar);
  $('#nav').addEventListener('click', (e) => {
    if (e.target.closest('a')) closeSidebar();
  });
  $('a.brand').addEventListener('click', (e) => {
    if (!state.params) return;
    e.preventDefault();
    go('summary', state.params);
  });

  // dialog
  $('#rSource').addEventListener('change', (e) => fillDialog(e.target.value));
  $('#rSymbol').addEventListener('input', (e) => {
    const v = e.target.value.toUpperCase();
    if (v !== e.target.value) e.target.value = v;
  });
  $('#runForm').addEventListener('submit', submitRun);
  $('#btStop').addEventListener('click', async () => {
    $('#btStop').disabled = true;
    try {
      showJob((await api('/api/backtests/job/cancel', { method: 'POST', body: '{}' })).job);
    } catch (x) {
      toast(x.message);
      $('#btStop').disabled = false;
    }
  });
  // Sharia review from a backtest result: saved to the user's own list (the same list the scanner uses).
  $('#notice').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-halal]');
    if (!b) return;
    const box = b.parentElement;
    for (const x of box.querySelectorAll('button')) x.disabled = true;
    try {
      await api('/api/halal', { method: 'POST', body: JSON.stringify({ symbol: b.dataset.sym, status: b.dataset.halal }) });
      box.textContent = b.dataset.halal === 'halal' ? ' — حُفظ: متوافق' : ' — حُفظ: غير متوافق';
      toast(`حُفظ ${b.dataset.sym} في قائمتك الشرعية — أعد تشغيل الاختبار ليُحتسب`);
    } catch (x) {
      toast(x.message);
      for (const y of box.querySelectorAll('button')) y.disabled = false;
    }
  });

  window.addEventListener('hashchange', route);
  let lastW = 0;
  let raf = 0;
  new ResizeObserver((entries) => {
    const w = Math.round(entries[0].contentRect.width);
    if (w === lastW) return;
    lastW = w;
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(redraw);
  }).observe($('#main'));
}

function stars() {
  let seed = 20_261_130;
  const rnd = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
  let h = '';
  for (let i = 0; i < 120; i++) {
    const x = rnd() * 100;
    const y = rnd() * 100;
    const r = rnd() ** 3 * 1.25 + 0.35;
    const o = 0.2 + rnd() * 0.7;
    h += `<circle cx="${x.toFixed(2)}%" cy="${y.toFixed(2)}%" r="${r.toFixed(2)}" fill="#fff" opacity="${o.toFixed(2)}"/>`;
  }
  $('#stars').innerHTML = h;
}

// ------------------------------------------------------------------ start
async function init() {
  stars();
  bindUi();
  setTitle('النتائج والتقارير', esc(SUBTITLE));
  try {
    state.meta = await api('/api/reports/meta');
  } catch (e) {
    notice(`تعذّر الاتصال بخادم التطبيق (${esc(e.message)}). شغّل التطبيق ثم أعد تحميل الصفحة.`);
    clearSummary();
    renderConn();
    return;
  }
  fillSelect(
    $('#fPeriod'),
    state.meta.periods.map((id) => ({ id, name: PERIOD_LABEL[id] || id })),
  );
  fillSelect($('#rPeriod'), state.meta.periods.map((id) => ({ id, name: PERIOD_LABEL[id] || id })));
  fillSelect($('#fTf'), state.meta.timeframes);
  fillSelect($('#rTf'), state.meta.timeframes);
  renderAccountPill();
  loadStatus();
  setInterval(loadStatus, 30_000);
  loadRuns();
  route();
}

init();
