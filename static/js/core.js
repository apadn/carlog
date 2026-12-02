'use strict';
/* ==========================================================================
   车库管家 · 核心（常量 / 工具 / 外壳 / 概览 / 日常开销）
   ========================================================================== */

const EXP_CATS = [
  { key: 'fuel', label: '加油', icon: 'drop', tone: 'blue' },
  { key: 'charge', label: '充电', icon: 'bolt', tone: 'green' },
  { key: 'parking', label: '停车费', icon: 'parking', tone: 'purple' },
  { key: 'wash', label: '洗车', icon: 'spark', tone: 'blue' },
  { key: 'insurance', label: '保险', icon: 'shield', tone: 'green' },
  { key: 'toll', label: '高速/过路', icon: 'road', tone: 'orange' },
  { key: 'accessory', label: '汽车用品', icon: 'bag', tone: 'purple' },
  { key: 'fine', label: '违章罚款', icon: 'ticket', tone: 'red' },
  { key: 'other', label: '其他', icon: 'dots', tone: '' },
];

const FIXED_CATS = [
  { key: 'compulsory', label: '交强险', icon: 'shield', tone: 'blue' },
  { key: 'commercial', label: '商业保险', icon: 'shield', tone: 'purple' },
  { key: 'tax', label: '车船税', icon: 'doc', tone: 'orange' },
  { key: 'inspection', label: '年检', icon: 'check', tone: 'green' },
  { key: 'parking_rent', label: '停车月租', icon: 'parking', tone: 'purple' },
  { key: 'loan', label: '车辆贷款', icon: 'wallet', tone: 'orange' },
  { key: 'rescue', label: '道路救援', icon: 'bell', tone: 'red' },
  { key: 'other', label: '其他固定', icon: 'dots', tone: '' },
];

const TIRE_POS = ['左前', '右前', '左后', '右后', '备胎'];
const PART_PRESETS = ['机油', '机油滤芯', '空气滤芯', '空调滤芯', '燃油滤芯', '刹车油', '变速箱油', '冷却液', '火花塞', '刹车片', '轮胎', '电瓶', '雨刮器'];
const FUEL_GRADES = ['92#', '95#', '98#', '0# 柴油'];

const STATUS_MAP = {
  ok: ['正常', 'green'],
  soon: ['临期', 'orange'],
  overdue: ['已逾期', 'red'],
  off: ['已停用', ''],
  nodata: ['待完善', ''],
};

const TITLES = {
  dashboard: ['概览', '车况、开销与待办一目了然'],
  expenses: ['日常开销', '加油、充电、停车与各类支出'],
  maintenance: ['维修保养', '保养计划与完整维修档案'],
  parts: ['轮胎与零部件', '轮胎换位、易损件寿命追踪'],
  fixed: ['固定支出', '保险、税费、年检与月租'],
  stats: ['成本统计', '全生命周期用车成本分析'],
  timeline: ['车辆时间线', '按时间回顾每一次消费与保养'],
  vehicles: ['车辆档案', '多车辆独立管理'],
  reminders: ['提醒事项', '到期提醒与自定义待办'],
  mileage: ['里程记录', '行驶里程与趋势'],
  settings: ['设置', '通知渠道、备份与数据管理'],
};

const S = {
  vehicles: [],
  vid: null,
  view: 'dashboard',
  exp: { category: '', start: '', end: '', q: '', sort: 'date_desc' },
  statPeriod: 'year',
  statStart: '',
  statEnd: '',
  partsTab: 'tire',
  maint: { q: '', start: '', end: '' },
  tlFilter: 'all',
  appVersion: '',
};

const VIEWS = {};

/* ---------------- utils ---------------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(v) {
  return String(v === null || v === undefined ? '' : v).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
const num = v => {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const numOrNull = v => {
  if (v === '' || v === null || v === undefined) return null;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : null;
};
const intOrNull = v => {
  const n = numOrNull(v);
  return n === null ? null : Math.round(n);
};
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const todayStr = () => {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
};
const money = (n, digits = 0) => {
  const v = Number(n) || 0;
  return '¥' + v.toLocaleString('zh-CN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};
const bigNum = n => Number(n || 0).toLocaleString('zh-CN', { maximumFractionDigits: 1 });
const briefMoney = n => {
  const v = Number(n) || 0;
  if (!v) return '';
  if (v >= 10000) return '¥' + (v / 10000).toFixed(v >= 100000 ? 0 : 1) + '万';
  return '¥' + v.toLocaleString('zh-CN', { maximumFractionDigits: 0 });
};
const icon = (name, cls = '') => `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const catOf = key => EXP_CATS.find(c => c.key === key) || { key, label: key, icon: 'dots', tone: '' };
const fixedOf = key => FIXED_CATS.find(c => c.key === key) || { key, label: key, icon: 'dots', tone: '' };
const statusBadge = s => {
  const [label, tone] = STATUS_MAP[s] || [s || '', ''];
  return `<span class="badge ${tone} dot">${esc(label)}</span>`;
};
const daysText = d => {
  if (d === null || d === undefined) return '';
  if (d < 0) return `逾期 ${Math.abs(d)} 天`;
  if (d === 0) return '今天到期';
  return `剩 ${d} 天`;
};

/* ---------------- api ---------------- */
async function api(path, opts = {}) {
  const options = Object.assign({ headers: {} }, opts);
  if (options.body && !(options.body instanceof FormData)) {
    options.headers['Content-Type'] = 'application/json';
  }
  const res = await fetch('/api' + path, options);
  const ct = res.headers.get('content-type') || '';
  let data = null;
  if (ct.includes('json')) {
    try { data = await res.json(); } catch (e) { /* ignore */ }
  }
  if (!res.ok) {
    const detail = data && data.detail ? data.detail : (res.status + ' ' + res.statusText);
    if (res.status === 401 && (!data || data.detail === '未登录或登录已过期')) {
      const next = encodeURIComponent(location.pathname + location.search);
      location.href = '/login?next=' + next;
    }
    throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
  }
  return data !== null ? data : res;
}
const apiJson = (path, method, body) => api(path, { method, body: JSON.stringify(body) });

function toast(message, type = '') {
  const root = $('#toastRoot');
  if (!root) return;
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; }, 2600);
  setTimeout(() => el.remove(), 3000);
}

/* ---------------- state ---------------- */
function currentVehicle() {
  return S.vehicles.find(v => v.id === Number(S.vid)) || null;
}
function ensureVid() {
  if (!S.vehicles.length) { S.vid = null; return; }
  if (!S.vehicles.some(v => v.id === Number(S.vid))) S.vid = S.vehicles[0].id;
  try { localStorage.setItem('gk_vid', String(S.vid)); } catch (e) { /* ignore */ }
}
async function loadVehicles() {
  const d = await api('/vehicles');
  S.vehicles = d.vehicles || [];
}
async function refresh() {
  try {
    await loadVehicles();
    ensureVid();
    await route();
  } catch (e) {
    toast(e.message, 'error');
  }
}

/* ---------------- shell ---------------- */
const NAV = [
  { group: '概览', items: [['dashboard', '概览', 'home']] },
  { group: '日常', items: [['expenses', '日常开销', 'wallet'], ['fixed', '固定支出', 'shield'], ['mileage', '里程记录', 'gauge']] },
  { group: '养护', items: [['maintenance', '维修保养', 'wrench'], ['parts', '轮胎零部件', 'tire'], ['reminders', '提醒事项', 'bell']] },
  { group: '分析', items: [['stats', '成本统计', 'chart'], ['timeline', '车辆时间线', 'clock']] },
  { group: '管理', items: [['vehicles', '车辆档案', 'car'], ['settings', '设置', 'sliders']] },
];

function navItem(key, label, ic, active) {
  const veh = currentVehicle();
  const due = key === 'maintenance' && veh ? (veh.summary.due_plans || 0) : 0;
  return `<button class="nav-item ${active ? 'active' : ''}" data-act="nav" data-view="${key}">
    ${icon(ic)}<span>${label}</span>${due ? `<span class="nav-badge">${due}</span>` : ''}
  </button>`;
}

function renderShell() {
  const v = currentVehicle();
  const title = TITLES[S.view] || ['车库管家', ''];
  try { document.title = title[0] + ' · 车库管家'; } catch (e) { /* ignore */ }
  const options = S.vehicles.map(x => `<option value="${x.id}" ${Number(x.id) === Number(S.vid) ? 'selected' : ''}>${esc(x.plate || '未上牌')} · ${esc(x.brand)} ${esc(x.model)}</option>`).join('');
  const sidebar = $('#sidebar');
  if (sidebar) {
    sidebar.innerHTML = `
      <div class="brand">
        <div class="brand-mark">${icon('car')}</div>
        <div class="brand-text"><b>车库管家</b><span>Car Lifecycle</span></div>
      </div>
      ${S.vehicles.length ? `<label class="side-vehicle"><span>当前车辆</span><select data-vehicle-select>${options}</select></label>` : ''}
      <div class="nav">
        ${NAV.map(g => `<div class="nav-group">${g.group}</div>${g.items.map(it => navItem(it[0], it[1], it[2], S.view === it[0])).join('')}`).join('')}
      </div>
      <div class="sidebar-foot">
        <button class="side-logout" data-act="logout">${icon('logout', 'sm')} 退出登录</button>
        <div class="hint">数据保存在本机 SQLite</div>
        <div class="hint">${v ? esc(v.brand + ' ' + v.model) : '尚未添加车辆'}</div>
        ${S.appVersion ? `<div class="hint">车库管家 v${esc(S.appVersion)}</div>` : ''}
      </div>`;
  }

  const topbar = $('#topbar');
  if (topbar) {
    topbar.innerHTML = `
      <div class="topbar-title"><h1>${esc(title[0])}</h1><div class="sub">${esc(title[1])}</div></div>
      ${S.vehicles.length ? `<div class="vehicle-pill"><span class="dot"></span><select data-vehicle-select>${options}</select></div>` : ''}`;
  }

  const tabs = [['dashboard', '概览', 'home'], ['expenses', '记账', 'wallet'], ['maintenance', '保养', 'wrench'], ['stats', '统计', 'chart']];
  const tabbar = $('#tabbar');
  if (tabbar) {
    tabbar.innerHTML = tabs.map(t => `
      <button class="${S.view === t[0] ? 'active' : ''}" data-act="nav" data-view="${t[0]}">${icon(t[2])}<span>${t[1]}</span></button>`).join('')
      + `<button class="${['vehicles', 'parts', 'fixed', 'reminders', 'mileage', 'timeline', 'settings'].includes(S.view) ? 'active' : ''}" data-act="more">${icon('more')}<span>更多</span></button>`;
  }
}

/* ---------------- 日期输入 ---------------- */
const DATE_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

function pad2(n) { return String(n).padStart(2, '0'); }

function isoFromYmd(y, m, d) {
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return '';
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/* 支持 20261202 / 2026-12-02 / 2026/12/2 / 2026.12.02 / 2026年12月2日 */
function parseLooseDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const m = s.match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?$/);
  if (m) return isoFromYmd(+m[1], +m[2], +m[3]);
  const digits = s.replace(/\D/g, '');
  if (digits.length === 8) return isoFromYmd(+digits.slice(0, 4), +digits.slice(4, 6), +digits.slice(6, 8));
  return '';
}

/* 边输入边补分隔符：20261202 → 2026-12-02 */
function formatDateTyping(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 8);
  if (!digits) return '';
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

/* 关掉浏览器原生校验：只要有一个字段不满足 required/step，提交会被静默拦住，
   请求根本不发出、也没有任何提示。校验统一交给 submitForm 里的显式判断。 */
function relaxNativeValidation(scope) {
  const root = scope || document;
  root.querySelectorAll('form').forEach(f => { f.noValidate = true; });
  root.querySelectorAll('input[type="number"]').forEach(el => { el.step = 'any'; });
}

function enhanceDateInputs(scope) {
  (scope || document).querySelectorAll('input[type="date"]').forEach(input => {
    if (input.dataset.dateMask === '1') return;
    input.dataset.dateMask = '1';

    const iso = DATE_ISO_RE.test(input.value) ? input.value : parseLooseDate(input.value);
    input.type = 'text';
    input.classList.add('date-text');
    input.setAttribute('inputmode', 'numeric');
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('maxlength', '10');
    input.setAttribute('placeholder', '如 2026-12-02');
    input.value = iso;

    const wrap = document.createElement('span');
    wrap.className = 'date-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);

    const native = document.createElement('input');
    native.type = 'date';
    native.className = 'date-native';
    native.tabIndex = -1;
    native.setAttribute('aria-hidden', 'true');
    native.value = iso;
    wrap.appendChild(native);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'date-btn';
    btn.setAttribute('aria-label', '选择日期');
    btn.innerHTML = icon('calendar');
    wrap.appendChild(btn);

    btn.addEventListener('click', () => {
      if (typeof native.showPicker === 'function') {
        try { native.showPicker(); return; } catch (e) { /* 退化为点击 */ }
      }
      native.style.pointerEvents = 'auto';
      native.focus();
      native.click();
    });

    native.addEventListener('change', () => {
      if (!native.value) return;
      input.value = native.value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

    input.addEventListener('input', () => {
      const caret = input.selectionStart || 0;
      const digitsLeft = input.value.slice(0, caret).replace(/\D/g, '').length;
      const next = formatDateTyping(input.value);
      input.value = next;
      let idx = 0;
      let seen = 0;
      while (idx < next.length && seen < digitsLeft) {
        if (/\d/.test(next[idx])) seen++;
        idx++;
      }
      try { input.setSelectionRange(idx, idx); } catch (e) { /* ignore */ }
    });

    input.addEventListener('blur', () => {
      const raw = input.value.trim();
      if (!raw) { native.value = ''; input.removeAttribute('data-date-invalid'); return; }
      const parsed = parseLooseDate(raw);
      input.value = parsed;
      native.value = parsed;
      if (parsed) {
        input.removeAttribute('data-date-invalid');
      } else {
        input.setAttribute('data-date-invalid', '1');
        toast('日期格式不对，可输入 20261202 或 2026-12-02', 'error');
      }
    });
  });
}

/* ---------------- route ---------------- */
let routeToken = 0;

async function route() {
  const token = ++routeToken;
  renderShell();
  const root = $('#view');
  if (!root) return;
  root.innerHTML = `<div class="card pad"><div class="skeleton" style="width:32%;margin-bottom:14px"></div><div class="skeleton" style="width:72%;margin-bottom:10px"></div><div class="skeleton" style="width:52%"></div></div>`;
  if (!['vehicles', 'settings'].includes(S.view) && !currentVehicle()) {
    if (token === routeToken) root.innerHTML = emptyVehicles();
    return;
  }
  try {
    const html = await VIEWS[S.view]();
    if (token !== routeToken) return;
    root.innerHTML = html;
    relaxNativeValidation(root);
    enhanceDateInputs(root);
  } catch (e) {
    console.error(e);
    if (token !== routeToken) return;
    root.innerHTML = `<div class="card pad"><div class="empty"><div class="ill">${icon('dots')}</div><h4>加载失败</h4><p>${esc(e.message)}</p><button class="btn" data-act="reload">重试</button></div></div>`;
  }
}

function emptyVehicles() {
  return `<div class="card pad" style="margin-top:18px">
    <div class="empty">
      <div class="ill">${icon('car', 'lg')}</div>
      <h4>先添加一辆车</h4>
      <p>建立车辆档案后，就可以记录加油、充电、保养、保险与每一笔用车开销，自动汇总全生命周期成本。</p>
      <button class="btn primary" data-act="add-vehicle">${icon('plus', 'sm')} 添加车辆</button>
    </div>
  </div>`;
}

/* ---------------- components ---------------- */
function progressPct(used, total) {
  if (!total || total <= 0) return 0;
  return clamp((used / total) * 100, 0, 100);
}

function planProgress(p) {
  const v = currentVehicle();
  const cur = v ? num(v.current_mileage) : 0;
  if (p.interval_km && p.last_mileage) {
    return clamp(((cur - num(p.last_mileage)) / num(p.interval_km)) * 100, 0, 100);
  }
  if (p.interval_months && p.last_date) {
    const last = new Date(p.last_date);
    const totalDays = p.interval_months * 30.4;
    const used = (Date.now() - last.getTime()) / 86400000;
    return clamp((used / totalDays) * 100, 0, 100);
  }
  return 0;
}

function bar(pct, tone = '') {
  return `<div class="bar ${tone}"><i style="width:${clamp(pct, 0, 100).toFixed(1)}%"></i></div>`;
}

function tile(k, v, foot = '', cls = '') {
  return `<div class="tile ${cls}"><div class="k">${k}</div><div class="v">${v}</div>${foot ? `<div class="foot">${foot}</div>` : ''}</div>`;
}

/* ---------------- charts ---------------- */
function barChart(items, fmt = money) {
  if (!items || !items.length) return `<div class="empty" style="padding:26px"><p>暂无数据</p></div>`;
  const max = Math.max.apply(null, items.map(i => i.amount).concat([1]));
  return `<div class="chart">${items.map(i => {
    const h = i.amount > 0 ? Math.max(3, (i.amount / max) * 100) : 0;
    const label = i.month ? i.month.slice(5).replace(/^0/, '') + '月' : i.label;
    return `<div class="col" title="${esc(i.month || '')} ${fmt(i.amount)}">
      <div class="stack"><div class="b ${i.amount > 0 ? '' : 'zero'}" style="height:${h}%"></div></div>
      <div class="lbl">${esc(label)}</div></div>`;
  }).join('')}</div>`;
}

function lineChart(points, uid = 'a') {
  if (!points || points.length < 2) return '';
  const w = 600, h = 120, pad = 6;
  const xs = points.map(p => Number(p.end_mileage) || 0);
  const min = Math.min.apply(null, xs), max = Math.max.apply(null, xs);
  const span = max - min || 1;
  const coords = points.map((p, i) => {
    const x = pad + (i / (points.length - 1)) * (w - pad * 2);
    const y = h - pad - ((Number(p.end_mileage) - min) / span) * (h - pad * 2);
    return [x, y];
  });
  const line = coords.map((c, i) => `${i ? 'L' : 'M'}${c[0].toFixed(1)},${c[1].toFixed(1)}`).join(' ');
  const area = line + ` L${coords[coords.length - 1][0].toFixed(1)},${h - pad} L${coords[0][0].toFixed(1)},${h - pad} Z`;
  return `<svg class="line-chart" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
    <defs><linearGradient id="g${uid}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0071e3" stop-opacity=".28"/><stop offset="1" stop-color="#0071e3" stop-opacity="0"/>
    </linearGradient></defs>
    <path d="${area}" fill="url(#g${uid})"/>
    <path class="stroke" d="${line}" vector-effect="non-scaling-stroke"/>
    ${coords.map(c => `<circle class="pt" cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="2.6" vector-effect="non-scaling-stroke"/>`).join('')}
  </svg>`;
}

/* ---------------- dashboard ---------------- */
VIEWS.dashboard = async function viewDashboard() {
  const d = await api(`/vehicles/${S.vid}/dashboard`);
  const v = d.vehicle, st = d.stats;
  const electric = v.energy_type === 'electric';
  const energyLabel = electric ? '平均电耗' : '平均油耗';
  const kmCostLabel = electric ? '每公里电费' : (v.energy_type === 'phev' ? '每公里油电' : '每公里油费');
  const energyUnit = electric ? 'kWh/100km' : 'L/100km';
  const energy = electric ? st.charge : st.fuel;
  const kmCostText = (st.distance_total || 0) > 0 ? `¥${(st.cost_per_km || 0).toFixed(2)}` : '—';
  const monthCost = d.month.cost;

  const upcoming = d.upcoming.length
    ? `<div class="card flush list">${d.upcoming.map(u => upcomingRow(u)).join('')}</div>`
    : `<div class="card pad"><div class="empty" style="padding:26px"><div class="ill">${icon('check')}</div><h4>暂无待办</h4><p>保养、保险与提醒都在计划内，保持好状态。</p></div></div>`;

  const plans = d.plans.length
    ? `<div class="card flush list">${d.plans.map(p => planRow(p)).join('')}</div>`
    : `<div class="card pad"><div class="empty" style="padding:26px"><p>还没有保养计划，去「维修保养」添加机油、滤芯等周期。</p></div></div>`;

  const recent = d.recent_expenses.length
    ? `<div class="card flush list">${d.recent_expenses.map(e => expenseRow(e, false)).join('')}</div>`
    : `<div class="card pad"><div class="empty" style="padding:26px"><p>还没有支出记录，点「记一笔」开始。</p></div></div>`;

  const mileageCard = d.mileage_trend.length >= 2
    ? `<div class="card pad">
        <div class="section-head" style="margin:0 0 12px"><h3>里程趋势</h3><span class="count">最近 ${d.mileage_trend.length} 次记录</span></div>
        ${lineChart(d.mileage_trend, 'dash')}
        <div class="row tiny muted" style="justify-content:space-between;margin-top:6px">
          <span>${esc(d.mileage_trend[0].date)}</span><span>${bigNum(d.mileage_trend[d.mileage_trend.length - 1].end_mileage)} km</span>
        </div>
      </div>`
    : '';

  return `
  <div class="hero">
    <div class="hero-top">
      <div class="hero-title">
        <div class="kicker">${electric ? 'Electric · 纯电' : 'Fuel · 燃油'}</div>
        <h2>${esc(v.brand)} ${esc(v.model)}</h2>
        <div class="meta">
          ${v.year ? `<span>${v.year} 款</span>` : ''}
          ${v.plate ? `<span class="hero-plate">${esc(v.plate)}</span>` : '<span>未上牌</span>'}
          ${v.engine ? `<span>${esc(v.engine)}</span>` : ''}
        </div>
      </div>
      <div class="hero-photo">${v.photo_url ? `<img src="${esc(v.photo_url)}" alt="车辆照片">` : `<div class="ph">${icon('car', 'lg')}</div>`}</div>
    </div>
    <div class="hero-bottom">
      <div class="hero-stat"><div class="k">当前里程</div><div class="v">${bigNum(v.current_mileage)}<small>km</small></div></div>
      <div class="hero-stat"><div class="k">累计养车</div><div class="v">${money(st.running_cost)}</div></div>
      <div class="hero-stat"><div class="k">${kmCostLabel}</div><div class="v">${kmCostText}</div></div>
      <div class="hero-stat"><div class="k">${energyLabel}</div><div class="v">${(energy.consumption || 0).toFixed(1)}<small>${energyUnit}</small></div></div>
    </div>
  </div>

  <div class="grid g4" style="margin-top:16px">
    ${tile('本月支出', money(monthCost), `${d.month.count} 笔记录`)}
    ${tile('累计总花费', money(st.total_cost), '含购车成本')}
    ${tile('累计保养', money(st.maintenance_cost), '维修与保养')}
    ${tile(electric ? '累计充电' : '累计加油', money(electric ? st.charge_cost : st.fuel_cost), `共 ${electric ? st.charge.count : st.fuel.count} 次`)}
  </div>

  <div class="quick-actions" style="margin-top:16px">
    <button class="quick" data-act="add-expense"><span class="ic">${icon('plus')}</span>记一笔</button>
    <button class="quick" data-act="add-maintenance"><span class="ic green">${icon('wrench')}</span>保养</button>
    <button class="quick" data-act="add-mileage"><span class="ic orange">${icon('gauge')}</span>里程</button>
    <button class="quick" data-act="nav" data-view="stats"><span class="ic purple">${icon('chart')}</span>报表</button>
    <button class="quick" data-act="nav" data-view="vehicles"><span class="ic">${icon('car')}</span>档案</button>
  </div>

  <div class="section">
    <div class="section-head"><h3>待处理事项</h3><span class="count">${d.upcoming.length} 项</span><span class="spacer"></span>
      <button class="btn ghost sm" data-act="nav" data-view="reminders">全部 ${icon('chevron', 'sm')}</button></div>
    ${upcoming}
  </div>

  <div class="section">
    <div class="grid g2">
      <div>
        <div class="section-head"><h3>保养计划</h3><span class="count">按里程或时间</span><span class="spacer"></span>
          <button class="btn ghost sm" data-act="nav" data-view="maintenance">管理</button></div>
        ${plans}
      </div>
      <div>
        <div class="section-head"><h3>最近支出</h3><span class="count">${money(monthCost)} 本月</span><span class="spacer"></span>
          <button class="btn ghost sm" data-act="nav" data-view="expenses">全部</button></div>
        ${recent}
      </div>
    </div>
  </div>

  ${mileageCard ? `<div class="section">${mileageCard}</div>` : ''}

  <div class="section">
    <div class="grid g2">
      <div class="card pad">
        <div class="section-head" style="margin:0 0 10px"><h3>燃油经济性</h3><span class="spacer"></span>${st.fuel.priced_count && st.fuel.priced_count < st.fuel.count ? `<span class="count">均价按 ${st.fuel.priced_count} 笔含单价记录</span>` : ''}</div>
        <div class="kv">
          <div><div class="k">累计加油</div><div class="v mono">${st.fuel.volume.toFixed(1)} L</div></div>
          <div><div class="k">平均油价</div><div class="v mono">¥${(st.fuel.unit_price || 0).toFixed(2)}/L</div></div>
          <div><div class="k">平均油耗</div><div class="v mono">${(st.fuel.consumption || 0).toFixed(2)} L/100km</div></div>
          <div><div class="k">每公里油费</div><div class="v mono">¥${(st.fuel.cost_per_km || 0).toFixed(2)}</div></div>
        </div>
      </div>
      <div class="card pad">
        <div class="section-head" style="margin:0 0 10px"><h3>充电统计</h3><span class="spacer"></span>${st.charge.priced_count && st.charge.priced_count < st.charge.count ? `<span class="count">均价按 ${st.charge.priced_count} 笔含单价记录</span>` : ''}</div>
        <div class="kv">
          <div><div class="k">累计充电</div><div class="v mono">${st.charge.volume.toFixed(1)} kWh</div></div>
          <div><div class="k">平均电价</div><div class="v mono">¥${(st.charge.unit_price || 0).toFixed(2)}/kWh</div></div>
          <div><div class="k">平均电耗</div><div class="v mono">${(st.charge.consumption || 0).toFixed(2)} kWh/100km</div></div>
          <div><div class="k">每公里电费</div><div class="v mono">¥${(st.charge.cost_per_km || 0).toFixed(2)}</div></div>
        </div>
      </div>
    </div>
  </div>`;
};

function upcomingRow(u) {
  const map = {
    plan: ['wrench', 'purple'], fixed: ['shield', 'orange'], insurance: ['shield', 'blue'],
    reminder: ['bell', 'blue'], tire: ['tire', 'green'], part: ['wrench', 'green'],
  };
  const pair = map[u.type] || ['bell', ''];
  const due = u.type === 'plan'
    ? ''
    : ((u.remaining_days !== null && u.remaining_days !== undefined)
      ? daysText(u.remaining_days)
      : ((u.remaining_km !== null && u.remaining_km !== undefined) ? `${Math.round(u.remaining_km)} km` : ''));
  return `<div class="list-row" data-act="goto-type" data-type="${u.type}" style="cursor:pointer">
    <div class="cat-icon ${pair[1]}">${icon(pair[0])}</div>
    <div class="grow"><div class="t">${esc(u.title)} ${statusBadge(u.status)}</div><div class="d">${esc(u.subtitle || '')}</div></div>
    <div class="tiny muted" style="text-align:right">${esc(due)}</div>
  </div>`;
}

function planRow(p) {
  const pct = planProgress(p);
  const tone = pct >= 100 ? 'red' : pct >= 80 ? 'orange' : '';
  return `<div class="list-row">
    <div class="cat-icon purple">${icon('wrench')}</div>
    <div class="grow">
      <div class="t">${esc(p.name)} ${statusBadge(p.status)}</div>
      <div class="d">${p.next_mileage ? `下次 ${bigNum(p.next_mileage)} km` : '未设里程'}${p.next_date ? ` · ${esc(p.next_date)}` : ''}</div>
      <div style="margin-top:6px">${bar(pct, tone)}</div>
    </div>
    <div class="tiny muted">${p.remaining_km !== null ? Math.round(p.remaining_km) + ' km' : ''}${p.remaining_days !== null ? ' · ' + p.remaining_days + '天' : ''}</div>
  </div>`;
}

function expenseRow(e, actions = true) {
  const c = catOf(e.category);
  const unit = e.category === 'charge' ? 'kWh' : 'L';
  const extra = [];
  if (e.mileage) extra.push(bigNum(e.mileage) + ' km');
  if (e.volume) extra.push(`${Number(Number(e.volume).toFixed(2))} ${unit}`);
  if (e.unit_price) extra.push(`¥${Number(Number(e.unit_price).toFixed(3))}/${unit}`);
  if (e.energy && e.energy.distance) extra.push(`行驶 ${bigNum(e.energy.distance)} km`);
  if (e.energy && e.energy.consumption) extra.push(`${e.energy.consumption} ${unit}/100km`);
  if (e.merchant) extra.push(e.merchant);
  if (e.note) extra.push(e.note);
  return `<div class="list-row">
    <div class="cat-icon ${c.tone}">${icon(c.icon)}</div>
    <div class="grow">
      <div class="t">${esc(c.label)} ${e.fuel_grade ? `<span class="badge">${esc(e.fuel_grade)}</span>` : ''}</div>
      <div class="d">${esc(e.date)}${extra.length ? ' · ' + esc(extra.join(' · ')) : ''}</div>
    </div>
    <div class="amt">${money(e.amount, 2)}</div>
    ${actions ? `<div class="actions">
      <button class="icon-btn" data-act="edit-expense" data-id="${e.id}" title="编辑">${icon('edit', 'sm')}</button>
      <button class="icon-btn danger" data-act="del-expense" data-id="${e.id}" title="删除">${icon('trash', 'sm')}</button>
    </div>` : ''}
  </div>`;
}

/* ---------------- expenses ---------------- */
VIEWS.expenses = async function viewExpenses() {
  const f = S.exp;
  const qs = new URLSearchParams({ category: f.category, start: f.start, end: f.end, q: f.q, sort: f.sort, limit: '300' });
  const d = await api(`/vehicles/${S.vid}/expenses?` + qs.toString());

  const catTotals = d.category_totals || {};
  const grand = d.grand || { count: 0, total: 0 };
  const allChip = `<button class="chip ${!f.category ? 'active' : ''}" data-act="exp-cat" data-value="">全部${briefMoney(grand.total) ? `<b class="n">${briefMoney(grand.total)}</b>` : ''}</button>`;
  const chips = [allChip]
    .concat(EXP_CATS.map(c => {
      const t = catTotals[c.key];
      const amt = t && t.total > 0 ? `<b class="n">${briefMoney(t.total)}</b>` : '';
      return `<button class="chip ${f.category === c.key ? 'active' : ''}" data-act="exp-cat" data-value="${c.key}">${icon(c.icon, 'sm')} ${c.label}${amt}</button>`;
    })).join('');

  const activeCat = f.category ? catOf(f.category) : null;
  const share = activeCat && grand.total > 0 ? Math.round(d.summary.total / grand.total * 100) : 0;
  const headSub = activeCat
    ? `${esc(activeCat.label)} · 共 ${d.summary.count} 笔 · 合计 ${money(d.summary.total, 2)}${share ? ` · 占全部 ${share}%` : ''}`
    : `共 ${d.summary.count} 笔 · 合计 ${money(d.summary.total, 2)}`;

  return `
  <div class="page-head">
    <div><h2>日常开销</h2><p>${headSub}</p></div>
    <div class="spacer"></div>
    <button class="btn primary" data-act="add-expense">${icon('plus', 'sm')} 记一笔</button>
  </div>

  <div class="card pad" style="padding:14px 16px">
    <div class="chips" style="margin-bottom:10px">${chips}</div>
    <div class="row wrap" style="gap:8px">
      <label class="field" style="flex:1;min-width:130px"><span>开始日期</span><input type="date" data-filter="exp-start" value="${esc(f.start)}"></label>
      <label class="field" style="flex:1;min-width:130px"><span>结束日期</span><input type="date" data-filter="exp-end" value="${esc(f.end)}"></label>
      <label class="field" style="flex:1.3;min-width:150px"><span>搜索商家 / 备注</span><input type="text" data-filter="exp-q" value="${esc(f.q)}" placeholder="输入后回车"></label>
      <label class="field" style="min-width:120px"><span>排序</span><select data-filter="exp-sort">
        <option value="date_desc" ${f.sort === 'date_desc' ? 'selected' : ''}>日期从新到旧</option>
        <option value="date_asc" ${f.sort === 'date_asc' ? 'selected' : ''}>日期从旧到新</option>
        <option value="amount_desc" ${f.sort === 'amount_desc' ? 'selected' : ''}>金额从高到低</option>
        <option value="amount_asc" ${f.sort === 'amount_asc' ? 'selected' : ''}>金额从低到高</option>
        <option value="mileage_desc" ${f.sort === 'mileage_desc' ? 'selected' : ''}>里程从高到低</option>
      </select></label>
    </div>
  </div>

  <div class="section">
    <div class="card flush list">
      ${d.items.length ? d.items.map(e => expenseRow(e, true)).join('') : `<div class="empty" style="padding:44px 24px"><div class="ill">${icon('wallet')}</div><h4>没有符合条件的记录</h4><p>换个筛选条件，或记录一笔新的支出。</p></div>`}
    </div>
  </div>`;
};
