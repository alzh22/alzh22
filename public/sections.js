// Momentum Nova — the sidebar sections of the shell at /reports:
// الرئيسية · قائمة المتابعة · تحليل الرسوم · التنبيهات والإشعارات · الاستراتيجيات · التداول التجريبي · إدارة المخاطر
//
// Read-only views over the app's own APIs: /api/scan, /api/broker, /api/settings, /api/news, /api/status and /api/bars.
// Nothing here places, changes or cancels an order or changes a setting: buying stays in the scanner (/) behind its
// 7-check entry gate, and settings are edited in the scanner's ⚙️ (/#settings opens it).
// Simulated (demo) data and delayed or partial data are always labelled as such — never shown as real-time.

const IDS = ['home', 'watchlist', 'charts', 'alerts', 'strategies', 'paper', 'risk'];
const LS = { log: 'nova.alerts.v1', snap: 'nova.alerts.snap.v1', pins: 'nova.watch.v1', chart: 'nova.chart.v1' };
const LOG_MAX = 300;
const SCAN_VIEWS = new Set(['home', 'watchlist', 'charts']);
const BROKER_VIEWS = new Set(['home', 'paper', 'risk']);
const MIN = 60_000;

const TITLES = {
  home: ['الرئيسية', 'ملخّص يومك: الماسح، حسابك التجريبي، وآخر التنبيهات'],
  watchlist: ['قائمة المتابعة', 'الأسهم التي تختارها من الماسح مع حالة بوابة الدخول لحظة بلحظة'],
  charts: ['تحليل الرسوم', 'شموع الدقيقة لليوم مع VWAP ما قبل الافتتاح ومستويات بوابة الدخول'],
  alerts: ['التنبيهات والإشعارات', 'سجل «جاهز للمراجعة» والأوامر والخروج التلقائي وجودة البيانات'],
  strategies: ['الاستراتيجيات', 'الاستراتيجية المعتمدة في الماسح وقواعدها الحالية — للعرض فقط'],
  paper: ['التداول التجريبي', 'حسابك التجريبي: المراكز والأوامر والخروج التلقائي — للعرض فقط'],
  risk: ['إدارة المخاطر', 'حدود المخاطرة المطبّقة في الماسح والتعرّض الحالي — للعرض فقط'],
};

const SESSION_AR = { premarket: 'ما قبل الافتتاح', regular: 'الجلسة العادية', afterhours: 'ما بعد الإغلاق', closed: 'السوق مغلق' };
const MARKET_AR = { all: 'كل الأسواق', nasdaq: 'NASDAQ', nyse: 'NYSE', amex: 'AMEX' };
const CHECK_SHORT = { catalyst: 'المحفّز', spread: 'السبريد', breakout: 'الاختراق', vwap: 'VWAP', sharia: 'التوافق الشرعي', etf: 'نوع السهم', rr: 'العائد/المخاطرة' };
const CHECK_STATUS = { pass: ['ok', '✓', 'اجتاز'], fail: ['bad', '✗', 'لم يتحقق'], pending: ['wait', '…', 'قيد المراجعة'], na: ['wait', '–', 'غير محدد'] };
const ORDER_AR = {
  new: 'جديد', accepted: 'مقبول', pending_new: 'قيد الإرسال', accepted_for_bidding: 'مقبول', partially_filled: 'منفّذ جزئيًا',
  filled: 'منفّذ', done_for_day: 'انتهى لليوم', canceled: 'ملغى', expired: 'منتهي', replaced: 'مستبدل', pending_cancel: 'قيد الإلغاء',
  pending_replace: 'قيد الاستبدال', stopped: 'موقوف', rejected: 'مرفوض', suspended: 'معلّق', calculated: 'محسوب', held: 'بانتظار التفعيل',
};
const ORDER_OPEN = new Set(['new', 'accepted', 'pending_new', 'partially_filled', 'held', 'accepted_for_bidding', 'pending_replace']);

// 24×24 line icons (same stroke style as the sidebar)
const I = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  ready: I('<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16.5 9"/>'),
  eye: I('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  wallet: I('<path d="M4 7.5h14a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M4 7.5 15.5 4v3.5"/><circle cx="15.5" cy="14" r="1.2"/>'),
  case: I('<rect x="3" y="7.5" width="18" height="12.5" rx="2"/><path d="M9 7.5V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5v2M3 12.5h18"/>'),
  list: I('<path d="M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1"/>'),
  bolt: I('<path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z"/>'),
  bell: I('<path d="M6 9a6 6 0 1 1 12 0c0 6.2 2.6 8 2.6 8H3.4S6 15.2 6 9"/><path d="M10.2 20.5a2 2 0 0 0 3.6 0"/>'),
  shield: I('<path d="M12 3 4.5 6v5.6c0 4.6 3.1 7.8 7.5 9.4 4.4-1.6 7.5-4.8 7.5-9.4V6z"/><path d="m8.8 12 2.2 2.2 4.3-4.4"/>'),
  star: I('<path d="m12 3.2 2.7 5.5 6 .9-4.35 4.25 1.03 6L12 17l-5.38 2.85 1.03-6L3.3 9.6l6-.9z"/>'),
  scan: I('<path d="M4 8.5V5.5A1.5 1.5 0 0 1 5.5 4h3M15.5 4h3A1.5 1.5 0 0 1 20 5.5v3M20 15.5v3a1.5 1.5 0 0 1-1.5 1.5h-3M8.5 20h-3A1.5 1.5 0 0 1 4 18.5v-3"/><circle cx="12" cy="12" r="3.2"/>'),
  pulse: I('<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>'),
  dollar: I('<path d="M12 3v18"/><path d="M16.5 7.5c-.8-1.4-2.4-2-4.5-2-2.6 0-4.2 1.3-4.2 3.1 0 4.4 8.9 2.3 8.9 6.9 0 1.9-1.8 3.2-4.7 3.2-2.3 0-4-.8-4.9-2.3"/>'),
  target: I('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>'),
  scale: I('<path d="M12 3.5v17M6.5 20.5h11M4 7h16"/><path d="m6.5 7-3 6.5a3.2 3.2 0 0 0 6 0zM17.5 7l-3 6.5a3.2 3.2 0 0 0 6 0z"/>'),
  exit: I('<path d="M14 4H6.5A1.5 1.5 0 0 0 5 5.5v13A1.5 1.5 0 0 0 6.5 20H14"/><path d="M10 12h10M16.5 8.5 20 12l-3.5 3.5"/>'),
  lock: I('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>'),
  gear: I('<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>'),
  refresh: I('<path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5"/>'),
  chart: I('<path d="m3 17.5 5.5-6 4 3.5 8-9"/><path d="M16 6h4.5v4.5"/>'),
  news: I('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M7 9h10M7 12.5h10M7 16h6"/>'),
  filter: I('<path d="M4 5h16l-6.2 7.4V19l-3.6-2v-4.6z"/>'),
  stack: I('<path d="m12 3 9 4.5-9 4.5-9-4.5z"/><path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5"/>'),
};

const ok = (v) => v != null && Number.isFinite(v);
const readJSON = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const writeJSON = (key, v) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage full or blocked — the views still work, only persistence is lost */
  }
};

export function createSections(ctx) {
  const { $, esc, api, num, money, pct, price, cls, et, dateAr, logo, few } = ctx;
  const root = $('#view-section');

  const S = {
    view: null,
    started: false,
    status: null,
    scan: null,
    scanAt: 0,
    scanErr: '',
    scanBusy: false,
    broker: null,
    brokerAt: 0,
    brokerErr: '',
    brokerBusy: false,
    settings: null,
    timers: { scan: 0, broker: 0, chart: 0 },
    news: new Map(),
    open: new Set(),
    wl: { q: '', f: 'all' },
    alerts: 'all',
    chart: { sym: null, tf: '1m', range: '2h', data: null, err: '', busy: false, seq: 0, ...readJSON(LS.chart, {}) },
    iconBackup: null,
  };
  S.chart.data = null;
  S.chart.err = '';
  S.chart.busy = false;
  let LOG = readJSON(LS.log, []);
  if (!Array.isArray(LOG)) LOG = [];
  let PINS = readJSON(LS.pins, []);
  if (!Array.isArray(PINS)) PINS = [];

  // ================================================================== small helpers
  const rows = () => (S.scan ? [...S.scan.qualified, ...S.scan.watchlist] : []);
  const rowOf = (sym) => rows().find((r) => r.symbol === sym) || null;
  const settings = () => S.settings || S.scan?.settings || null;
  const isDemoData = () => !!(S.status?.demoData || S.scan?.quality?.status === 'simulated');
  const stocksN = (n) => `${num(n)} ${few(n) ? 'أسهم' : 'سهم'}`;
  const sharesN = (q) => `${ctx.qtyFmt(q)} سهم`;
  const vol = (v) => (!ok(v) ? '—' : v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : String(Math.round(v)));
  const nowHm = () => et(Date.now()).hm;
  const tms = (v) => (typeof v === 'number' ? v : Date.parse(v)); // brokers send ISO strings; epoch ms is accepted too
  function when(v) {
    const ms = tms(v);
    if (!Number.isFinite(ms)) return '—'; // one bad timestamp must not break a whole table
    const e = et(ms);
    return e.ymd === et(Date.now()).ymd ? e.hm : `${dateAr(e.ymd, false)} ${e.hm}`;
  }
  const empty = (msg, extra = '') => `<div class="s-empty">${esc(msg)}${extra}</div>`;
  const kpi = (tone, icon, label, value, sub = '', valCls = '') =>
    `<article class="kpi sk sk-${tone}"><div class="kpi-text"><h3>${label}</h3><p class="kpi-val ${valCls}">${value}</p><p class="kpi-sub">${sub || '&nbsp;'}</p></div><span class="kpi-icon s24">${icon}</span></article>`;
  const cardH = (icon, title, extra = '') => `<header class="card-h"><span class="h-icon">${icon}</span><h2>${title}</h2>${extra}</header>`;
  const btnLink = (href, label, icon = '', cls2 = '') => `<a class="ghost-btn ${cls2}" href="${esc(href)}">${icon}${esc(label)}</a>`;

  /** What the market data really is right now (decides every data label on these pages). */
  function dataInfo() {
    const st = S.status;
    const q = st?.quality || S.scan?.quality || null;
    if (!st && !S.scan) return { kind: 'bad', label: 'غير متصل', text: 'تعذّر الاتصال بخادم التطبيق — شغّل التطبيق ثم أعد تحميل الصفحة.' };
    const src = ctx.DATA_LABEL[st?.provider] || st?.provider || q?.source || '—';
    if (st?.providerError) return { kind: 'bad', label: 'خطأ في مصدر البيانات', text: `${src}: ${st.providerError}`, src };
    if (isDemoData()) return { kind: 'sim', label: 'بيانات محاكاة', text: 'Demo — أسعار وأسهم محاكاة لتجربة الواجهة، وليست بيانات سوق.', src };
    if (q?.decisionGrade) return { kind: 'ok', label: 'بيانات لحظية', text: `${src} — لحظية وموحّدة، صالحة لقرارات الدخول في الماسح.`, src };
    const qa = ctx.QUALITY_AR[q?.status] || q?.label || '—';
    return { kind: q?.status === 'unavailable' ? 'bad' : 'warn', label: `بيانات ${qa}`, text: `${src} — ${qa}: للعرض فقط، والشراء والخروج التلقائي مقفلان.${q?.reason ? ` ${q.reason}` : ''}`, src };
  }
  function dataChip() {
    const d = dataInfo();
    const label = { ok: `بيانات لحظية · ${d.src}`, sim: 'بيانات محاكاة · ليست أسعار سوق', warn: `${d.label} · للعرض فقط` }[d.kind] || d.label;
    return ` <span class="chip ${{ ok: 'c-account', sim: 'c-sample', warn: 'c-warn' }[d.kind] || 'c-bad'}" title="${esc(d.text)}">${esc(label)}</span>`;
  }
  function brokerInfo() {
    const name = S.broker?.name ?? S.status?.broker;
    const live = S.broker ? S.broker.live : S.status?.live;
    if (!name) return { kind: 'bad', label: '—', chip: '' };
    if (live) return { kind: 'bad', label: 'Alpaca حقيقي (Live)', chip: '<span class="chip c-bad">حساب حقيقي (Live) — هذا التطبيق مخصّص للتداول التجريبي</span>' };
    if (name === 'demo') return { kind: 'sim', label: 'محاكي التطبيق (Demo)', chip: '<span class="chip c-sample" title="أرصدة وأوامر محاكاة داخل التطبيق — ليست حساب Alpaca">محاكي الوسيط · ليست أموالًا حقيقية</span>' };
    return { kind: 'ok', label: 'Alpaca Paper', chip: '<span class="chip c-account" title="حساب Alpaca التجريبي — لا أموال حقيقية">Alpaca Paper · حساب تجريبي</span>' };
  }
  function stateOf(r) {
    const g = r.gate;
    if (g.qualified) return ['ready', 'جاهز للمراجعة'];
    if (g.excluded) return ['excl', 'مستبعد'];
    if (g.dataLocked) return ['lock', 'مقفل · البيانات'];
    return ['wait', 'انتظار'];
  }
  const stateBadge = (r) => {
    const [k, label] = stateOf(r);
    return `<span class="st st-${k}">${label}</span>`;
  };
  function gateCell(g) {
    const tone = g.qualified ? 'ok' : g.excluded ? 'bad' : g.total - g.cleared <= 2 ? 'mid' : 'low';
    return `<span class="gcell" title="اجتاز ${g.cleared} من ${g.total} فحوص"><span class="gbar ${tone}"><i style="width:${((g.cleared / g.total) * 100).toFixed(0)}%"></i></span><b class="num">${g.cleared}/${g.total}</b></span>`;
  }
  function gateWhy(g) {
    if (g.dataLocked) return 'مقفل لأن البيانات ليست لحظية وموحّدة';
    const bad = g.checks.filter((c) => c.status !== 'pass').map((c) => CHECK_SHORT[c.id] || c.id);
    return bad.length ? `بانتظار: ${bad.join('، ')}` : '';
  }
  function checkLabel(id, s) {
    return (
      {
        catalyst: 'محفّز مؤكَّد (خبر تتحقق منه بنفسك)',
        spread: `السبريد ضمن الحد (≤ ${s ? num(s.maxSpreadPct, 2) : '—'}%)`,
        breakout: 'اختراق قمة ما قبل الافتتاح السابقة',
        vwap: 'السعر فوق VWAP ما قبل الافتتاح',
        sharia: 'التوافق الشرعي (من قائمتك)',
        etf: 'سهم عادي أمريكي — رفض صناديق ETF',
        rr: `العائد ≥ ${s ? num(s.minRR, 1) : '—'}× المخاطرة (من خطتك)`,
      }[id] || id
    );
  }
  function checkDetail(c, r, s) {
    switch (c.id) {
      case 'catalyst':
        return r.catalyst?.note || { verified: 'تحققت منه في الماسح', none: 'محدد: لا يوجد محفّز' }[r.catalyst?.status] || 'لم يُراجع بعد — راجعه من الماسح';
      case 'spread':
        return r.spreadPct == null ? 'لا يوجد عرض/طلب لحظي' : `${num(r.spreadPct, 2)}%${s ? ` (الحد ${num(s.maxSpreadPct, 2)}%)` : ''}`;
      case 'breakout':
        return r.lastBar ? `إغلاق آخر دقيقة ${price(r.lastBar.c)} · القمة السابقة ${price(r.priorPmHigh)}` : 'لا توجد شمعة دقيقة مكتملة';
      case 'vwap':
        return r.pmVwap ? `VWAP ${price(r.pmVwap)} · الفرق ${pct(r.distVwapPct, 1)}` : 'غير متاح بعد';
      case 'sharia':
        return { halal: 'محدد كمتوافق', not: 'محدد كغير متوافق' }[r.halal] || 'لم يُراجع — حدّده من الماسح';
      case 'etf':
        return !r.type ? 'النوع غير معروف بعد' : r.type === 'CS' ? 'سهم عادي' : `النوع ${r.type}`;
      case 'rr':
        return ok(r.gate.rr) ? `${r.gate.rr.toFixed(2)}×` : 'حدّد الدخول والوقف والهدف في الماسح';
      default:
        return c.detail || '';
    }
  }
  function orderStatus(s) {
    const k = String(s || '');
    if (ORDER_AR[k]) return ORDER_AR[k];
    if (k.startsWith('new (sim')) return 'جديد · لم يُنفَّذ (المحاكي: الطلب أعلى من الحد)';
    return k || '—';
  }
  const orderTone = (s) => (s === 'filled' ? 'up' : ['canceled', 'expired', 'rejected', 'stopped', 'suspended'].includes(s) ? 'down' : '');
  function orderType(t) {
    const s = String(t || '');
    const ext = /ext/.test(s) ? ' · ساعات ممتدة' : '';
    if (/bracket/.test(s)) return `حدّي + وقف وهدف${ext}`;
    if (/stop_limit/.test(s)) return `وقف حدّي${ext}`;
    if (/trailing/.test(s)) return `وقف متحرك${ext}`;
    if (/stop/.test(s)) return `وقف${ext}`;
    if (/limit/.test(s)) return `حدّي${ext}`;
    if (/market/.test(s)) return `سوق${ext}`;
    return s || '—';
  }
  const sideAr = (s) => (s === 'sell' ? 'بيع' : 'شراء');
  function exitStatus(x) {
    const s = String(x.status || '');
    let m;
    if (s === 'watching') return 'يراقب الوقف والهدف';
    if ((m = s.match(/^sending (stop|target)/))) return `يرسل بيع ${m[1] === 'stop' ? 'الوقف' : 'الهدف'}…`;
    if ((m = s.match(/^(stop|target) sent @ (.+)$/))) return `أُرسل بيع ${m[1] === 'stop' ? 'الوقف' : 'الهدف'} عند ${m[2]}`;
    return s || '—';
  }

  // ================================================================== header (title, chips, icon)
  function header() {
    if (!S.view) return;
    const [title, sub] = TITLES[S.view];
    let chips = '';
    if (SCAN_VIEWS.has(S.view) || S.view === 'risk') chips += dataChip();
    if (BROKER_VIEWS.has(S.view)) chips += ` ${brokerInfo().chip}`;
    ctx.setTitle(title, esc(sub) + chips);
  }
  function setIcon(id) {
    const box = document.querySelector('.title-icon');
    if (!box) return;
    if (S.iconBackup == null) S.iconBackup = box.innerHTML;
    const svg = document.querySelector(`#nav a[data-route="${id}"] svg`);
    if (svg) box.innerHTML = svg.outerHTML;
    box.classList.add('sec-ico');
  }
  function restoreIcon() {
    const box = document.querySelector('.title-icon');
    if (!box || S.iconBackup == null) return;
    box.innerHTML = S.iconBackup;
    box.classList.remove('sec-ico');
  }

  // ================================================================== polling (also feeds the alerts log)
  function scanEvery() {
    if (document.hidden) return 120_000;
    if (SCAN_VIEWS.has(S.view)) return Math.max(10, S.scan?.settings?.refreshSec || 5) * 1000;
    return 60_000;
  }
  const brokerEvery = () => (document.hidden ? 120_000 : BROKER_VIEWS.has(S.view) ? 10_000 : 30_000);

  async function pollScan() {
    clearTimeout(S.timers.scan);
    if (S.scanBusy) return; // the running request schedules the next one
    S.scanBusy = true;
    try {
      const scan = await api('/api/scan');
      S.scan = scan;
      S.scanAt = Date.now();
      S.scanErr = '';
      observeScan(scan);
      refreshPins();
    } catch (e) {
      S.scanErr = e.message;
    } finally {
      S.scanBusy = false;
    }
    onData('scan');
    clearTimeout(S.timers.scan);
    S.timers.scan = setTimeout(pollScan, scanEvery());
  }
  async function pollBroker() {
    clearTimeout(S.timers.broker);
    if (S.brokerBusy) return;
    S.brokerBusy = true;
    try {
      const b = await api('/api/broker');
      S.broker = b;
      S.brokerAt = Date.now();
      S.brokerErr = '';
      observeBroker(b);
    } catch (e) {
      S.brokerErr = e.message;
    } finally {
      S.brokerBusy = false;
    }
    onData('broker');
    clearTimeout(S.timers.broker);
    S.timers.broker = setTimeout(pollBroker, brokerEvery());
  }
  async function loadSettings() {
    try {
      S.settings = await api('/api/settings');
    } catch {
      /* the scan's copy of the settings is used instead */
    }
    onData('settings');
  }
  function reschedule() {
    if (!S.started) return;
    const due = (at, every) => Math.max(0, every - (Date.now() - at));
    if (!S.scanBusy) {
      clearTimeout(S.timers.scan);
      S.timers.scan = setTimeout(pollScan, due(S.scanAt, scanEvery()));
    }
    if (!S.brokerBusy) {
      clearTimeout(S.timers.broker);
      S.timers.broker = setTimeout(pollBroker, due(S.brokerAt, brokerEvery()));
    }
  }
  function start() {
    if (S.started) return;
    S.started = true;
    document.addEventListener('visibilitychange', () => {
      reschedule();
      if (!document.hidden && S.view === 'charts') loadBars();
    });
    pollScan();
    pollBroker();
  }
  function onData(kind) {
    if (!S.view) return;
    header();
    const v = VIEWS[S.view];
    if (kind === 'scan' && !['home', 'watchlist', 'charts', 'strategies', 'risk'].includes(S.view)) return;
    if (kind === 'broker' && !['home', 'paper', 'risk'].includes(S.view)) return;
    if (kind === 'settings' && !['home', 'strategies', 'risk'].includes(S.view)) return;
    v.update(kind);
  }

  // ================================================================== alerts log
  const readSnap = () => readJSON(LS.snap, {}) || {};
  const writeSnap = (s) => writeJSON(LS.snap, s);
  let fresh = [];
  function logEvent(e) {
    fresh.push({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), ...e });
  }
  function flushLog() {
    if (!fresh.length) return;
    const stored = readJSON(LS.log, []); // another open tab may have logged too
    LOG = [...fresh.reverse(), ...(Array.isArray(stored) ? stored : [])].slice(0, LOG_MAX);
    fresh = [];
    writeJSON(LS.log, LOG);
    ctx.renderNotifs();
    if (S.view === 'alerts') {
      ctx.markSeen();
      VIEWS.alerts.update();
    } else if (S.view === 'home') VIEWS.home.update('log');
  }

  function observeStatus(st) {
    const key = !st ? 'down' : st.providerError ? `err:${st.provider}` : st.demoData ? `sim:${st.provider}` : `${st.quality?.status}:${st.provider}`;
    if (key.startsWith('verifying:')) return; // transient while a real source connects
    const snap = readSnap();
    if (snap.dq === key) return;
    const prev = snap.dq;
    snap.dq = key;
    writeSnap(snap);
    const src = st ? ctx.DATA_LABEL[st.provider] || st.provider : '';
    const q = st?.quality || {};
    if (!st) logEvent({ kind: 'warn', cat: 'data', title: 'انقطع الاتصال بخادم التطبيق', text: 'تأكد أن التطبيق يعمل؛ تعود البيانات تلقائيًا عند الاتصال.' });
    else if (st.providerError) logEvent({ kind: 'warn', cat: 'data', title: 'تعذّر الاتصال بمصدر البيانات', text: `${src}: ${st.providerError}` });
    else if (st.demoData) logEvent({ kind: 'info', cat: 'data', title: 'وضع المحاكاة', text: 'مصدر البيانات Demo: أسعار محاكاة وليست بيانات سوق.' });
    else if (q.decisionGrade) logEvent({ kind: 'ok', cat: 'data', title: 'البيانات لحظية وموحّدة', text: `${src} — الشراء متاح من الماسح بعد اجتياز الفحوص السبعة.` });
    else
      logEvent({
        kind: 'warn',
        cat: 'data',
        title: `جودة البيانات: ${ctx.QUALITY_AR[q.status] || q.label || '—'}`,
        text: `${src} — الشراء والخروج التلقائي مقفلان حتى تصبح البيانات لحظية وموحّدة.`,
      });
    if (prev && st && prev.split(':')[1] !== st.provider) logEvent({ kind: 'info', cat: 'data', title: 'تغيّر مصدر البيانات', text: `المصدر الآن: ${src}` });
    flushLog();
  }

  function observeScan(scan) {
    const snap = readSnap();
    const all = [...scan.qualified, ...scan.watchlist];
    const syms = all.map((r) => r.symbol);
    const q = scan.qualified.map((r) => r.symbol);
    const ready = (r) =>
      logEvent({
        kind: 'ok',
        cat: 'scan',
        sym: r.symbol,
        title: `${r.symbol} جاهز للمراجعة (${r.gate.cleared}/${r.gate.total})`,
        text: `اجتاز فحوص الدخول كلها عند ${price(r.price)} (${pct(r.changePct)}) — ليست إشارة شراء: راجع الرسم ثم قرّر من الماسح.`,
      });
    if (snap.date !== scan.date) {
      snap.date = scan.date;
      snap.seen = syms;
      logEvent({
        kind: 'info',
        cat: 'scan',
        title: `بدأ رصد الماسح ليوم ${dateAr(scan.date)}`,
        text: `${stocksN(syms.length)} في الماسح، منها ${num(q.length)} جاهز للمراجعة · ${SESSION_AR[scan.session] || scan.session}${scan.quality?.status === 'simulated' ? ' · بيانات محاكاة' : ''}`,
      });
      scan.qualified.forEach(ready);
    } else {
      const prevQ = new Set(snap.q || []);
      const seen = new Set(snap.seen || []);
      for (const r of scan.qualified) if (!prevQ.has(r.symbol)) ready(r);
      for (const sym of prevQ) {
        if (q.includes(sym)) continue;
        const r = all.find((x) => x.symbol === sym);
        logEvent({ kind: 'info', cat: 'scan', sym, title: r ? `${sym} لم يعد جاهزًا للمراجعة` : `${sym} خرج من نتائج الماسح`, text: r ? gateWhy(r.gate) : 'لم يعد يطابق فلاتر الماسح.' });
      }
      for (const r of scan.watchlist) {
        if (seen.has(r.symbol)) continue;
        logEvent({
          kind: 'info',
          cat: 'scan',
          sym: r.symbol,
          title: `${r.symbol} ظهر في الماسح`,
          text: `${price(r.price)} (${pct(r.changePct)}) · بوابة الدخول ${r.gate.cleared}/${r.gate.total}${r.gate.excluded ? ' · مستبعد' : ''}`,
        });
      }
      snap.seen = [...new Set([...(snap.seen || []), ...syms])].slice(-400);
    }
    snap.q = q;
    writeSnap(snap);
    flushLog();
  }

  function observeBroker(b) {
    const snap = readSnap();
    const first = !snap.b;
    const touched = new Set();
    const orders = { ...(snap.orders || {}) };
    const pos = Object.fromEntries(b.positions.map((p) => [p.symbol, p.qty]));
    const ex = Object.fromEntries(b.exits.map((x) => [x.symbol, { s: x.status, p: x.paused ? 1 : 0, e: x.error ? 1 : 0 }]));
    for (const o of b.orders) {
      const prev = orders[o.id];
      orders[o.id] = o.status;
      if (first || prev === o.status) continue;
      touched.add(o.symbol);
      const tone = orderTone(o.status);
      logEvent({
        kind: tone === 'up' ? 'ok' : tone === 'down' ? 'warn' : 'info',
        cat: 'order',
        sym: o.symbol,
        title: `أمر ${sideAr(o.side)} ${o.symbol}: ${orderStatus(o.status)}`,
        text: `${sharesN(o.qty)} · ${orderType(o.type)}${ok(o.limit) ? ` · حد ${price(o.limit)}` : ''}${prev == null ? '' : ` (كان: ${orderStatus(prev)})`}`,
      });
    }
    if (!first) {
      for (const [sym, qty] of Object.entries(pos)) {
        if (snap.pos?.[sym] != null || touched.has(sym)) continue;
        const p = b.positions.find((x) => x.symbol === sym);
        logEvent({ kind: 'info', cat: 'order', sym, title: `فُتح مركز ${sym}`, text: `${sharesN(qty)} بمتوسط ${price(p.avgPrice)}` });
      }
      for (const sym of Object.keys(snap.pos || {})) {
        if (pos[sym] != null || touched.has(sym)) continue;
        logEvent({ kind: 'info', cat: 'order', sym, title: `أُغلق مركز ${sym}`, text: 'لم يعد في حسابك.' });
      }
      for (const x of b.exits) {
        const prev = snap.ex?.[x.symbol];
        const cur = ex[x.symbol];
        if (!prev) {
          logEvent({ kind: 'info', cat: 'order', sym: x.symbol, title: `خروج تلقائي يراقب ${x.symbol}`, text: `وقف ${price(x.stop)} · هدف ${price(x.target)}` });
          continue;
        }
        if (prev.s !== cur.s && /sent/.test(cur.s)) {
          const isStop = /^stop/.test(cur.s);
          logEvent({ kind: isStop ? 'warn' : 'ok', cat: 'order', sym: x.symbol, title: `خروج تلقائي: ${x.symbol}`, text: exitStatus(x) });
        }
        if (!prev.p && cur.p) logEvent({ kind: 'warn', cat: 'data', sym: x.symbol, title: `الخروج التلقائي متوقف مؤقتًا: ${x.symbol}`, text: 'البيانات ليست لحظية وموحّدة — أدِر المركز من تطبيق الوسيط.' });
        if (prev.p && !cur.p) logEvent({ kind: 'ok', cat: 'data', sym: x.symbol, title: `استؤنف الخروج التلقائي: ${x.symbol}`, text: 'عادت البيانات لحظية.' });
        if (!prev.e && cur.e) logEvent({ kind: 'warn', cat: 'order', sym: x.symbol, title: `تعذّر إرسال الخروج التلقائي: ${x.symbol}`, text: String(x.error).slice(0, 160) });
      }
      for (const sym of Object.keys(snap.ex || {})) {
        if (!ex[sym]) logEvent({ kind: 'info', cat: 'order', sym, title: `توقف الخروج التلقائي لـ ${sym}`, text: 'أُزيل من قائمة المراقبة.' });
      }
    }
    const keys = Object.keys(orders);
    for (const k of keys.slice(0, Math.max(0, keys.length - 200))) delete orders[k];
    Object.assign(snap, { b: true, orders, pos, ex });
    writeSnap(snap);
    flushLog();
  }

  function recentAlerts(n) {
    return LOG.slice(0, n).map((e) => ({
      id: `log:${e.id}`,
      kind: e.kind === 'ok' || e.kind === 'warn' ? e.kind : 'info',
      title: e.title,
      html: `${esc(e.text || '')}${e.text ? ' · ' : ''}<span class="num">${when(e.at)}</span>`,
    }));
  }

  // ================================================================== watchlist pins (this browser)
  const isPinned = (sym) => PINS.some((p) => p.sym === sym);
  const lastOf = (r) => ({ px: r.price, chg: r.changePct, at: Date.now(), cleared: r.gate.cleared, total: r.gate.total });
  function togglePin(sym) {
    PINS = readJSON(LS.pins, []);
    const i = PINS.findIndex((p) => p.sym === sym);
    if (i >= 0) {
      PINS.splice(i, 1);
      ctx.toast(`أُزيل ${sym} من قائمتك`);
    } else {
      const r = rowOf(sym);
      PINS.push({ sym, at: Date.now(), px: r?.price ?? null, name: r?.name || '', demo: isDemoData(), last: r ? lastOf(r) : null });
      ctx.toast(`أُضيف ${sym} إلى قائمتك`);
    }
    writeJSON(LS.pins, PINS);
    VIEWS.watchlist.update();
  }
  function refreshPins() {
    if (!PINS.length) return;
    let changed = false;
    for (const p of PINS) {
      const r = rowOf(p.sym);
      if (!r) continue;
      p.last = lastOf(r);
      p.name ||= r.name || '';
      changed = true;
    }
    if (changed) writeJSON(LS.pins, PINS);
  }

  // ================================================================== news (watchlist details)
  async function loadNews(sym) {
    const c = S.news.get(sym);
    if (c && (c.busy || Date.now() - c.at < 5 * MIN)) return;
    S.news.set(sym, { busy: true, at: Date.now(), items: c?.items || null, err: '' });
    try {
      S.news.set(sym, { busy: false, at: Date.now(), items: await api(`/api/news?symbol=${encodeURIComponent(sym)}`), err: '' });
    } catch (e) {
      S.news.set(sym, { busy: false, at: 0, items: null, err: e.message });
    }
    if (S.view === 'watchlist') VIEWS.watchlist.update();
  }
  function newsHtml(sym) {
    const n = S.news.get(sym);
    if (!n || (n.busy && !n.items)) return '<p class="muted">جارٍ تحميل الأخبار…</p>';
    if (n.err) return `<p class="muted">تعذّر تحميل الأخبار: ${esc(n.err)}</p>`;
    if (!n.items.length) return '<p class="muted">لا توجد أخبار حديثة لهذا السهم.</p>';
    const demo = isDemoData() ? '<p class="s-tag-line"><span class="chip c-sample">أخبار محاكاة · ليست أخبارًا حقيقية</span></p>' : '';
    return `${demo}<ul class="s-news">${n.items
      .slice(0, 6)
      .map((x) => {
        const t = /^https?:\/\//.test(x.url || '') ? `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer" dir="auto">${esc(x.title)}</a>` : `<span dir="auto">${esc(x.title)}</span>`;
        return `<li>${t}<small>${esc(x.publisher || '')}${x.at ? ` · <span class="num">${esc(when(x.at))}</span>` : ''}</small></li>`;
      })
      .join('')}</ul>`;
  }

  // ================================================================== shared fragments
  function scanNotice(el) {
    if (!el) return;
    const d = dataInfo();
    let html = '';
    let kind = 'info';
    if (S.scanErr && !S.scan) {
      html = `تعذّر تحميل نتائج الماسح: ${esc(S.scanErr)} <button class="link-btn" data-act="retry">إعادة المحاولة</button>`;
      kind = 'error';
    } else if (d.kind === 'sim') {
      html = 'وضع المحاكاة: الأسهم والأسعار هنا من مصدر Demo لتجربة الواجهة فقط — ليست بيانات سوق ولا أسهمًا حقيقية.';
    } else if (d.kind === 'warn' || d.kind === 'bad') {
      html = `${esc(d.text)} لن يصبح أي سهم «جاهزًا للمراجعة» حتى تعود البيانات لحظية وموحّدة.`;
      kind = 'error';
    } else if (S.scanErr) {
      html = `آخر تحديث فشل (${esc(S.scanErr)}) — المعروض من التحديث السابق.`;
      kind = 'error';
    }
    el.hidden = !html;
    el.className = kind === 'info' ? 'notice is-info' : 'notice';
    el.innerHTML = html;
  }
  function scanFoot() {
    if (!S.scan) return '';
    const demo = isDemoData() ? ' (ساعة المحاكاة)' : '';
    return `آخر تحديث للماسح <span class="num">${esc(S.scan.timeET)}</span> بتوقيت نيويورك${demo} · ${SESSION_AR[S.scan.session] || S.scan.session} · يتحدّث كل ${num(scanEvery() / 1000)} ثانية`;
  }
  const loading = (what) => `<div class="s-empty">جارٍ تحميل ${what}…</div>`;

  // ================================================================== views
  const VIEWS = {};

  // ---------------------------------------------------------------- الرئيسية
  VIEWS.home = {
    mount: () => `<div class="sec sec-home">
      <div class="s-strip" id="hStrip"></div>
      <div class="notice" id="hNote" hidden></div>
      <section class="s-kpis" id="hKpis"></section>
      <section class="s-grid">
        <article class="card">${cardH(ICON.bolt, 'أقوى أسهم الزخم الآن', '<a class="more" href="#/watchlist">قائمة المتابعة</a>')}<div id="hTop">${loading('الماسح')}</div><p class="s-foot" id="hTopFoot"></p></article>
        <article class="card">${cardH(ICON.bell, 'آخر التنبيهات', '<a class="more" href="#/alerts">كل التنبيهات</a>')}<div id="hAlerts"></div></article>
      </section>
      <section class="s-grid">
        <article class="card">${cardH(ICON.case, 'مراكزك المفتوحة', '<a class="more" href="#/paper">التداول التجريبي</a>')}<div id="hPos">${loading('الحساب')}</div></article>
        <article class="card">${cardH(ICON.shield, 'قبل أن تشتري', '<a class="more" href="#/risk">إدارة المخاطر</a>')}<div id="hRules"></div></article>
      </section>
    </div>`,
    update() {
      const scan = S.scan;
      const b = S.broker;
      const d = dataInfo();
      const bi = brokerInfo();
      const s = settings();
      // status strip
      const pill = (tone, label, value, title = '') => `<span class="s-pill ${tone}" title="${esc(title)}"><i></i><span>${label}</span><b>${value}</b></span>`;
      $('#hStrip').innerHTML = [
        pill({ ok: 'ok', sim: 'warn', warn: 'warn' }[d.kind] || 'bad', 'البيانات', esc(d.kind === 'ok' ? `لحظية · ${d.src}` : d.label), d.text),
        scan ? pill(scan.session === 'closed' ? 'mute' : 'ok', 'الجلسة', `${SESSION_AR[scan.session] || scan.session} · <span class="num">${esc(scan.timeET)}</span>${isDemoData() ? ' (محاكاة)' : ''}`) : '',
        pill(bi.kind === 'ok' ? 'ok' : bi.kind === 'sim' ? 'warn' : 'bad', 'الوسيط', esc(bi.label)),
        pill(d.kind === 'ok' || d.kind === 'sim' ? 'ok' : 'bad', 'الشراء', d.kind === 'ok' || d.kind === 'sim' ? 'من الماسح بعد 7/7' : 'مقفل — البيانات'),
        s ? pill(s.autoExits ? 'ok' : 'mute', 'الخروج التلقائي', s.autoExits ? 'مفعّل' : 'متوقف') : '',
      ].join('');
      const note = $('#hNote');
      const errs = [S.scanErr && !scan ? `الماسح: ${S.scanErr}` : '', S.brokerErr && !b ? `الوسيط: ${S.brokerErr}` : ''].filter(Boolean);
      note.hidden = !errs.length;
      note.innerHTML = errs.length ? `تعذّر التحميل — ${esc(errs.join(' · '))} <button class="link-btn" data-act="retry">إعادة المحاولة</button>` : '';

      // KPIs
      const posPl = b ? b.positions.reduce((a, p) => a + (p.unrealizedPl || 0), 0) : null;
      const today = et(Date.now()).ymd;
      const ordersToday = b ? b.orders.filter((o) => Number.isFinite(tms(o.at)) && et(tms(o.at)).ymd === today) : [];
      $('#hKpis').innerHTML = [
        kpi('green', ICON.ready, 'جاهز للمراجعة', scan ? num(scan.qualified.length) : '—', 'اجتاز الفحوص السبعة'),
        kpi('blue', ICON.eye, 'قيد المتابعة', scan ? num(scan.watchlist.length) : '—', scan ? `من ${stocksN(scan.scanned)} مُسحت` : ''),
        kpi('violet', ICON.wallet, 'رصيد الحساب', b ? money(b.account.equity, 0) : '—', b ? `قوة شرائية <span class="num">${money(b.account.buyingPower, 0)}</span>` : esc(S.brokerErr || '')),
        kpi('cyan', ICON.case, 'المراكز المفتوحة', b ? num(b.positions.length) : '—', b && b.positions.length ? `غير محقق <span class="num ${cls(posPl)}">${money(posPl, 2, true)}</span>` : 'لا مراكز'),
        kpi('amber', ICON.list, 'أوامر اليوم', b ? num(ordersToday.length) : '—', b ? `منها ${num(ordersToday.filter((o) => o.status === 'filled').length)} منفّذ` : ''),
      ].join('');

      // strongest momentum now
      if (scan) {
        const list = [...scan.qualified, ...scan.watchlist.filter((r) => !r.gate.excluded)].slice(0, 6);
        $('#hTop').innerHTML = list.length
          ? `<div class="table-box scroll"><table class="tbl s-tbl"><thead><tr><th class="sym">الرمز</th><th>السعر</th><th>التغير</th><th class="hide-sm">RVOL</th><th>البوابة</th><th>الحالة</th></tr></thead><tbody>${list
              .map(
                (r) => `<tr>
              <td class="sym"><a class="symcell" href="#/charts?symbol=${esc(r.symbol)}" title="افتح الرسم">${logo(r.symbol)}<span class="s">${esc(r.symbol)}</span></a></td>
              <td class="num">${price(r.price)}</td><td class="num ${cls(r.changePct)}">${pct(r.changePct)}</td>
              <td class="num hide-sm">${ok(r.rvol) ? num(r.rvol, 2) : '—'}</td><td>${gateCell(r.gate)}</td><td>${stateBadge(r)}</td></tr>`,
              )
              .join('')}</tbody></table></div>`
          : empty(scan.session === 'closed' ? 'السوق مغلق — ما قبل الافتتاح يبدأ 04:00 بتوقيت نيويورك.' : 'لا يوجد سهم يطابق فلاتر الماسح الآن.');
        $('#hTopFoot').innerHTML = `${scanFoot()} · <a class="more" href="/">افتح الماسح للشراء</a>`;
      } else if (S.scanErr) $('#hTop').innerHTML = empty(`تعذّر تحميل الماسح: ${S.scanErr}`);

      // latest alerts
      $('#hAlerts').innerHTML = LOG.length ? `<div class="alog compact">${LOG.slice(0, 5).map(logItem).join('')}</div>` : empty('لا توجد تنبيهات بعد — ستظهر هنا عند تغيّر الماسح أو الأوامر أو جودة البيانات.');

      // positions
      if (b) {
        $('#hPos').innerHTML = b.positions.length
          ? `<div class="table-box scroll"><table class="tbl s-tbl"><thead><tr><th class="sym">الرمز</th><th>الكمية</th><th>المتوسط</th><th>الأخير</th><th>غير محقق</th></tr></thead><tbody>${b.positions
              .map(
                (p) => `<tr><td class="sym"><span class="symcell">${logo(p.symbol)}<span class="s">${esc(p.symbol)}</span></span></td><td class="num">${ctx.qtyFmt(p.qty)}</td><td class="num">${price(p.avgPrice)}</td><td class="num">${price(p.lastPrice)}</td><td class="num ${cls(p.unrealizedPl)}">${money(p.unrealizedPl, 2, true)}</td></tr>`,
              )
              .join('')}</tbody></table></div>`
          : empty('لا توجد مراكز مفتوحة.');
      } else if (S.brokerErr) $('#hPos').innerHTML = empty(`تعذّر قراءة الحساب: ${S.brokerErr}`);

      // before you buy
      const buyOpen = d.kind === 'ok' || d.kind === 'sim';
      $('#hRules').innerHTML = `<ul class="s-checks">
        <li class="${buyOpen ? 'ok' : 'bad'}"><span class="ci">${buyOpen ? '✓' : '✗'}</span><div><b>${buyOpen ? 'الشراء متاح من الماسح فقط' : 'الشراء مقفل الآن'}</b><small>${buyOpen ? 'بعد اجتياز الفحوص السبعة كلها، وبتأكيد التذكرة.' : esc(d.text)}</small></div></li>
        <li><span class="ci">$</span><div><b>المخاطرة لكل صفقة <span class="num">${s ? money(s.riskPerTrade, 0) : '—'}</span></b><small>أقصى قيمة للمركز <span class="num">${s ? money(s.maxPositionValue, 0) : '—'}</span></small></div></li>
        <li><span class="ci">R</span><div><b>أدنى عائد إلى مخاطرة <span class="num">${s ? `${num(s.minRR, 1)}×` : '—'}</span></b><small>يُحسب من دخولك ووقفك وهدفك في الماسح.</small></div></li>
      </ul>
      <div class="s-actions">${btnLink('/', 'افتح الماسح', ICON.scan)}${btnLink('#/risk', 'حدود المخاطرة', ICON.shield)}</div>`;
    },
  };

  // ---------------------------------------------------------------- قائمة المتابعة
  const wlHead = (pinned) =>
    `<thead><tr><th class="pin-col"><span class="sr">متابعة</span></th><th class="sym">الرمز</th><th>السعر</th><th>التغير</th><th class="hide-sm">حجم ما قبل الافتتاح</th><th class="hide-sm">RVOL</th><th class="hide-sm">السبريد</th><th class="hide-sm">عن VWAP</th><th>بوابة الدخول</th><th>الحالة</th>${pinned ? '<th class="hide-sm">منذ الإضافة</th>' : ''}<th></th></tr></thead>`;
  function wlRow(r, pin) {
    const sym = r?.symbol || pin.sym;
    const pinned = isPinned(sym);
    const openRow = S.open.has(sym);
    const cols = pin ? 12 : 11;
    const star = `<button type="button" class="pin-btn${pinned ? ' on' : ''}" data-act="pin" data-sym="${esc(sym)}" aria-pressed="${pinned}" aria-label="${pinned ? `إزالة ${esc(sym)} من قائمتي` : `أضف ${esc(sym)} إلى قائمتي`}" title="${pinned ? 'إزالة من قائمتي' : 'أضف إلى قائمتي'}">${pinned ? '★' : '☆'}</button>`;
    const name = r?.name || pin?.name || '';
    const symCell = `<td class="sym"><span class="symcell">${logo(sym)}<span class="s">${esc(sym)}<small>${esc(name)}</small></span></span></td>`;
    const actions = `<td><span class="row-actions"><button type="button" class="ghost-btn" data-act="more" data-sym="${esc(sym)}" aria-expanded="${openRow}">${openRow ? 'إخفاء' : 'تفاصيل'}</button>${r ? `<a class="ghost-btn" href="#/charts?symbol=${esc(sym)}">الرسم</a>` : ''}</span></td>`;
    if (!r) {
      const last = pin.last;
      return `<tr class="off">
        <td>${star}</td>${symCell}
        <td class="num muted">${last ? price(last.px) : '—'}</td><td class="num muted">${last ? pct(last.chg) : '—'}</td>
        <td class="hide-sm" colspan="4"><span class="muted">${last ? `آخر ظهور <span class="num">${esc(when(last.at))}</span>` : 'لم يظهر في الماسح منذ إضافته'}</span></td>
        <td>${last ? `<span class="gcell muted"><b class="num">${last.cleared}/${last.total}</b></span>` : '—'}</td><td><span class="st st-off">خارج الماسح الآن</span></td>
        ${pin ? `<td class="hide-sm num muted">${pin.px ? price(pin.px) : '—'}</td>` : ''}<td></td></tr>`;
    }
    let since = '';
    if (pin) {
      const ch = pin.px > 0 && ok(r.price) ? (r.price / pin.px - 1) * 100 : null;
      since = `<td class="hide-sm"><span class="num ${cls(ch)}">${pct(ch, 1)}</span><small class="s-sub">منذ <span class="num">${esc(when(pin.at))}</span>${pin.demo ? ' · محاكاة' : ''}</small></td>`;
    }
    const s = S.scan.settings;
    const details = openRow
      ? `<tr class="wl-more"><td colspan="${cols}"><div class="wl-detail">
          <div><h4>فحوص بوابة الدخول <span class="num">${r.gate.cleared}/${r.gate.total}</span></h4><ul class="s-gate">${r.gate.checks
            .map((c) => {
              const [tone, icon, label] = CHECK_STATUS[c.status] || CHECK_STATUS.pending;
              return `<li class="${tone}"><span class="ci" aria-hidden="true">${icon}</span><div><b>${esc(checkLabel(c.id, s))}</b><small>${label} · ${esc(checkDetail(c, r, s))}</small></div></li>`;
            })
            .join('')}</ul>
            <p class="s-why">${r.gate.qualified ? 'اجتاز الفحوص كلها — «جاهز للمراجعة» ليست إشارة شراء: راجع الحركة بنفسك ثم اشترِ من الماسح.' : esc(gateWhy(r.gate))}</p>
            ${r.plan && (r.plan.entry || r.plan.stop || r.plan.target) ? `<p class="s-plan">خطتك: دخول <span class="num">${price(r.plan.entry)}</span> · وقف <span class="num">${price(r.plan.stop)}</span> · هدف <span class="num">${price(r.plan.target)}</span></p>` : ''}
            <div class="s-actions">${btnLink('/', 'افتح الماسح لهذا السهم', ICON.scan)}</div>
          </div>
          <div><h4>آخر الأخبار</h4>${newsHtml(sym)}</div>
        </div></td></tr>`
      : '';
    return `<tr class="${r.gate.qualified ? 'is-ready' : ''}">
      <td>${star}</td>${symCell}
      <td class="num">${price(r.price)}</td><td class="num ${cls(r.changePct)}">${pct(r.changePct)}</td>
      <td class="num hide-sm">${vol(r.pmVol)}</td><td class="num hide-sm">${ok(r.rvol) ? num(r.rvol, 2) : '—'}</td>
      <td class="num hide-sm">${ok(r.spreadPct) ? `${num(r.spreadPct, 2)}%` : '—'}</td><td class="num hide-sm ${cls(r.distVwapPct)}">${pct(r.distVwapPct)}</td>
      <td>${gateCell(r.gate)}</td><td>${stateBadge(r)}</td>${since}${actions}</tr>${details}`;
  }
  VIEWS.watchlist = {
    mount: () => `<div class="sec sec-watch">
      <div class="notice" id="wNote" hidden></div>
      <article class="card">${cardH(ICON.star, 'قائمتي <small id="wPinCount"></small>', '<span class="muted s-ml">محفوظة في هذا المتصفح</span>')}<div id="wPins"></div></article>
      <article class="card">
        <header class="card-h wrap"><span class="h-icon">${ICON.scan}</span><h2>مرشّحو الماسح الآن <small id="wCount"></small></h2>
          <div class="toolbar">
            <input type="search" id="wSearch" placeholder="ابحث بالرمز" aria-label="ابحث برمز السهم" dir="ltr" value="${esc(S.wl.q)}" />
            <div class="seg" role="group" aria-label="تصفية حسب الحالة">${[
              ['all', 'الكل'],
              ['ready', 'جاهز'],
              ['wait', 'انتظار'],
              ['excl', 'مستبعد'],
            ]
              .map(([v, l]) => `<button type="button" data-act="wl-filter" data-v="${v}" class="${S.wl.f === v ? 'on' : ''}" aria-pressed="${S.wl.f === v}">${l}</button>`)
              .join('')}</div>
          </div>
        </header>
        <div id="wRows">${loading('الماسح')}</div>
        <p class="s-foot" id="wFoot"></p>
      </article>
    </div>`,
    update() {
      scanNotice($('#wNote'));
      const scan = S.scan;
      // my list
      PINS = readJSON(LS.pins, PINS);
      $('#wPinCount').textContent = PINS.length ? `(${PINS.length})` : '';
      $('#wPins').innerHTML = PINS.length
        ? `<div class="table-box scroll"><table class="tbl s-tbl wl">${wlHead(true)}<tbody>${PINS.map((p) => wlRow(scan ? rowOf(p.sym) : null, p)).join('')}</tbody></table></div>`
        : empty('لم تضف أسهمًا بعد — اضغط ☆ بجانب أي سهم في «مرشّحو الماسح الآن» لمتابعته هنا.');
      if (!scan) {
        if (S.scanErr) $('#wRows').innerHTML = empty(`تعذّر تحميل الماسح: ${S.scanErr}`);
        return;
      }
      // scanner candidates
      const all = rows();
      const q = S.wl.q.trim().toUpperCase();
      const list = all.filter((r) => (!q || r.symbol.includes(q)) && (S.wl.f === 'all' || stateOf(r)[0] === S.wl.f || (S.wl.f === 'wait' && stateOf(r)[0] === 'lock')));
      $('#wCount').textContent = `(${list.length}${list.length !== all.length ? ` من ${all.length}` : ''})`;
      $('#wRows').innerHTML = list.length
        ? `<div class="table-box scroll"><table class="tbl s-tbl wl">${wlHead(false)}<tbody>${list.map((r) => wlRow(r, null)).join('')}</tbody></table></div>`
        : empty(all.length ? 'لا يوجد سهم يطابق البحث أو التصفية.' : scan.session === 'closed' ? 'السوق مغلق — ما قبل الافتتاح يبدأ 04:00 بتوقيت نيويورك.' : 'لا يوجد سهم يطابق فلاتر الماسح الآن.');
      $('#wFoot').innerHTML = `${scanFoot()}<br>الشراء من الماسح فقط بعد اجتياز الفحوص السبعة · <a class="more" href="/">افتح الماسح</a>`;
    },
  };

  // ---------------------------------------------------------------- تحليل الرسوم
  function chartSymbols() {
    const list = rows().map((r) => r.symbol);
    for (const p of PINS) if (!list.includes(p.sym) && p.sym === S.chart.sym) list.push(p.sym);
    return list;
  }
  function pickChartSymbol(q) {
    const want = String(q?.get('symbol') || '').toUpperCase();
    if (/^[A-Z][A-Z0-9.]{0,9}$/.test(want)) return want;
    if (S.chart.sym) return S.chart.sym;
    return S.scan?.qualified[0]?.symbol || rows()[0]?.symbol || null;
  }
  function saveChartPrefs() {
    writeJSON(LS.chart, { sym: S.chart.sym, tf: S.chart.tf, range: S.chart.range });
  }
  async function loadBars() {
    clearTimeout(S.timers.chart);
    const sym = S.chart.sym;
    if (S.view !== 'charts') return;
    if (sym) {
      const seq = ++S.chart.seq;
      S.chart.busy = true;
      VIEWS.charts.update('busy');
      try {
        const data = await api(`/api/bars?symbol=${encodeURIComponent(sym)}`);
        if (seq !== S.chart.seq) return;
        S.chart.data = data;
        S.chart.err = '';
      } catch (e) {
        if (seq !== S.chart.seq) return;
        S.chart.data = null;
        S.chart.err = /not on the scanner/.test(e.message) ? `${sym} ليس في نتائج الماسح الآن — الرسم متاح للأسهم التي يعرضها الماسح.` : `تعذّر تحميل الشموع: ${e.message}`;
      } finally {
        if (seq === S.chart.seq) S.chart.busy = false;
      }
      if (S.view === 'charts') VIEWS.charts.update('bars');
    }
    if (S.view === 'charts') S.timers.chart = setTimeout(loadBars, document.hidden ? 120_000 : 30_000);
  }
  function aggregate(bars, n, base, now) {
    const step = n * MIN;
    const out = [];
    let cur = null;
    for (const b of bars) {
      const k = Math.floor((b.t - base) / step);
      if (!cur || cur.k !== k) {
        if (cur) out.push(cur);
        cur = { k, t: base + k * step, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, vw: b.vw };
      } else {
        cur.h = Math.max(cur.h, b.h);
        cur.l = Math.min(cur.l, b.l);
        cur.c = b.c;
        cur.v += b.v;
        if (b.vw != null) cur.vw = b.vw;
      }
    }
    if (cur) out.push(cur);
    for (const b of out) b.forming = b.t + step > now;
    return out;
  }
  function drawIntraday() {
    const el = $('#ncChart');
    if (!el) return;
    const d = S.chart.data;
    if (!d) return;
    const W = el.clientWidth;
    const H = el.clientHeight;
    if (W < 120 || H < 120) return;
    const tfMin = S.chart.tf === '5m' ? 5 : 1;
    const tfMs = tfMin * MIN;
    let bars = d.bars.map((b, i) => ({ ...b, vw: d.vwap[i] }));
    if (tfMin > 1) bars = aggregate(bars, tfMin, d.pmStart, d.now);
    if (!bars.length) {
      el.innerHTML = empty(d.session === 'closed' ? 'لا توجد شموع لليوم — السوق مغلق.' : 'لا توجد شموع لهذا السهم اليوم بعد.');
      return;
    }
    const lastT = bars.at(-1).t;
    const t0 = S.chart.range === '2h' ? Math.max(d.pmStart, lastT + tfMs - 2 * 3_600_000) : Math.max(d.pmStart, bars[0].t);
    const vis = bars.filter((b) => b.t >= t0 - tfMs + 1);
    const t1 = Math.max(lastT + tfMs, t0 + 20 * tfMs);
    const row = rowOf(S.chart.sym);
    let lo = Infinity;
    let hi = -Infinity;
    for (const b of vis) {
      lo = Math.min(lo, b.l, b.vw ?? Infinity);
      hi = Math.max(hi, b.h, b.vw ?? -Infinity);
    }
    const lastC = vis.at(-1).c;
    const levels = [];
    // A level is drawn when it is already inside the visible prices, or close to the last price (it then only widens the scale a little).
    const addLevel = (v, label, k) => {
      if (ok(v) && v > 0 && ((v >= lo && v <= hi) || Math.abs(v / lastC - 1) < 0.15)) levels.push({ v, label, k });
    };
    if (row) {
      addLevel(row.priorPmHigh, 'اختراق', 'brk');
      if (ok(row.pmHigh) && Math.abs(row.pmHigh - (row.priorPmHigh ?? 0)) > row.pmHigh * 0.0005) addLevel(row.pmHigh, 'قمة PM', 'high');
      if (row.plan) {
        addLevel(row.plan.entry, 'دخول', 'entry');
        addLevel(row.plan.stop, 'وقف', 'stop');
        addLevel(row.plan.target, 'هدف', 'target');
      }
    }
    for (const l of levels) {
      lo = Math.min(lo, l.v);
      hi = Math.max(hi, l.v);
    }
    const padV = (hi - lo) * 0.06 || hi * 0.01 || 1;
    lo -= padV;
    hi += padV;
    const { niceStep, glowFilter } = ctx.chart;
    const step = niceStep((hi - lo) / 5);
    const pad = { l: 56, r: 66, t: 22, b: 26 };
    const pw = W - pad.l - pad.r;
    const ph = H - pad.t - pad.b;
    const volH = Math.round(ph * 0.17);
    const priceH = ph - volH - 8;
    const X = (t) => pad.l + ((t - t0) / (t1 - t0)) * pw;
    const Y = (v) => pad.t + ((hi - v) / (hi - lo)) * priceH;
    const fp = (v) => price(v);
    let out = '';
    // sessions
    const shade = (a, b, label) => {
      const xa = Math.max(pad.l, X(a));
      const xb = Math.min(pad.l + pw, X(b));
      if (xb - xa < 2) return;
      out += `<rect class="sess" x="${xa.toFixed(1)}" y="${pad.t}" width="${(xb - xa).toFixed(1)}" height="${ph}"/>`;
      if (xb - xa > 90) out += `<text class="sess-t" x="${((xa + xb) / 2).toFixed(1)}" y="${pad.t - 7}" text-anchor="middle" direction="rtl">${label}</text>`;
    };
    shade(d.pmStart, d.open, 'ما قبل الافتتاح');
    shade(d.close, d.ahEnd, 'ما بعد الإغلاق');
    if (X(d.open) > pad.l + 2 && X(d.open) < pad.l + pw - 2) {
      out += `<line class="open-l" x1="${X(d.open).toFixed(1)}" x2="${X(d.open).toFixed(1)}" y1="${pad.t}" y2="${pad.t + ph}"/>`;
      if (X(d.close) - X(d.open) > 90 || X(d.open) < pad.l + pw - 90) out += `<text class="sess-t" x="${(X(d.open) + 6).toFixed(1)}" y="${pad.t - 7}" text-anchor="end" direction="rtl">الافتتاح 09:30</text>`;
    }
    // grid + y labels
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) {
      const y = Y(v).toFixed(1);
      out += `<line class="g" x1="${pad.l}" x2="${pad.l + pw}" y1="${y}" y2="${y}"/><text class="yl" x="${pad.l - 8}" y="${y}" dy="4" text-anchor="end">${fp(v)}</text>`;
    }
    // x labels (ET)
    const span = (t1 - t0) / MIN;
    const every = [15, 30, 60, 120, 180].find((m) => (pw / span) * m >= 70) || 240;
    const first = Math.ceil(t0 / (every * MIN)) * every * MIN;
    for (let t = first; t <= t1; t += every * MIN) {
      const x = X(t);
      if (x < pad.l + 16 || x > pad.l + pw - 16) continue;
      out += `<text class="xl" x="${x.toFixed(1)}" y="${H - 7}" text-anchor="middle">${et(t).hm}</text>`;
    }
    // volume
    const vmax = Math.max(1, ...vis.map((b) => b.v));
    const cw = Math.max(1.2, Math.min(14, (tfMs / (t1 - t0)) * pw * 0.68));
    const vBase = pad.t + ph;
    for (const b of vis) {
      const x = X(b.t + tfMs / 2);
      const h = Math.max(0.5, (b.v / vmax) * volH);
      out += `<rect class="vb ${b.c >= b.o ? 'u' : 'd'}" x="${(x - cw / 2).toFixed(1)}" y="${(vBase - h).toFixed(1)}" width="${cw.toFixed(1)}" height="${h.toFixed(1)}"/>`;
    }
    // levels — labels are pushed apart (top to bottom) so close levels stay readable
    const lab = levels.map((l) => ({ ...l, y: Y(l.v), ty: Y(l.v) - 5 })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < lab.length; i++) lab[i].ty = Math.max(lab[i].ty, lab[i - 1].ty + 14);
    for (const l of lab) {
      const y = l.y.toFixed(1);
      out += `<line class="lv lv-${l.k}" x1="${pad.l}" x2="${pad.l + pw}" y1="${y}" y2="${y}"/><text class="lv-t lv-${l.k}" x="${pad.l + 6}" y="${l.ty.toFixed(1)}" text-anchor="end" direction="rtl">${l.label} ${fp(l.v)}</text>`;
    }
    // candles
    for (const b of vis) {
      const x = X(b.t + tfMs / 2);
      const up = b.c >= b.o;
      const yo = Y(b.o);
      const yc = Y(b.c);
      const top = Math.min(yo, yc);
      const hh = Math.max(1, Math.abs(yc - yo));
      out += `<g class="cd ${up ? 'u' : 'd'}${b.forming ? ' forming' : ''}"><line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${Y(b.h).toFixed(1)}" y2="${Y(b.l).toFixed(1)}"/>${cw >= 2.5 ? `<rect x="${(x - cw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${cw.toFixed(1)}" height="${hh.toFixed(1)}" rx="${cw > 6 ? 1 : 0}"/>` : ''}</g>`;
    }
    // VWAP
    const vw = vis.filter((b) => b.vw != null).map((b) => `${X(b.t + tfMs / 2).toFixed(1)},${Y(b.vw).toFixed(1)}`);
    if (vw.length > 1) out += `<polyline class="vwap" points="${vw.join(' ')}" filter="url(#ncGl)"/>`;
    // last price
    const last = vis.at(-1);
    const ly = Y(last.c);
    const up = last.c >= (vis[0]?.o ?? last.c);
    out += `<line class="last-l" x1="${pad.l}" x2="${pad.l + pw}" y1="${ly.toFixed(1)}" y2="${ly.toFixed(1)}"/>`;
    out += `<g transform="translate(${(pad.l + pw + 4).toFixed(1)},${ly.toFixed(1)})"><rect y="-11" width="${pad.r - 6}" height="22" rx="6" class="last-b ${up ? 'u' : 'd'}"/><text class="last-t" x="${((pad.r - 6) / 2).toFixed(1)}" y="4.5" text-anchor="middle">${fp(last.c)}</text></g>`;
    out += `<line class="guide" x1="0" x2="0" y1="${pad.t}" y2="${pad.t + ph}" opacity="0"/>`;
    el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`شموع ${S.chart.sym} ${tfMin === 1 ? 'دقيقة' : '5 دقائق'} مع VWAP`)}"><defs>${glowFilter('ncGl', W, H, 1.6)}</defs>${out}</svg>`;
    const svg = el.firstElementChild;
    const guide = svg.querySelector('.guide');
    svg.addEventListener('pointermove', (e) => {
      const box = svg.getBoundingClientRect();
      const t = t0 + ((e.clientX - box.left - pad.l) / pw) * (t1 - t0);
      let best = null;
      for (const b of vis) if (!best || Math.abs(b.t + tfMs / 2 - t) < Math.abs(best.t + tfMs / 2 - t)) best = b;
      if (!best) return;
      const x = X(best.t + tfMs / 2).toFixed(1);
      guide.setAttribute('x1', x);
      guide.setAttribute('x2', x);
      guide.setAttribute('opacity', '1');
      ctx.showTip(
        `<b><span class="num">${et(best.t).hm}</span> بتوقيت نيويورك${best.forming ? ' · قيد التكوّن' : ''}</b><br>فتح <span class="num">${fp(best.o)}</span> · أعلى <span class="num">${fp(best.h)}</span><br>أدنى <span class="num">${fp(best.l)}</span> · إغلاق <span class="num ${best.c >= best.o ? 'up' : 'down'}">${fp(best.c)}</span><br>الحجم <span class="num">${vol(best.v)}</span>${best.vw != null ? ` · VWAP <span class="num">${fp(best.vw)}</span>` : ''}`,
        e.clientX,
        e.clientY,
      );
    });
    svg.addEventListener('pointerleave', () => {
      guide.setAttribute('opacity', '0');
      ctx.hideTip();
    });
  }
  VIEWS.charts = {
    mount: () => `<div class="sec sec-charts">
      <div class="notice" id="cNote" hidden></div>
      <div class="card nc-bar">
        <label class="mini-select"><select id="cSym" aria-label="السهم"></select></label>
        <div class="seg" role="group" aria-label="الإطار الزمني">${[
          ['1m', 'دقيقة'],
          ['5m', '5 دقائق'],
        ]
          .map(([v, l]) => `<button type="button" data-act="c-tf" data-v="${v}" class="${S.chart.tf === v ? 'on' : ''}" aria-pressed="${S.chart.tf === v}">${l}</button>`)
          .join('')}</div>
        <div class="seg" role="group" aria-label="المدى الزمني">${[
          ['2h', 'آخر ساعتين'],
          ['day', 'اليوم كاملًا'],
        ]
          .map(([v, l]) => `<button type="button" data-act="c-range" data-v="${v}" class="${S.chart.range === v ? 'on' : ''}" aria-pressed="${S.chart.range === v}">${l}</button>`)
          .join('')}</div>
        <button type="button" class="ghost-btn" data-act="c-refresh">${ICON.refresh}تحديث</button>
        <span class="muted s-ml" id="cUpd"></span>
      </div>
      <section class="s-grid">
        <article class="card">
          <header class="card-h wrap"><h2 id="cTitle">—</h2><ul class="legend inline nc-legend">
            <li><i class="sw" style="background:#2ee57c"></i>صاعدة</li><li><i class="sw" style="background:#ff4d63"></i>هابطة</li><li><i class="sw" style="background:#ffb020"></i>VWAP ما قبل الافتتاح</li><li><i class="sw dash" style="border-color:#59b2ff"></i>اختراق = القمة السابقة</li>
          </ul></header>
          <div class="chart nc" id="ncChart">${loading('الشموع')}</div>
          <p class="s-foot" id="cFoot"></p>
        </article>
        <article class="card metrics">${cardH(ICON.target, 'مستويات السهم الآن')}<div id="cLevels"></div></article>
      </section>
    </div>`,
    update(kind) {
      const note = $('#cNote');
      scanNotice(note);
      const syms = chartSymbols();
      const sel = $('#cSym');
      const want = S.chart.sym;
      if (kind !== 'busy') {
        const opts = (want && !syms.includes(want) ? [want, ...syms] : syms).map((s) => `<option value="${esc(s)}">${esc(s)}${rowOf(s)?.gate.qualified ? ' · جاهز' : ''}</option>`);
        sel.innerHTML = opts.length ? opts.join('') : '<option value="">لا توجد أسهم في الماسح</option>';
        sel.value = want || '';
        sel.disabled = !opts.length;
      }
      const row = rowOf(want);
      $('#cTitle').innerHTML = want ? `<span class="symcell">${logo(want)}<span class="s">${esc(want)}</span></span> <small>${esc(row?.name || '')}</small>` : 'تحليل الرسوم';
      const d = S.chart.data;
      $('#cUpd').innerHTML = S.chart.busy ? 'جارٍ التحديث…' : d ? `آخر شمعة <span class="num">${et(d.bars.at(-1)?.t ?? d.now).hm}</span> بتوقيت نيويورك${d.demo ? ' (ساعة المحاكاة)' : ''}` : '';
      if (kind !== 'busy') {
        const chartEl = $('#ncChart');
        if (!want) chartEl.innerHTML = empty(S.scan ? 'لا توجد أسهم في نتائج الماسح الآن — الرسم متاح للأسهم التي يعرضها الماسح.' : S.scanErr ? `تعذّر تحميل الماسح: ${S.scanErr}` : 'جارٍ تحميل الماسح…');
        else if (S.chart.err) chartEl.innerHTML = empty(S.chart.err);
        else if (d && d.symbol === want) drawIntraday();
        else chartEl.innerHTML = loading('الشموع');
      }
      if (d && d.symbol === want) {
        const q = d.quality || {};
        const src = ctx.DATA_LABEL[d.source] || d.source;
        $('#cFoot').innerHTML = d.demo
          ? `<span class="chip c-sample">شموع محاكاة · ليست بيانات سوق</span> من مصدر Demo.`
          : q.decisionGrade
            ? `شموع الدقيقة من ${esc(src)} — بيانات لحظية وموحّدة.`
            : `<span class="chip c-warn">شموع ${esc(ctx.QUALITY_AR[q.status] || q.label || '')} · للعرض فقط</span> من ${esc(src)} — لا تُستخدم لقرارات الدخول.`;
      } else $('#cFoot').innerHTML = '';
      // levels card
      const s = S.scan?.settings;
      if (!row) {
        $('#cLevels').innerHTML = empty(want ? `${want} ليس في نتائج الماسح الآن.` : 'اختر سهمًا من القائمة.');
        return;
      }
      const dl = (k, v, c = '') => `<div><dt>${k}</dt><dd class="${c}">${v}</dd></div>`;
      $('#cLevels').innerHTML = `<dl>
        ${dl('السعر الآن', `<span class="num">${price(row.price)}</span> <span class="num ${cls(row.changePct)}">${pct(row.changePct)}</span>`)}
        ${dl('العرض / الطلب', `<span class="num">${price(row.bid)} / ${price(row.ask)}</span>`)}
        ${dl('السبريد', ok(row.spreadPct) ? `<span class="num">${num(row.spreadPct, 2)}%</span>` : '—', ok(row.spreadPct) && s && row.spreadPct > s.maxSpreadPct ? 'down' : '')}
        ${dl('VWAP ما قبل الافتتاح', `<span class="num">${price(row.pmVwap)}</span> <span class="num ${cls(row.distVwapPct)}">${pct(row.distVwapPct)}</span>`)}
        ${dl('القمة السابقة (الاختراق)', `<span class="num">${price(row.priorPmHigh)}</span> ${row.breakout ? '<span class="up">مُخترقة</span>' : row.breakout === false ? '<span class="muted">لم تُخترق</span>' : ''}`)}
        ${dl('قمة ما قبل الافتتاح', `<span class="num">${price(row.pmHigh)}</span>`)}
        ${dl('حجم ما قبل الافتتاح', `<span class="num">${vol(row.pmVol)}</span>${ok(row.rvol) ? ` · RVOL <span class="num">${num(row.rvol, 2)}</span>` : ''}`)}
        ${dl('تسارع حجم آخر دقيقة', ok(row.volAccel) ? `<span class="num">${num(row.volAccel, 1)}×</span>` : '—')}
        ${dl('خطتك (دخول / وقف / هدف)', row.plan ? `<span class="num">${price(row.plan.entry)} / ${price(row.plan.stop)} / ${price(row.plan.target)}</span>` : '<span class="muted">لم تُحدَّد</span>')}
        ${dl('بوابة الدخول', `${gateCell(row.gate)} ${stateBadge(row)}`)}
      </dl>
      <p class="s-why">${row.gate.qualified ? 'اجتاز الفحوص كلها — ليست إشارة شراء.' : esc(gateWhy(row.gate))}</p>
      <div class="s-actions">${btnLink('/', 'افتح الماسح للشراء', ICON.scan)}${btnLink('#/watchlist', 'قائمة المتابعة', ICON.star)}</div>`;
    },
  };

  // ---------------------------------------------------------------- التنبيهات والإشعارات
  function logItem(e) {
    const icon = { ok: '✓', warn: '!', info: 'i' }[e.kind] || 'i';
    const k = e.kind === 'ok' || e.kind === 'warn' ? e.kind : 'info';
    const sym = e.sym && rowOf(e.sym) ? ` <a class="more" href="#/charts?symbol=${esc(e.sym)}">الرسم</a>` : '';
    return `<div class="notif"><span class="n-ico ${k}" aria-hidden="true">${icon}</span><div><b>${esc(e.title)}</b><p>${esc(e.text || '')}${sym}</p></div><time class="num" datetime="${new Date(e.at).toISOString()}">${esc(when(e.at))}</time></div>`;
  }
  VIEWS.alerts = {
    mount: () => `<div class="sec sec-alerts">
      <article class="card">${cardH(ICON.pulse, 'الحالة الآن')}<div class="s-now" id="aNow"></div></article>
      <article class="card">
        <header class="card-h wrap"><span class="h-icon">${ICON.bell}</span><h2>السجل <small id="aCount"></small></h2>
          <div class="toolbar">
            <div class="seg" role="group" aria-label="تصفية السجل">${[
              ['all', 'الكل'],
              ['scan', 'الماسح'],
              ['order', 'الأوامر والخروج'],
              ['data', 'جودة البيانات'],
            ]
              .map(([v, l]) => `<button type="button" data-act="a-filter" data-v="${v}" class="${S.alerts === v ? 'on' : ''}" aria-pressed="${S.alerts === v}">${l}</button>`)
              .join('')}</div>
            <button type="button" class="ghost-btn danger" data-act="a-clear">مسح السجل</button>
          </div>
        </header>
        <p class="hint">يُبنى السجل في هذا المتصفح من تحديثات الماسح والوسيط وجودة البيانات أثناء فتح Momentum Nova (كل دقيقة في الخلفية، وكل 10 ثوانٍ في الأقسام الحية)، ويحفظ آخر ${LOG_MAX} حدث. الوقت = وقت اكتشاف الحدث بتوقيت نيويورك. «جاهز للمراجعة» ليست إشارة شراء.</p>
        <div class="alog" id="aLog"></div>
      </article>
    </div>`,
    update() {
      const now = ctx.notifList().filter((n) => !String(n.id).startsWith('log:'));
      $('#aNow').innerHTML = now.length
        ? now.map((n) => `<div class="notif"><span class="n-ico ${n.kind}" aria-hidden="true">${{ ok: '✓', warn: '!', info: 'i' }[n.kind]}</span><div><b>${esc(n.title)}</b><p>${n.html ?? esc(n.text)}</p></div></div>`).join('')
        : empty('لا توجد حالة لعرضها — تأكد أن التطبيق يعمل.');
      LOG = readJSON(LS.log, LOG);
      const list = S.alerts === 'all' ? LOG : LOG.filter((e) => e.cat === S.alerts);
      $('#aCount').textContent = `(${list.length})`;
      if (!list.length) {
        $('#aLog').innerHTML = empty(LOG.length ? 'لا توجد أحداث من هذا النوع.' : 'السجل فارغ — ستُسجَّل هنا الأحداث الجديدة تلقائيًا.');
        return;
      }
      let html = '';
      let day = '';
      for (const e of list) {
        const ymd = et(e.at).ymd;
        if (ymd !== day) {
          day = ymd;
          html += `<h4 class="alog-day">${ymd === et(Date.now()).ymd ? 'اليوم · ' : ''}${dateAr(ymd)}</h4>`;
        }
        html += logItem(e);
      }
      $('#aLog').innerHTML = html;
    },
  };

  // ---------------------------------------------------------------- الاستراتيجيات
  VIEWS.strategies = {
    mount: () => `<div class="sec sec-strat">
      <article class="card s-hero">
        <div class="s-hero-t"><span class="s-hero-ico">${ICON.bolt}</span><div><h2>زخم ما قبل الافتتاح <small dir="ltr">Premarket Momentum</small> <span class="chip c-account">معتمدة · تعمل في الماسح</span></h2>
        <p>يبحث الماسح عن الأسهم الأمريكية العادية الصاعدة بقوة قبل الافتتاح، يرتّبها بتسارع حجم آخر دقيقة، ولا يسمح بالشراء إلا بعد أن يجتاز السهم فحوص الدخول السبعة كلها على بيانات لحظية — ثم أنت تقرر وتؤكد التذكرة بنفسك.</p></div></div>
        <div class="s-actions">${btnLink('/', 'افتح الماسح', ICON.scan)}${btnLink('/#settings', 'تعديل الإعدادات ⚙️ في الماسح', ICON.gear)}<a class="ghost-btn" id="stCompare" href="#">${ICON.scale}مقارنة الاستراتيجيات</a><a class="ghost-btn" id="stResults" href="#">${ICON.chart}نتائج أوامر الماسح</a></div>
      </article>
      <section class="s-grid-2">
        <article class="card">${cardH(ICON.filter, '1. من يظهر في الماسح')}<div id="stUniverse"></div></article>
        <article class="card">${cardH(ICON.list, '2. الترتيب')}<div id="stRank"></div></article>
      </section>
      <article class="card">${cardH(ICON.shield, '3. بوابة الدخول: 7 فحوص يجب أن تنجح كلها')}<div id="stGate"></div></article>
      <section class="s-grid-2">
        <article class="card">${cardH(ICON.lock, '4. قفل جودة البيانات')}<div id="stData"></div></article>
        <article class="card">${cardH(ICON.exit, '5. التنفيذ والخروج')}<div id="stExec"></div></article>
      </section>
      <article class="card">${cardH(ICON.stack, 'استراتيجيات صفحة النتائج والتقارير')}<div id="stReports"></div></article>
    </div>`,
    update() {
      const s = settings();
      const v = (x, f = (y) => y) => (s ? f(x) : '—');
      const meta = ctx.meta();
      $('#stCompare').href = ctx.reportsHash('compare');
      const canFills = !!meta?.broker?.canReadFills;
      const res = $('#stResults');
      res.href = canFills ? ctx.reportsHash('summary', { source: 'account', strategy: 'scanner' }) : ctx.reportsHash('summary');
      res.hidden = !canFills;
      $('#stUniverse').innerHTML = `<ul class="s-kv">
        <li><span>السوق</span><b>${v(s?.market, (m) => MARKET_AR[m] || m)}</b></li>
        <li><span>أدنى تغيّر عن إغلاق الأمس</span><b class="num">${v(s?.minChangePct, (x) => `+${num(x, 1)}%`)}</b></li>
        <li><span>نطاق السعر</span><b class="num">${v(s, (x) => `${money(x.minPrice, 2)} – ${money(x.maxPrice, 2)}`)}</b></li>
        <li><span>أدنى حجم ما قبل الافتتاح</span><b class="num">${v(s?.minPmVol, vol)}</b></li>
        <li><span>أدنى RVOL (حجم نسبي لنفس الوقت)</span><b class="num">${v(s?.minRvol, (x) => num(x, 2))}</b></li>
        <li><span>أقصى عدد أسهم يُفحص</span><b class="num">${v(s?.maxSymbols, num)}</b></li>
        <li><span>يُستبعد دائمًا</span><b>Warrants · Rights · Units · Preferred</b></li>
        <li><span>التحديث</span><b>كل <span class="num">${v(s?.refreshSec, num)}</span> ثوانٍ في الماسح</b></li>
      </ul>`;
      $('#stRank').innerHTML = `<p class="s-p">يُرقَّم فقط ما اجتاز البوابة كاملة («جاهز للمراجعة»)، من الأعلى إلى الأدنى حسب:</p>
        <ol class="s-steps"><li><b>تسارع حجم آخر دقيقة مكتملة</b><small>حجم الدقيقة ÷ متوسط الدقائق الخمس السابقة.</small></li><li><b>ثم السبريد الأضيق</b><small>عند التساوي.</small></li></ol>
        <p class="s-p muted">باقي الأسهم تظهر في «قائمة المتابعة» دون ترتيب، والمستبعدة (صناديق، غير متوافقة، بلا محفّز) في آخرها.</p>`;
      const ids = S.scan && rows()[0] ? rows()[0].gate.checks.map((c) => c.id) : ['catalyst', 'spread', 'breakout', 'vwap', 'sharia', 'etf', 'rr'];
      const how = {
        catalyst: 'خبر أو سبب للحركة تتحقق منه بنفسك من الماسح (V). الأخبار تُعرض للمساعدة فقط.',
        spread: 'الفرق بين العرض والطلب كنسبة من السعر — من عرض/طلب لحظي.',
        breakout: 'إغلاق آخر شمعة دقيقة مكتملة أعلى من أعلى قمة قبل الافتتاح قبلها.',
        vwap: 'السعر الحالي أعلى من VWAP شموع ما قبل الافتتاح.',
        sharia: 'من قائمتك أنت (H في الماسح)؛ الافتراضي «لم يُراجع».',
        etf: 'أسهم عادية أمريكية فقط؛ الصناديق والأنواع الأخرى تُستبعد.',
        rr: '(الهدف − الدخول) ÷ (الدخول − الوقف) من خطتك في الماسح.',
      };
      $('#stGate').innerHTML = `<ol class="s-gate-list">${ids.map((id) => `<li><b>${esc(checkLabel(id, s))}</b><small>${esc(how[id] || '')}</small></li>`).join('')}</ol>
        <p class="s-p muted">البيانات الناقصة لا تنجح أبدًا — تبقى «قيد المراجعة». «جاهز للمراجعة» ليست إشارة شراء: القرار والتأكيد لك.</p>`;
      const d = dataInfo();
      $('#stData').innerHTML = `<p class="s-p">لا يصبح أي سهم «جاهزًا» ولا تُفتح تذكرة الشراء ولا يعمل الخروج التلقائي إلا على بيانات <b>لحظية وموحّدة</b> (كل البورصات الأمريكية). البيانات المتأخرة أو الجزئية تُعرض للمشاهدة فقط.</p>
        <p class="s-p">الآن: <span class="chip ${{ ok: 'c-account', sim: 'c-sample', warn: 'c-warn' }[d.kind] || 'c-bad'}">${esc(d.label)}</span></p>`;
      $('#stExec').innerHTML = `<ul class="s-kv">
        <li><span>الجلسة العادية</span><b>أمر حدّي مع وقف وهدف (Bracket)</b></li>
        <li><span>قبل الافتتاح وبعد الإغلاق</span><b>أمر حدّي DAY فقط</b></li>
        <li><span>الخروج التلقائي (للساعات الممتدة)</span><b>${s ? (s.autoExits ? '<span class="up">مفعّل</span>' : '<span class="muted">متوقف</span>') : '—'}</b></li>
        <li><span>حجم المركز</span><b>الأقل من: <span class="num">${v(s?.riskPerTrade, (x) => money(x, 0))}</span> ÷ (الدخول − الوقف) و <span class="num">${v(s?.maxPositionValue, (x) => money(x, 0))}</span> ÷ الدخول</b></li>
        <li><span>حماية</span><b>تأكيد كل أمر · منع تكرار الأمر خلال 15 ثانية</b></li>
      </ul>`;
      const strat = meta?.strategies || [];
      const acc = meta?.accountStrategies || [];
      $('#stReports').innerHTML = `<p class="hint">صفحة النتائج والتقارير تعرض نوعين. لتغيير الاستراتيجية المعتمدة نفسها استخدم ⚙️ في الماسح؛ لا شيء هنا يغيّرها.</p>
        <div class="s-grid-2 tight">
          <div><h4 class="s-h4">صفقات حسابك <span class="chip c-account">حقيقية من الوسيط</span></h4><ul class="s-links">${acc
            .map((x) => `<li>${canFills ? `<a href="${esc(ctx.reportsHash('summary', { source: 'account', strategy: x.id }))}">${esc(x.name)}</a>` : `<span class="muted">${esc(x.name)}</span>`}</li>`)
            .join('')}</ul>${canFills ? '' : '<p class="muted">الوسيط الحالي لا يتيح قراءة الصفقات المنفّذة.</p>'}</div>
          <div><h4 class="s-h4">نماذج عيّنة العرض <span class="chip c-sample">عيّنة · ليست صفقات حقيقية</span></h4><ul class="s-links">${strat
            .map((x) => `<li><a href="${esc(ctx.reportsHash('summary', { source: 'sample', strategy: x.id }))}" dir="ltr">${esc(x.name)}</a></li>`)
            .join('')}</ul></div>
        </div>`;
    },
  };

  // ---------------------------------------------------------------- التداول التجريبي
  VIEWS.paper = {
    mount: () => `<div class="sec sec-paper">
      <div class="notice is-info" id="pNote"></div>
      <section class="s-kpis" id="pKpis"></section>
      <article class="card">${cardH(ICON.case, 'المراكز المفتوحة <small id="pPosN"></small>')}<div id="pPos">${loading('المراكز')}</div></article>
      <article class="card">${cardH(ICON.list, 'الأوامر الأخيرة <small id="pOrdN"></small>')}<div id="pOrd">${loading('الأوامر')}</div></article>
      <article class="card">${cardH(ICON.exit, 'الخروج التلقائي <small id="pExN"></small>')}<div id="pEx">${loading('الخروج التلقائي')}</div></article>
      <p class="s-foot" id="pFoot"></p>
    </div>`,
    update() {
      const b = S.broker;
      const bi = brokerInfo();
      const meta = ctx.meta();
      const canFills = !!meta?.broker?.canReadFills;
      const note = $('#pNote');
      if (b?.live) {
        note.className = 'notice';
        note.innerHTML = 'تحذير: الوسيط متصل بحساب حقيقي (Live). هذا التطبيق مخصّص للتداول التجريبي — أوقف التطبيق وأعد ALPACA_LIVE=false.';
      } else {
        note.className = 'notice is-info';
        note.innerHTML = `هذه الصفحة للعرض فقط ولا ترسل أي أوامر. الشراء والبيع والإلغاء من <a class="more" href="/">الماسح</a> فقط (بعد بوابة الفحوص السبعة).${bi.kind === 'sim' ? ' الوسيط الحالي «محاكي التطبيق»: أرصدة وأوامر محاكاة داخل التطبيق — ليست حساب Alpaca ولا أموالًا حقيقية.' : ''}`;
      }
      if (!b) {
        if (S.brokerErr) {
          for (const id of ['#pPos', '#pOrd', '#pEx']) $(id).innerHTML = empty(`تعذّر قراءة الحساب: ${S.brokerErr}`);
          $('#pKpis').innerHTML = '';
        }
        return;
      }
      const a = b.account;
      const mv = b.positions.reduce((s2, p) => s2 + p.qty * (p.lastPrice || 0), 0);
      const pl = b.positions.reduce((s2, p) => s2 + (p.unrealizedPl || 0), 0);
      $('#pKpis').innerHTML = [
        kpi('violet', ICON.wallet, 'رصيد الحساب', money(a.equity, 2), esc(bi.label)),
        kpi('blue', ICON.dollar, 'النقد', money(a.cash, 2), ''),
        kpi('cyan', ICON.bolt, 'القوة الشرائية', money(a.buyingPower, 2), a.blocked ? '<span class="down">الحساب مقيّد</span>' : ''),
        kpi('amber', ICON.case, 'قيمة المراكز', money(mv, 2), `${num(b.positions.length)} ${few(b.positions.length) ? 'مراكز' : 'مركز'}`),
        kpi(pl < 0 ? 'red' : 'green', ICON.chart, 'ربح/خسارة غير محققة', money(pl, 2, true), 'على المراكز المفتوحة', pl < 0 ? 'neg' : ''),
      ].join('');
      $('#pPosN').textContent = `(${b.positions.length})`;
      $('#pPos').innerHTML = b.positions.length
        ? `<div class="table-box scroll"><table class="tbl s-tbl"><thead><tr><th class="sym">الرمز</th><th>الكمية</th><th>متوسط الدخول</th><th>آخر سعر</th><th>القيمة</th><th>غير محقق</th><th>%</th><th class="hide-sm">في الماسح</th></tr></thead><tbody>${b.positions
            .map((p) => {
              const r = rowOf(p.symbol);
              const pc = p.avgPrice > 0 && ok(p.lastPrice) ? (p.lastPrice / p.avgPrice - 1) * 100 : null;
              return `<tr><td class="sym"><span class="symcell">${logo(p.symbol)}<span class="s">${esc(p.symbol)}</span></span></td><td class="num">${ctx.qtyFmt(p.qty)}</td><td class="num">${price(p.avgPrice)}</td><td class="num">${price(p.lastPrice)}</td><td class="num">${money(p.qty * (p.lastPrice || 0), 2)}</td><td class="num ${cls(p.unrealizedPl)}">${money(p.unrealizedPl, 2, true)}</td><td class="num ${cls(pc)}">${pct(pc, 2)}</td><td class="hide-sm">${r ? `<a class="more" href="#/charts?symbol=${esc(p.symbol)}">${r.gate.cleared}/${r.gate.total} · الرسم</a>` : '<span class="muted">—</span>'}</td></tr>`;
            })
            .join('')}</tbody></table></div>`
        : empty('لا توجد مراكز مفتوحة.');
      $('#pOrdN').textContent = `(${b.orders.length})`;
      $('#pOrd').innerHTML = b.orders.length
        ? `<div class="table-box scroll"><table class="tbl s-tbl"><thead><tr><th>الوقت (نيويورك)</th><th class="sym">الرمز</th><th>الاتجاه</th><th>الكمية</th><th>النوع</th><th>حد السعر</th><th>الحالة</th></tr></thead><tbody>${b.orders
            .map(
              (o) => `<tr><td class="num">${o.at ? esc(when(o.at)) : '—'}</td><td class="sym"><span class="symcell">${logo(o.symbol)}<span class="s">${esc(o.symbol)}</span></span></td><td class="${o.side === 'sell' ? 'down' : 'up'}">${sideAr(o.side)}</td><td class="num">${ctx.qtyFmt(o.qty)}</td><td>${esc(orderType(o.type))}</td><td class="num">${ok(o.limit) ? price(o.limit) : '—'}</td><td><span class="ost ${orderTone(o.status)}${ORDER_OPEN.has(o.status) ? ' open' : ''}">${esc(orderStatus(o.status))}</span></td></tr>`,
            )
            .join('')}</tbody></table></div>`
        : empty('لا توجد أوامر حديثة.');
      $('#pExN').innerHTML = `· ${b.autoExits ? '<span class="up">مفعّل</span>' : '<span class="muted">متوقف — يُفعَّل من ⚙️ في الماسح</span>'}`;
      $('#pEx').innerHTML = b.exits.length
        ? `<div class="table-box scroll"><table class="tbl s-tbl"><thead><tr><th class="sym">الرمز</th><th>الوقف</th><th>الهدف</th><th>آخر سعر</th><th>الحالة</th></tr></thead><tbody>${b.exits
            .map(
              (x) => `<tr><td class="sym"><span class="symcell">${logo(x.symbol)}<span class="s">${esc(x.symbol)}</span></span></td><td class="num down">${price(x.stop)}</td><td class="num up">${price(x.target)}</td><td class="num">${price(x.last)}</td><td>${esc(exitStatus(x))}${x.paused ? ' <span class="st st-lock" title="البيانات ليست لحظية وموحّدة">متوقف · البيانات</span>' : ''}${x.error ? ` <span class="st st-excl" title="${esc(x.error)}">خطأ</span>` : ''}</td></tr>`,
            )
            .join('')}</tbody></table></div>`
        : empty('لا توجد صفقات ما قبل الافتتاح تحت المراقبة.');
      $('#pFoot').innerHTML = `آخر تحديث <span class="num">${nowHm()}</span> بتوقيت نيويورك · يتحدّث كل ${num(brokerEvery() / 1000)} ثوانٍ${canFills ? ` · <a class="more" href="${esc(ctx.reportsHash('summary', { source: 'account' }))}">تقارير صفقات حسابك</a>` : ''}`;
    },
  };

  // ---------------------------------------------------------------- إدارة المخاطر
  VIEWS.risk = {
    mount: () => `<div class="sec sec-risk">
      <section class="s-kpis" id="rKpis"></section>
      <section class="s-grid">
        <article class="card">${cardH(ICON.pulse, 'التعرّض الآن', '<a class="more" href="#/paper">التداول التجريبي</a>')}<div id="rExposure">${loading('الحساب')}</div></article>
        <article class="card">${cardH(ICON.shield, 'قواعد الحماية المطبّقة')}<div id="rRules"></div></article>
      </section>
      <article class="card s-edit"><div><b>تعديل الحدود</b><p class="muted">الحدود تُعدَّل من نافذة الإعدادات ⚙️ في الماسح فقط — لا يوجد محرر ثانٍ هنا، ولا تتغيّر أي قيمة من هذه الصفحة.</p></div>${btnLink('/#settings', 'افتح ⚙️ في الماسح', ICON.gear)}</article>
    </div>`,
    update() {
      const s = settings();
      const b = S.broker;
      const d = dataInfo();
      $('#rKpis').innerHTML = [
        kpi('green', ICON.dollar, 'المخاطرة لكل صفقة', s ? money(s.riskPerTrade, 0) : '—', 'بين الدخول والوقف'),
        kpi('blue', ICON.case, 'أقصى قيمة للمركز', s ? money(s.maxPositionValue, 0) : '—', 'لكل سهم'),
        kpi('violet', ICON.scale, 'أدنى عائد : مخاطرة', s ? `${num(s.minRR, 1)}×` : '—', 'شرط في بوابة الدخول'),
        kpi('amber', ICON.target, 'أقصى سبريد', s ? `${num(s.maxSpreadPct, 2)}%` : '—', 'شرط في بوابة الدخول'),
        kpi(s?.autoExits ? 'cyan' : 'red', ICON.exit, 'الخروج التلقائي', s ? (s.autoExits ? 'مفعّل' : 'متوقف') : '—', s?.autoExits ? 'لصفقات الساعات الممتدة' : 'الوقف والهدف خارج الجلسة عليك'),
      ].join('');
      if (b && s) {
        const eq = b.account.equity || 0;
        const items = b.positions.map((p) => ({ ...p, value: p.qty * (p.lastPrice || 0) }));
        const total = items.reduce((a, p) => a + p.value, 0);
        const largest = items.reduce((m, p) => (!m || p.value > m.value ? p : m), null);
        const over = items.filter((p) => p.value > s.maxPositionValue * 1.001);
        let openRisk = 0;
        let riskKnown = 0;
        for (const x of b.exits) {
          const p = items.find((y) => y.symbol === x.symbol);
          if (p && ok(x.stop)) {
            openRisk += Math.max(0, (p.lastPrice - x.stop) * p.qty);
            riskKnown++;
          }
        }
        const meter = (v, max, label) => {
          const w = max > 0 ? Math.min(100, (v / max) * 100) : 0;
          return `<div class="s-meter"><div class="s-meter-h"><span>${label}</span><b class="num">${money(v, 0)} / ${money(max, 0)}</b></div><div class="s-meter-bar ${w >= 100 ? 'bad' : w >= 80 ? 'mid' : ''}"><i style="width:${w.toFixed(1)}%"></i></div></div>`;
        };
        $('#rExposure').innerHTML = `<ul class="s-kv">
            <li><span>المراكز المفتوحة</span><b class="num">${num(items.length)}</b></li>
            <li><span>قيمة المراكز</span><b><span class="num">${money(total, 2)}</span>${eq > 0 ? ` · <span class="num">${pct((total / eq) * 100, 1, false)}</span> من الرصيد` : ''}</b></li>
            <li><span>المخاطرة المفتوحة حتى الوقف</span><b>${riskKnown ? `<span class="num">${money(openRisk, 2)}</span> <small class="muted">(${num(riskKnown)} بخروج تلقائي)</small>` : '<span class="muted">غير معروفة هنا — أوامر الوقف داخل أوامر Bracket عند الوسيط</span>'}</b></li>
          </ul>
          ${largest ? meter(largest.value, s.maxPositionValue, `أكبر مركز: <b dir="ltr">${esc(largest.symbol)}</b>`) : '<p class="muted">لا توجد مراكز مفتوحة — لا تعرّض الآن.</p>'}
          ${over.length ? `<p class="notice">مراكز أكبر من الحد (${money(s.maxPositionValue, 0)}): ${over.map((p) => `<b dir="ltr">${esc(p.symbol)}</b> ${money(p.value, 0)}`).join('، ')} — قد تكون فُتحت خارج الماسح أو ارتفع سعرها.</p>` : ''}`;
      } else if (S.brokerErr) $('#rExposure').innerHTML = empty(`تعذّر قراءة الحساب: ${S.brokerErr}`);
      const ex = s ? { entry: 10, stop: 9.5 } : null;
      const qty = s ? Math.max(0, Math.min(Math.floor(s.riskPerTrade / (ex.entry - ex.stop)), Math.floor(s.maxPositionValue / ex.entry))) : null;
      const buyOpen = d.kind === 'ok' || d.kind === 'sim';
      const liveNow = !!(S.broker?.live ?? S.status?.live);
      $('#rRules').innerHTML = `<ul class="s-checks">
        <li class="${buyOpen ? 'ok' : 'bad'}"><span class="ci">${buyOpen ? '✓' : '✗'}</span><div><b>الشراء يتطلب 7/7 فحوص وبيانات لحظية موحّدة</b><small>الآن: ${buyOpen ? (d.kind === 'sim' ? 'متاح على بيانات المحاكاة (Demo) للتجربة' : 'متاح من الماسح') : `مقفل — ${esc(d.label)}`}</small></div></li>
        <li><span class="ci">#</span><div><b>كمية الشراء = الأقل من حدّين</b><small>${s ? `مثال: دخول 10.00 ووقف 9.50 → الأقل من ${money(s.riskPerTrade, 0)} ÷ 0.50 و ${money(s.maxPositionValue, 0)} ÷ 10 = <span class="num">${num(qty)}</span> سهم` : '—'}</small></div></li>
        <li><span class="ci">✓</span><div><b>تأكيد كل أمر بنفسك</b><small>وحارس يمنع أمرين على نفس السهم خلال 15 ثانية.</small></div></li>
        <li><span class="ci">⏱</span><div><b>الساعات الممتدة: أمر حدّي DAY فقط</b><small>${s?.autoExits ? 'الخروج التلقائي يراقب الوقف والهدف ويبيع — ويتوقف إن لم تكن البيانات لحظية.' : 'الخروج التلقائي متوقف: الوقف والهدف خارج الجلسة عليك.'}</small></div></li>
        <li class="${liveNow ? 'bad' : 'ok'}"><span class="ci">${liveNow ? '!' : '✓'}</span><div><b>${liveNow ? 'تحذير: الحساب حقيقي (Live)' : 'التداول الحقيقي غير مفعّل'}</b><small>${liveNow ? 'أعد ALPACA_LIVE=false.' : 'حساب تجريبي فقط — لا أموال حقيقية.'}</small></div></li>
      </ul>`;
    },
  };

  // ================================================================== events
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b || !root.contains(b)) return;
    const act = b.dataset.act;
    if (act === 'pin') togglePin(b.dataset.sym);
    else if (act === 'more') {
      const sym = b.dataset.sym;
      if (S.open.has(sym)) S.open.delete(sym);
      else {
        S.open.add(sym);
        loadNews(sym);
      }
      VIEWS.watchlist.update();
    } else if (act === 'wl-filter') {
      S.wl.f = b.dataset.v;
      for (const x of b.parentElement.children) {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      }
      VIEWS.watchlist.update();
    } else if (act === 'c-tf' || act === 'c-range') {
      S.chart[act === 'c-tf' ? 'tf' : 'range'] = b.dataset.v;
      for (const x of b.parentElement.children) {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      }
      saveChartPrefs();
      drawIntraday();
    } else if (act === 'c-refresh') loadBars();
    else if (act === 'a-filter') {
      S.alerts = b.dataset.v;
      for (const x of b.parentElement.children) {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      }
      VIEWS.alerts.update();
    } else if (act === 'a-clear') {
      if (!confirm('مسح سجل التنبيهات من هذا المتصفح؟ لا يؤثر هذا على الماسح أو الحساب.')) return;
      LOG = [];
      writeJSON(LS.log, LOG);
      ctx.renderNotifs();
      VIEWS.alerts.update();
      ctx.toast('تم مسح السجل');
    } else if (act === 'retry') {
      pollScan();
      pollBroker();
    }
  });
  root.addEventListener('input', (e) => {
    if (e.target.id === 'wSearch') {
      S.wl.q = e.target.value;
      VIEWS.watchlist.update();
    }
  });
  root.addEventListener('change', (e) => {
    if (e.target.id === 'cSym' && e.target.value) {
      S.chart.sym = e.target.value;
      S.chart.data = null;
      S.chart.err = '';
      saveChartPrefs();
      history.replaceState(null, '', `#/charts?symbol=${encodeURIComponent(S.chart.sym)}`);
      VIEWS.charts.update();
      loadBars();
    }
  });
  window.addEventListener('storage', (e) => {
    if (e.key === LS.log) {
      LOG = readJSON(LS.log, []);
      ctx.renderNotifs();
      if (S.view === 'alerts') VIEWS.alerts.update();
      else if (S.view === 'home') VIEWS.home.update('log');
    } else if (e.key === LS.pins) {
      PINS = readJSON(LS.pins, []);
      if (S.view === 'watchlist') VIEWS.watchlist.update();
    }
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest('.pop-more')) ctx.closePops();
  });

  // ================================================================== KPI fit
  // Long values (e.g. a $100,000 paper account on a narrow card) shrink to fit their card instead of being clipped.
  let fitQueued = false;
  function fitKpis() {
    fitQueued = false;
    for (const v of root.querySelectorAll('.kpi-val')) {
      v.style.fontSize = '';
      for (let i = 0; i < 3 && v.clientWidth > 0 && v.scrollWidth > v.clientWidth + 1; i++) {
        const fs = parseFloat(getComputedStyle(v).fontSize);
        if (fs <= 13) break;
        v.style.fontSize = `${Math.max(13, Math.floor(((fs * v.clientWidth) / v.scrollWidth) * 10) / 10 - 0.3)}px`;
      }
    }
  }
  const queueFit = () => {
    if (fitQueued) return;
    fitQueued = true;
    requestAnimationFrame(fitKpis);
  };
  new MutationObserver(queueFit).observe(root, { childList: true, subtree: true, characterData: true });
  window.addEventListener('resize', queueFit);

  // ================================================================== public
  function show(id, q) {
    const changed = S.view !== id;
    S.view = id;
    setIcon(id);
    header();
    if (id === 'charts') {
      const sym = pickChartSymbol(q);
      if (sym !== S.chart.sym) {
        S.chart.sym = sym;
        S.chart.data = null;
        S.chart.err = '';
        saveChartPrefs();
      }
    } else clearTimeout(S.timers.chart);
    root.innerHTML = VIEWS[id].mount();
    VIEWS[id].update();
    if (changed) window.scrollTo(0, 0);
    if (id === 'alerts') ctx.markSeen();
    if (id === 'strategies' || id === 'risk' || id === 'home') loadSettings();
    if (SCAN_VIEWS.has(id) && Date.now() - S.scanAt > 8000) pollScan();
    if (BROKER_VIEWS.has(id) && Date.now() - S.brokerAt > 8000) pollBroker();
    reschedule();
    if (id === 'charts') {
      if (S.chart.sym) loadBars();
      else if (!S.scan) {
        // no symbol until the first scan arrives
        const wait = setInterval(() => {
          if (S.view !== 'charts') return clearInterval(wait);
          if (S.scan) {
            clearInterval(wait);
            S.chart.sym = pickChartSymbol(null);
            if (S.chart.sym) {
              saveChartPrefs();
              loadBars();
            }
            VIEWS.charts.update();
          }
        }, 300);
      }
    }
  }
  function hide() {
    if (!S.view) return;
    S.view = null;
    clearTimeout(S.timers.chart);
    root.innerHTML = '';
    restoreIcon();
    reschedule();
  }
  function onStatus(st) {
    S.status = st;
    if (!S.started) start();
    observeStatus(st);
    if (S.view) {
      header();
      if (S.view === 'alerts' || S.view === 'home' || S.view === 'risk' || S.view === 'strategies') VIEWS[S.view].update('status');
    }
  }
  function redraw() {
    if (S.view === 'charts') drawIntraday();
  }

  return { ids: IDS, has: (id) => IDS.includes(id), show, hide, onStatus, recentAlerts, redraw };
}
