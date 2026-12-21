"use strict";
// PIXIU 貔貅:现有资金与投资管理。所有数据只存在这台设备的浏览器里(IndexedDB),不上传任何地方。
(() => {
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = n => String(n).padStart(2, "0");
const iso = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const today = () => iso(new Date());
const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const num = v => { const x = parseFloat(String(v ?? "").replace(/[,$¥\s]/g, "")); return isFinite(x) ? x : 0; };
const r2 = x => Math.round(x * 100) / 100;

const KINDS = { chk: "活期/支票", sav: "储蓄/高息", cd: "定期 CD", brk: "券商", ret: "退休 401k/IRA", cry: "加密", oth: "其他" };
const INVEST = new Set(["brk", "ret", "cry", "oth"]);
const HTYPES = ["股票", "ETF", "基金", "债券", "加密", "其他"];
const TX = { in: "存入", out: "取出", int: "利息", div: "分红", buy: "买入", sell: "卖出", xfer: "转账" };
const CLS = { 现金: "#c9952f", 定期: "#e3c27a", 股票: "#8a3b2a", ETF: "#b85c3c", 基金: "#6e5a9e", 债券: "#4f7f6a", 加密: "#3f6fa0", 其他: "#9a8f7a" };
const CURS = { USD: "$", CNY: "¥" };

const blank = () => ({ app: "jiadi", v: 1, accts: [], hold: [], txs: [], recs: [], snaps: {}, set: { fx: { CNY: 7.2 }, hide: false, theme: "auto", lastBak: "", lastRec: "" } });
let S = blank(), view = "home", ui = { acct: null, txm: "", undo: null };

// ---------- 存储 ----------
let db = null;
const idb = () => new Promise((ok, no) => { const r = indexedDB.open("jiadi", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const load = () => new Promise(ok => { const q = db.transaction("kv").objectStore("kv").get("state"); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); });
let saving = Promise.resolve();
function save() {
  snap();
  const data = JSON.parse(JSON.stringify(S));
  saving = saving.then(() => new Promise(ok => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(data, "state"); t.oncomplete = ok; t.onerror = () => { toast("保存失败,请导出备份"); ok(); }; }));
}

// ---------- 计算 ----------
const acct = id => S.accts.find(a => a.id === id);
const fx = cur => cur === "USD" || !cur ? 1 : (num(S.set.fx[cur]) || 1);
const usd = (x, cur) => x / fx(cur);
const fmt = (x, cur = "USD", dp = 2) => { const neg = x < 0; const s = Math.abs(x).toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp }); return (neg ? "-" : "") + (CURS[cur] || cur + " ") + s; };
const M = (x, cur, dp) => `<span class="money n">${fmt(x, cur, dp)}</span>`;
const sgn = (x, cur, dp) => `<span class="money n ${x > 0.005 ? "good" : x < -0.005 ? "bad" : ""}">${x > 0.005 ? "+" : ""}${fmt(x, cur, dp)}</span>`;
const pct = x => isFinite(x) ? (x > 0 ? "+" : "") + (x * 100).toFixed(1) + "%" : "";
const hv = h => h.qty * h.price;
const holdsOf = id => S.hold.filter(h => h.acct === id && h.qty > 1e-9);
const acctVal = a => a.cash + holdsOf(a.id).reduce((s, h) => s + hv(h), 0);
function totals() {
  const t = { nw: 0, cash: 0, cd: 0, inv: 0, cost: 0, cls: {} };
  const add = (k, v) => t.cls[k] = (t.cls[k] || 0) + v;
  for (const a of S.accts) {
    if (a.closed) continue;
    const c = usd(a.cash, a.cur);
    if (a.kind === "cd") { t.cd += c; add("定期", c); } else { t.cash += c; add("现金", c); }
    for (const h of holdsOf(a.id)) { const v = usd(hv(h), a.cur); t.inv += v; t.cost += usd(h.cost, a.cur); add(h.type || "其他", v); }
  }
  t.nw = t.cash + t.cd + t.inv; t.gain = t.inv - t.cost;
  return t;
}
function snap() { const t = totals(); S.snaps[today().slice(0, 7)] = { nw: r2(t.nw), inv: r2(t.inv), cash: r2(t.cash + t.cd) }; }
function income(year) {
  const o = { int: 0, div: 0, gain: 0 };
  for (const t of S.txs) { if (!t.date.startsWith(year)) continue; const a = acct(t.acct); const cur = a ? a.cur : "USD"; if (t.kind === "int") o.int += usd(t.amt, cur); if (t.kind === "div") o.div += usd(t.amt, cur); if (t.kind === "sell") o.gain += usd(t.gain || 0, cur); }
  return o;
}

// ---------- 交易 ----------
function findHold(acctId, sym) { return S.hold.find(h => h.acct === acctId && h.sym === sym); }
function apply(t, sign) {
  const a = acct(t.acct); if (!a) return;
  if (t.kind === "in" || t.kind === "int" || t.kind === "div") a.cash = r2(a.cash + sign * t.amt);
  else if (t.kind === "out") a.cash = r2(a.cash - sign * t.amt);
  else if (t.kind === "xfer") { a.cash = r2(a.cash - sign * t.amt); const b = acct(t.to); if (b) b.cash = r2(b.cash + sign * (t.amt2 || t.amt)); }
  else if (t.kind === "buy" || t.kind === "sell") {
    let h = findHold(t.acct, t.sym);
    if (!h) { h = { id: uid(), acct: t.acct, sym: t.sym, name: t.hname || "", type: t.htype || "股票", qty: 0, cost: 0, price: t.qty ? t.amt / t.qty : 0, pdate: t.date }; S.hold.push(h); }
    const buy = (t.kind === "buy") === (sign > 0);
    if (t.kind === "buy") { h.qty += sign * t.qty; h.cost = r2(h.cost + sign * t.amt); }
    else if (sign > 0) { const basis = h.qty > 0 ? h.cost * Math.min(1, t.qty / h.qty) : 0; t.basis = r2(basis); t.gain = r2(t.amt - basis); h.qty -= t.qty; h.cost = r2(h.cost - basis); }
    else { h.qty += t.qty; h.cost = r2(h.cost + (t.basis || 0)); }
    if (Math.abs(h.qty) < 1e-9) { h.qty = 0; h.cost = 0; }
    if (!t.nocash) a.cash = r2(a.cash + (buy ? -t.amt : t.amt));
    if (!h.pdate || t.date >= h.pdate) { if (t.qty) { h.price = t.amt / t.qty; h.pdate = t.date; } }
  }
}

// ---------- 界面骨架 ----------
const IC = {
  home: '<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1Z"/>',
  accts: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10.5h18M7 15h4"/>',
  txs: '<path d="M6 3.5h12a1.500 1.500 0 0 1 1.500 1.500v15.500H6.500A2 2 0 0 1 4.500 18.500V5A1.500 1.500 0 0 1 6 3.500ZM9 8.500h6.500M9 12.500h6.500"/>',
  set: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100"/>'
};
const TABS = [["home", "总览"], ["accts", "账户"], ["txs", "流水"], ["set", "设置"]];
function nav() { $("#nav").innerHTML = TABS.map(([k, l]) => `<button data-go="${k}" class="${(view === k || ((view === "acct" || view === "rec") && k === "accts")) ? "on" : ""}"><svg viewBox="0 0 24 24">${IC[k]}</svg>${l}</button>`).join(""); }
function render() {
  document.documentElement.dataset.theme = S.set.theme === "auto" ? "" : S.set.theme;
  document.body.classList.toggle("hide", !!S.set.hide);
  nav();
  $("#app").innerHTML = ({ home: vHome, accts: vAccts, acct: vAcct, txs: vTxs, set: vSet, rec: vRec })[view]();
}
function go(v, id) { view = v; if (id) ui.acct = id; render(); scrollTo(0, 0); }

// ---------- 总览 ----------
function vHome() {
  if (!S.accts.length) return `<section><h1>PIXIU 貔貅</h1><div class="box"><h2>先把钱都放进来</h2><p class="m">按账户记:活期、高息储蓄、定期、券商、401k/IRA、加密都可以。现金写余额,投资写持仓(代码、股数、成本),以后更新价格就能看到总资产和盈亏。</p><p class="m">数据只存在这台设备里,不会上传。记得在「设置」里定期导出备份。</p><button class="k" data-act="newAcct">添加第一个账户</button></div></section>`;
  const t = totals(), y = today().slice(0, 4), inc = income(y);
  const cls = Object.entries(t.cls).filter(([, v]) => v > 0.005).sort((a, b) => b[1] - a[1]);
  const pos = cls.reduce((s, [, v]) => s + v, 0) || 1;
  const notes = reminders();
  return `<section>
  <div class="hero"><div class="row sp"><span class="m">总资产(美元)</span><button data-act="hide">${S.set.hide ? "显示金额" : "隐藏金额"}</button></div>
    <div class="big">${M(t.nw, "USD", 0)}</div>
    <div class="m">${monthDelta()}</div></div>
  <div class="kpi"><div><span class="m">现金</span><b>${M(t.cash, "USD", 0)}</b></div><div><span class="m">定期</span><b>${M(t.cd, "USD", 0)}</b></div><div><span class="m">投资</span><b>${M(t.inv, "USD", 0)}</b></div></div>
  </section>
  ${notes.length ? `<section><div class="box">${notes.map(n => `<p class="${n[0]}">${n[1]}</p>`).join("")}</div></section>` : ""}
  <section><div class="row sp"><h2>资产分布</h2></div><div class="box"><div class="bar">${cls.map(([k, v]) => `<i style="width:${v / pos * 100}%;background:${CLS[k] || CLS.其他}" title="${k}"></i>`).join("")}</div>
    ${cls.map(([k, v]) => `<div class="li"><div><span class="dot" style="background:${CLS[k] || CLS.其他}"></span>${k}</div><div>${M(v, "USD", 0)} <span class="m">${(v / pos * 100).toFixed(1)}%</span></div></div>`).join("")}</div></section>
  ${t.inv > 0 ? `<section><div class="row sp"><h2>投资</h2><button class="t" data-act="prices">更新价格</button></div><div class="box">
    <div class="li"><div>浮动盈亏</div><div>${sgn(t.gain, "USD")} <span class="m">${pct(t.gain / t.cost)}</span></div></div>
    <div class="li"><div>${y} 年利息</div><div>${M(inc.int)}</div></div>
    <div class="li"><div>${y} 年分红</div><div>${M(inc.div)}</div></div>
    <div class="li"><div>${y} 年已实现盈亏</div><div>${sgn(inc.gain)}</div></div>
    ${topHold()}</div></section>` : ""}
  <section><h2>走势</h2><div class="box">${chart()}</div></section>`;
}
function monthDelta() {
  const ks = Object.keys(S.snaps).sort(); if (ks.length < 2) return "每月自动记一次,下个月起能看到变化";
  const a = S.snaps[ks[ks.length - 2]].nw, b = S.snaps[ks[ks.length - 1]].nw;
  return `比上月 ${sgn(b - a, "USD", 0)} ${a ? pct((b - a) / a) : ""}`;
}
function topHold() {
  const hs = S.hold.filter(h => h.qty > 1e-9).map(h => { const a = acct(h.acct); return { ...h, v: usd(hv(h), a && a.cur), c: usd(h.cost, a && a.cur) }; });
  const by = {}; for (const h of hs) { const k = h.sym; by[k] = by[k] || { sym: k, name: h.name, v: 0, c: 0 }; by[k].v += h.v; by[k].c += h.c; }
  const top = Object.values(by).sort((a, b) => b.v - a.v).slice(0, 8); if (!top.length) return "";
  return `<h3 style="margin-top:6px">最大持仓</h3>` + top.map(h => `<div class="li"><div><b>${esc(h.sym)}</b> <span class="m">${esc(h.name)}</span></div><div>${M(h.v, "USD", 0)}<br><span class="m">${sgn(h.v - h.c, "USD", 0)} ${pct((h.v - h.c) / h.c)}</span></div></div>`).join("");
}
function reminders() {
  const out = [], d = today();
  for (const a of S.accts) if (!a.closed && a.kind === "cd" && a.mature) { const n = days(d, a.mature); if (n <= 45) out.push(["warn", n < 0 ? `${esc(a.name)} 已于 ${a.mature} 到期,记得续存或转出` : `${esc(a.name)} 还有 ${n} 天到期(${a.mature})`]); }
  const old = S.hold.filter(h => h.qty > 1e-9 && (!h.pdate || days(h.pdate, d) > 14));
  if (old.length) out.push(["m", `${old.length} 个持仓的价格超过两周没更新 · <button class="t" data-act="prices">去更新</button>`]);
  if (S.accts.length && (S.set.lastRec || "").slice(0, 7) !== d.slice(0, 7)) out.push(["m", `${S.set.lastRec ? "上次对账是 " + S.set.lastRec : "这个月还没对账"} · <button class="t" data-go="rec">去对账</button>`]);
  if (!S.set.lastBak || days(S.set.lastBak, d) > 30) out.push([S.set.lastBak ? "m" : "warn", `${S.set.lastBak ? "上次备份是 " + S.set.lastBak : "还没有备份过。注意:删除主屏幕图标或清除 Safari 数据会把这里的记录一起删掉"} · <button class="t" data-act="export">现在导出</button>`]);
  return out;
}
function chart() {
  const ks = Object.keys(S.snaps).sort().slice(-24);
  if (ks.length < 2) return `<p class="empty">每个月会自动记下总资产,攒两个月就能看到走势。</p>`;
  const vs = ks.map(k => S.snaps[k].nw), lo = Math.min(...vs), hi = Math.max(...vs), W = 600, H = 150, span = hi - lo || 1;
  const x = i => 4 + i * (W - 8) / (ks.length - 1), yy = v => 22 + (H - 30) * (1 - (v - lo) / span);
  const pts = vs.map((v, i) => `${x(i).toFixed(1)},${yy(v).toFixed(1)}`).join(" ");
  const k = v => Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(2) + "M" : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(0) + "k" : v.toFixed(0);
  const step = Math.ceil(ks.length / 6);
  const lab = ks.map((m, i) => (i === 0 || i === ks.length - 1 || i % step === 0) && !(i !== ks.length - 1 && ks.length - 1 - i < step / 2 && i !== 0) ? `<span class="xl" style="left:${(x(i) / W * 100).toFixed(1)}%">${m.slice(5) === "01" || i === 0 ? m.slice(2, 4) + "年" : ""}${+m.slice(5)}月</span>` : "").join("");
  return `<div class="chw money"><span class="yl" style="top:0">$${k(hi)}</span><span class="yl" style="top:${yy(lo) - 20}px;left:auto;right:0">$${k(lo)}</span><svg class="ch" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="总资产走势"><polyline points="${x(0)},${H} ${pts} ${x(ks.length - 1)},${H}" fill="color-mix(in srgb,var(--pri) 14%,transparent)" stroke="none"/><polyline points="${pts}" fill="none" stroke="var(--pri)" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>${lab}</div>`;
}

// ---------- 账户 ----------
function vAccts() {
  const groups = Object.keys(KINDS).map(k => [k, S.accts.filter(a => a.kind === k && !a.closed)]).filter(g => g[1].length);
  const closed = S.accts.filter(a => a.closed);
  return `<section><div class="row sp"><h1>账户</h1><button class="k" data-act="newAcct">添加账户</button></div>
  ${groups.length ? "" : `<p class="empty">还没有账户</p>`}
  ${groups.map(([k, as]) => `<div class="box"><div class="row sp"><h3>${KINDS[k]}</h3><span class="m">${M(as.reduce((s, a) => s + usd(acctVal(a), a.cur), 0), "USD", 0)}</span></div>
    ${as.map(a => `<div class="li acc" data-open="${a.id}"><div><b>${esc(a.name)}</b>${a.cur !== "USD" ? `<span class="tag">${a.cur}</span>` : ""}<br><span class="m">${esc(a.inst || "")}${a.rate ? ` · ${a.rate}%` : ""}${a.mature ? ` · ${a.mature} 到期` : ""}${holdsOf(a.id).length ? ` · ${holdsOf(a.id).length} 个持仓` : ""}</span></div><div>${M(acctVal(a), a.cur)}</div></div>`).join("")}</div>`).join("")}
  <div class="row">${S.accts.length ? `<button class="soft" data-go="rec">月度对账</button>` : ""}${S.hold.some(h => h.qty > 1e-9) ? `<button class="soft" data-act="prices">更新全部价格</button>` : ""}</div>
  ${closed.length ? `<details><summary class="m">已关闭的账户(${closed.length})</summary><div class="box">${closed.map(a => `<div class="li acc" data-open="${a.id}"><div>${esc(a.name)}</div><div class="m">已关闭</div></div>`).join("")}</div></details>` : ""}
  </section>`;
}
function vAcct() {
  const a = acct(ui.acct); if (!a) { view = "accts"; return vAccts(); }
  const hs = holdsOf(a.id), hv0 = hs.reduce((s, h) => s + hv(h), 0), hc = hs.reduce((s, h) => s + h.cost, 0);
  const txs = S.txs.filter(t => t.acct === a.id || t.to === a.id).sort((x, y) => y.date.localeCompare(x.date) || y.id.localeCompare(x.id)).slice(0, 30);
  const est = a.rate && a.cash > 0 ? `<p class="m">按 ${a.rate}% 年利率,一年约 ${M(a.cash * a.rate / 100, a.cur)} 利息</p>` : "";
  return `<section><div class="row"><button class="t" data-go="accts">‹ 账户</button></div>
  <div class="row sp"><div><h1>${esc(a.name)}</h1><p class="m">${KINDS[a.kind]}${a.inst ? " · " + esc(a.inst) : ""}${a.cur !== "USD" ? " · " + a.cur : ""}</p></div><button class="soft" data-act="editAcct">编辑</button></div>
  <div class="box"><div class="li"><div>${INVEST.has(a.kind) ? "现金余额" : "余额"}</div><div><b>${M(a.cash, a.cur)}</b> <button class="t" data-act="setCash">校准</button></div></div>
    ${hs.length ? `<div class="li"><div>持仓市值</div><div><b>${M(hv0, a.cur)}</b><br>${sgn(hv0 - hc, a.cur)} <span class="m">${pct((hv0 - hc) / hc)}</span></div></div><div class="li"><div>合计</div><div><b>${M(a.cash + hv0, a.cur)}</b></div></div>` : ""}
    ${est}${a.mature ? `<p class="m">${a.mature} 到期</p>` : ""}${a.note ? `<p class="m">${esc(a.note)}</p>` : ""}
    <div class="row"><button class="k" data-act="newTx">记一笔</button>${INVEST.has(a.kind) || hs.length ? `<button class="soft" data-act="newHold">添加持仓</button>` : ""}<button class="soft" data-act="newRec">定期存入</button></div></div>
  ${INVEST.has(a.kind) && !hs.length ? `<div class="box"><h3>这个账户里有股票、ETF 或基金吗?</h3><p class="m">按「代码 + 股数」记成持仓,更新价格后市值和盈亏会自动算。只记现金的话可以忽略。</p><button class="soft" data-act="newHold">添加持仓</button></div>` : ""}
  </section>
  ${recsOf(a.id).length ? `<section><h2>定期存入</h2><div class="box">${recsOf(a.id).map(r => `<div class="li acc" data-rec="${r.id}"><div>${FREQ[r.every]} ${M(r.amt, a.cur)}${r.note ? ` <span class="m">${esc(r.note)}</span>` : ""}<br><span class="m">下次 ${r.next}${r.paused ? " · 已暂停" : ""}</span></div><div class="m">编辑</div></div>`).join("")}<p class="m">到日子会自动记一笔存入,余额自己涨。投资涨跌请每季度按对账单校准一次。</p></div></section>` : ""}
  ${hs.length ? `<section><div class="row sp"><h2>持仓</h2><button class="t" data-act="prices">更新价格</button></div><div class="box">${hs.map(h => { const v = hv(h); return `<div class="li acc" data-hold="${h.id}"><div><b>${esc(h.sym)}</b><span class="tag">${esc(h.type)}</span><br><span class="m">${esc(h.name)} ${+h.qty.toFixed(6)} 股 · 现价 ${fmt(h.price, a.cur, h.price < 10 ? 4 : 2)}${h.pdate ? ` · ${+h.pdate.slice(5, 7)}/${+h.pdate.slice(8)}` : ""}</span></div><div>${M(v, a.cur)}<br><span class="m">${sgn(v - h.cost, a.cur)} ${pct((v - h.cost) / h.cost)}</span></div></div>`; }).join("")}</div></section>` : ""}
  <section><h2>最近流水</h2><div class="box">${txs.length ? txs.map(txRow).join("") : `<p class="empty">还没有记录</p>`}</div></section>`;
}

// ---------- 流水 ----------
function txRow(t) {
  const a = acct(t.acct), cur = a ? a.cur : "USD", b = t.to && acct(t.to);
  const what = t.kind === "buy" || t.kind === "sell" ? `${TX[t.kind]} ${esc(t.sym)} ${+(+t.qty).toFixed(6)} 股` : t.kind === "xfer" ? `转账到 ${esc(b ? b.name : "?")}` : TX[t.kind];
  const minus = t.kind === "out" || t.kind === "xfer" || (t.kind === "buy" && !t.nocash);
  const into = t.kind === "xfer" && t.to === ui.acct && view === "acct";
  return `<div class="li acc" data-tx="${t.id}"><div>${into ? `从 ${esc(a ? a.name : "?")} 转入` : what}<br><span class="m">${t.date} · ${esc(a ? a.name : "已删除账户")}${t.note ? " · " + esc(t.note) : ""}</span></div><div><span class="money n ${minus && !into ? "" : "good"}">${minus && !into ? "-" : "+"}${fmt(into ? (t.amt2 || t.amt) : t.amt, into ? b.cur : cur)}</span>${t.kind === "sell" && t.gain != null ? `<br><span class="m">盈亏 ${sgn(t.gain, cur)}</span>` : ""}</div></div>`;
}
function vTxs() {
  const ms = [...new Set(S.txs.map(t => t.date.slice(0, 7)))].sort().reverse();
  if (!ui.txm || !ms.includes(ui.txm)) ui.txm = ms[0] || "";
  const list = S.txs.filter(t => t.date.startsWith(ui.txm)).sort((x, y) => y.date.localeCompare(x.date) || y.id.localeCompare(x.id));
  const y = today().slice(0, 4), inc = income(y);
  return `<section><div class="row sp"><h1>流水</h1>${S.accts.length ? `<button class="k" data-act="newTx">记一笔</button>` : ""}</div>
  <div class="kpi"><div><span class="m">${y} 利息</span><b>${M(inc.int, "USD", 0)}</b></div><div><span class="m">${y} 分红</span><b>${M(inc.div, "USD", 0)}</b></div><div><span class="m">已实现</span><b>${sgn(inc.gain, "USD", 0)}</b></div></div>
  ${ms.length ? `<div class="chips">${ms.map(m => `<button data-txm="${m}" class="${m === ui.txm ? "on" : ""}">${m.slice(0, 4)}.${+m.slice(5)}</button>`).join("")}</div>` : ""}
  <div class="box">${list.length ? list.map(txRow).join("") : `<p class="empty">还没有流水。存钱、取钱、买卖、利息分红都可以记在这里,余额和持仓会自动跟着变。</p>`}</div></section>`;
}

// ---------- 设置 ----------
function vSet() {
  return `<section><h1>设置</h1>
  <div class="box"><h3>汇率</h3><p class="m">人民币账户会按这个汇率折算成美元计入总资产。</p><label class="f">1 美元 = 多少人民币<input id="fxCNY" inputmode="decimal" value="${esc(S.set.fx.CNY)}"></label><button class="soft" data-act="saveFx">保存汇率</button></div>
  <div class="box"><h3>外观</h3><div class="chips">${[["auto", "跟随系统"], ["light", "浅色"], ["dark", "深色"]].map(([k, l]) => `<button data-theme="${k}" class="${S.set.theme === k ? "on" : ""}">${l}</button>`).join("")}</div></div>
  <div class="box"><h3>备份</h3><p class="m">数据只在这台设备里。<b>在 iPhone 上,删除主屏幕图标会同时删除全部记录</b>;换手机、清浏览器数据之前也一定要先导出备份。导出的文件存到「文件」App 或 iCloud。${S.set.lastBak ? "上次导出:" + S.set.lastBak : ""}</p>
    <div class="row"><button class="k" data-act="export">导出备份</button><label class="soft" style="display:inline-flex;align-items:center;min-height:44px;padding:8px 16px;border-radius:22px;background:var(--soft);cursor:pointer">导入备份<input type="file" id="imp" accept=".json,application/json" hidden></label></div></div>
  <div class="box"><h3>清空</h3><p class="m">删除这台设备上的全部账户、持仓和流水。</p><button class="x" data-act="wipe">清空全部数据</button></div>
  <p class="m">PIXIU 貔貅 · 只进不出,数据不离开你的设备</p></section>`;
}

// ---------- 弹窗表单 ----------
let onSubmit = null;
function dlg(title, body, submit, extra = "") {
  const d = $("#dlg");
  d.innerHTML = `<form><h2>${title}</h2>${body}<div class="row sp">${extra}<span class="row" style="margin-left:auto"><button type="button" data-act="close">取消</button><button class="k" value="ok">保存</button></span></div></form>`;
  onSubmit = submit; d.showModal();
  const f = d.querySelector("input:not([type=hidden]),select"); if (f && matchMedia("(hover:hover)").matches) f.focus();
}
const fv = n => { const e = $("#dlg").querySelector(`[name="${n}"]`); return e ? (e.type === "checkbox" ? e.checked : e.value.trim()) : ""; };
const opt = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}"${k === v ? " selected" : ""}>${l}</option>`).join("");
const acctOpts = (v, skip) => S.accts.filter(a => !a.closed && a.id !== skip).map(a => `<option value="${a.id}"${a.id === v ? " selected" : ""}>${esc(a.name)}${a.cur !== "USD" ? " (" + a.cur + ")" : ""}</option>`).join("");

function acctForm(a) {
  const e = a || { kind: "chk", cur: "USD", cash: 0 };
  dlg(a ? "编辑账户" : "添加账户", `
  <label class="f">名字<input name="name" required value="${esc(e.name)}" placeholder="例:Chase 活期、Marcus 高息、Fidelity"></label>
  <div class="g2"><label class="f">类型<select name="kind">${opt(KINDS, e.kind)}</select></label><label class="f">币种<select name="cur">${opt({ USD: "美元 USD", CNY: "人民币 CNY" }, e.cur)}</select></label></div>
  <label class="f">机构(可不填)<input name="inst" value="${esc(e.inst)}" placeholder="银行或券商名"></label>
  ${a ? "" : `<label class="f">当前现金余额<input name="cash" inputmode="decimal" value="" placeholder="0"></label>`}
  <div class="g2"><label class="f">年利率 %(可不填)<input name="rate" inputmode="decimal" value="${esc(e.rate || "")}" placeholder="例:4.2"></label><label class="f">到期日(定期用)<input type="date" name="mature" value="${esc(e.mature || "")}"></label></div>
  <label class="f">备注<input name="note" value="${esc(e.note)}"></label>
  ${a ? `<label class="row"><input type="checkbox" name="closed" ${a.closed ? "checked" : ""} style="width:22px;min-height:0">已关闭(不计入总资产)</label>` : ""}`,
  () => {
    if (!fv("name")) return "请填名字";
    const o = a || { id: uid(), cash: num(fv("cash")) };
    Object.assign(o, { name: fv("name"), kind: fv("kind"), cur: fv("cur"), inst: fv("inst"), rate: fv("rate") ? num(fv("rate")) : 0, mature: fv("mature"), note: fv("note") });
    if (a) o.closed = fv("closed"); else S.accts.push(o);
    save(); go("acct", o.id); toast(a ? "已保存" : "账户已添加");
    if (!a && INVEST.has(o.kind)) setTimeout(() => holdForm(), 60);
  }, a ? `<button type="button" class="x" data-act="delAcct">删除</button>` : "");
}
function holdForm(h) {
  const a = acct(ui.acct), e = h || { type: "ETF" };
  dlg(h ? "编辑持仓" : "添加持仓", `
  <p class="m">${h ? "直接改数字,不会产生流水。买卖请用「记一笔」。" : "录入现在已有的持仓。以后买卖用「记一笔」,股数和成本会自动更新。"}</p>
  <div class="g2"><label class="f">代码<input name="sym" required value="${esc(e.sym)}" placeholder="例:VOO" autocapitalize="characters"></label><label class="f">类别<select name="type">${HTYPES.map(t => `<option${t === e.type ? " selected" : ""}>${t}</option>`).join("")}</select></label></div>
  <label class="f">名称(可不填)<input name="hname" value="${esc(e.name)}" placeholder="例:标普 500 ETF"></label>
  <div class="g2"><label class="f">持有股数<input name="qty" inputmode="decimal" required value="${h ? +h.qty.toFixed(8) : ""}"></label><label class="f">总成本(${a.cur})<input name="cost" inputmode="decimal" value="${h ? h.cost : ""}" placeholder="买入总花费"></label>
  <label class="f">现价<input name="price" inputmode="decimal" value="${h ? h.price : ""}"></label><label class="f">价格日期<input type="date" name="pdate" value="${esc(e.pdate || today())}"></label></div>`,
  () => {
    const sym = fv("sym").toUpperCase(); if (!sym) return "请填代码";
    const o = h || { id: uid(), acct: a.id };
    if (!h && findHold(a.id, sym) && findHold(a.id, sym).qty > 1e-9) return "这个账户里已经有 " + sym + ",请点它编辑";
    if (!h) { const old = findHold(a.id, sym); if (old) S.hold = S.hold.filter(x => x !== old); }
    const qty = num(fv("qty")), price = num(fv("price"));
    Object.assign(o, { sym, type: fv("type"), name: fv("hname"), qty, cost: fv("cost") ? num(fv("cost")) : r2(qty * price), price: price || (qty ? num(fv("cost")) / qty : 0), pdate: fv("pdate") || today() });
    if (!h) S.hold.push(o);
    save(); render(); toast("已保存");
  }, h ? `<button type="button" class="x" data-act="delHold" data-id="${h.id}">删除</button>` : "");
}
function txForm(t) {
  const e = t || { kind: "in", acct: view === "acct" ? ui.acct : (S.accts.find(a => !a.closed) || {}).id, date: today() };
  const kind = e.kind;
  dlg(t ? "编辑流水" : "记一笔", `
  <div class="chips" id="kinds">${Object.entries(TX).map(([k, l]) => `<button type="button" data-kind="${k}" class="${k === kind ? "on" : ""}">${l}</button>`).join("")}</div><input type="hidden" name="kind" value="${kind}">
  <div class="g2"><label class="f">账户<select name="acct">${acctOpts(e.acct)}</select></label><label class="f">日期<input type="date" name="date" value="${esc(e.date)}"></label></div>
  <div data-k="buy sell" class="g2"><label class="f">代码<input name="sym" list="syms" value="${esc(e.sym)}" placeholder="例:VOO" autocapitalize="characters"></label><label class="f">股数<input name="qty" inputmode="decimal" value="${esc(e.qty ?? "")}"></label></div>
  <datalist id="syms">${[...new Set(S.hold.map(h => h.sym))].map(s => `<option value="${esc(s)}">`).join("")}</datalist>
  <div data-k="buy" class="g2"><label class="f">类别(新代码用)<select name="htype">${HTYPES.map(x => `<option${x === (e.htype || "ETF") ? " selected" : ""}>${x}</option>`).join("")}</select></label><label class="f">名称(可不填)<input name="hname" value="${esc(e.hname)}"></label></div>
  <label class="f"><span id="amtL">金额</span><input name="amt" inputmode="decimal" required value="${esc(e.amt ?? "")}"></label>
  <div data-k="xfer" class="g2"><label class="f">转到<select name="to">${acctOpts(e.to)}</select></label><label class="f">对方收到(币种不同时填)<input name="amt2" inputmode="decimal" value="${esc(e.amt2 || "")}"></label></div>
  <label class="row" data-k="buy sell"><input type="checkbox" name="nocash" ${e.nocash ? "checked" : ""} style="width:22px;min-height:0">不动账户现金(例:401k 工资直接买入)</label>
  <label class="f">备注<input name="note" value="${esc(e.note)}"></label>`,
  () => {
    const k = fv("kind"), n = { id: t ? t.id : uid(), kind: k, acct: fv("acct"), date: fv("date") || today(), amt: r2(num(fv("amt"))), note: fv("note") };
    if (!n.acct) return "请先添加账户"; if (!(n.amt > 0)) return "请填金额";
    if (k === "buy" || k === "sell") { n.sym = fv("sym").toUpperCase(); n.qty = num(fv("qty")); if (!n.sym || !(n.qty > 0)) return "请填代码和股数"; n.nocash = fv("nocash"); if (k === "buy") { n.htype = fv("htype"); n.hname = fv("hname"); } }
    if (k === "xfer") { n.to = fv("to"); if (n.to === n.acct) return "转出和转入不能是同一个账户"; if (fv("amt2")) n.amt2 = r2(num(fv("amt2"))); }
    const back = JSON.stringify(S);
    if (t) { apply(t, -1); S.txs = S.txs.filter(x => x.id !== t.id); }
    if (k === "sell") { const h = findHold(n.acct, n.sym); if (!h || h.qty < n.qty - 1e-6) { S = JSON.parse(back); return `这个账户里没有足够的 ${n.sym} 可以卖`; } const tp = h.type; n.htype = tp; n.hname = h.name; }
    apply(n, 1); S.txs.push(n); save(); render(); toast(t ? "已更新" : "已记下");
  }, t ? `<button type="button" class="x" data-act="delTx" data-id="${t.id}">删除</button>` : "");
  kindUI();
}
function kindUI() {
  const k = fv("kind");
  $("#dlg").querySelectorAll("[data-k]").forEach(el => el.hidden = !el.dataset.k.split(" ").includes(k));
  $("#dlg").querySelectorAll("#kinds button").forEach(b => b.classList.toggle("on", b.dataset.kind === k));
  const l = $("#amtL"); if (l) l.textContent = k === "buy" ? "总花费(含手续费)" : k === "sell" ? "到手金额(扣手续费)" : "金额";
}
function priceForm() {
  const syms = {}; for (const h of S.hold) if (h.qty > 1e-9) { const a = acct(h.acct); (syms[h.sym] = syms[h.sym] || { sym: h.sym, name: h.name, price: h.price, pdate: h.pdate, cur: a ? a.cur : "USD" }); }
  const list = Object.values(syms).sort((a, b) => a.sym.localeCompare(b.sym));
  dlg("更新价格", `<p class="m">填今天的价格,同一代码在所有账户里一起更新。留空就不改。</p>
  ${list.map(s => `<label class="f">${esc(s.sym)} ${esc(s.name)} · 上次 ${fmt(s.price, s.cur, s.price < 10 ? 4 : 2)}${s.pdate ? `(${s.pdate})` : ""}<input name="p_${esc(s.sym)}" inputmode="decimal" placeholder="${s.price}"></label>`).join("")}`,
  () => {
    let n = 0; const d = today();
    for (const s of list) { const v = fv("p_" + s.sym); if (v === "") continue; const p = num(v); if (!(p > 0)) continue; n++; for (const h of S.hold) if (h.sym === s.sym) { h.price = p; h.pdate = d; } }
    save(); render(); toast(n ? `更新了 ${n} 个价格` : "没有改动");
  });
}
function cashForm() {
  const a = acct(ui.acct);
  dlg("校准余额", `<p class="m">照着银行或券商 App 里的数字填,直接改余额,不产生流水。</p><label class="f">现在的现金余额(${a.cur})<input name="cash" inputmode="decimal" value="${a.cash}"></label>`,
  () => { a.cash = r2(num(fv("cash"))); save(); render(); toast("余额已校准"); });
}

// ---------- 定期存入 ----------
const FREQ = { m: "每月", w2: "每两周", w: "每周", m2: "每月两次(1日和15日)" };
const recsOf = id => (S.recs || []).filter(r => r.acct === id);
function nextDate(r, d) {
  const x = new Date(d + "T12:00:00");
  if (r.every === "w") x.setDate(x.getDate() + 7);
  else if (r.every === "w2") x.setDate(x.getDate() + 14);
  else if (r.every === "m2") { if (x.getDate() < 15) x.setDate(15); else { x.setMonth(x.getMonth() + 1, 1); } }
  else { const day = r.day || x.getDate(); x.setDate(1); x.setMonth(x.getMonth() + 1); const last = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate(); x.setDate(Math.min(day, last)); }
  return iso(x);
}
function catchUp() {
  let n = 0; const d = today();
  for (const r of S.recs || []) {
    if (r.paused || !acct(r.acct)) continue;
    let guard = 0;
    while (r.next && r.next <= d && guard++ < 400) {
      const t = { id: uid(), kind: "in", acct: r.acct, date: r.next, amt: r.amt, note: "定期存入" + (r.note ? " · " + r.note : ""), rec: r.id };
      apply(t, 1); S.txs.push(t); n++; r.next = nextDate(r, r.next);
    }
  }
  if (n) { save(); toast(`自动记了 ${n} 笔定期存入`); }
  return n;
}
function recForm(r) {
  const a = acct(r ? r.acct : ui.acct), e = r || { every: "m", next: today() };
  dlg(r ? "编辑定期存入" : "定期存入", `<p class="m">比如 401k / 403b 每次发薪的供款(含雇主配比)。到日子会自动记一笔存入「${esc(a.name)}」。</p>
  <div class="g2"><label class="f">每次金额(${a.cur})<input name="amt" inputmode="decimal" required value="${esc(e.amt ?? "")}"></label><label class="f">频率<select name="every">${opt(FREQ, e.every)}</select></label></div>
  <label class="f">下一次是哪天<input type="date" name="next" value="${esc(e.next)}"></label>
  <label class="f">备注(可不填)<input name="note" value="${esc(e.note)}" placeholder="例:工资供款 + 雇主配比"></label>
  ${r ? `<label class="row"><input type="checkbox" name="paused" ${r.paused ? "checked" : ""} style="width:22px;min-height:0">暂停</label>` : ""}
  <p class="m">如果下一次的日期已经过了,保存后会把过去的几笔一起补上。</p>`,
  () => {
    const amt = r2(num(fv("amt"))); if (!(amt > 0)) return "请填金额"; if (!fv("next")) return "请选日期";
    const o = r || { id: uid(), acct: a.id };
    Object.assign(o, { amt, every: fv("every"), next: fv("next"), day: +fv("next").slice(8), note: fv("note") });
    if (r) o.paused = fv("paused"); else (S.recs = S.recs || []).push(o);
    save(); setTimeout(() => { catchUp(); render(); }, 0); toast("已保存");
  }, r ? `<button type="button" class="x" data-act="delRec" data-id="${r.id}">删除</button>` : "");
}

// ---------- 月度对账 ----------
function vRec() {
  const as = S.accts.filter(a => !a.closed);
  const order = Object.keys(KINDS);
  as.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return `<section><div class="row"><button class="t" data-go="accts">‹ 账户</button></div>
  <h1>月度对账</h1><p class="m">打开各家银行和券商 App,照着填现在的余额。没变的留着不动就行。${S.set.lastRec ? "上次对账:" + S.set.lastRec : ""}</p>
  <form id="recf" class="box">${as.map(a => { const hs = holdsOf(a.id); return `<label class="f"><span><b style="color:var(--ink)">${esc(a.name)}</b> · ${KINDS[a.kind]}${hs.length ? " · 现金部分(持仓另算 " + fmt(hs.reduce((x, h) => x + hv(h), 0), a.cur, 0) + ")" : ""}</span><input name="r_${a.id}" inputmode="decimal" value="${a.cash}" data-old="${a.cash}"></label>`; }).join("")}
  <p class="m" id="recd"></p>
  <button class="k">保存对账</button></form>
  ${S.hold.some(h => h.qty > 1e-9) ? `<button class="soft" data-act="prices">再更新一下持仓价格</button>` : ""}</section>`;
}
document.addEventListener("input", ev => {
  const f = ev.target.form; if (!f || f.id !== "recf") return;
  let d = 0; f.querySelectorAll("input").forEach(i => { const a = acct(i.name.slice(2)); if (a && i.value.trim() !== "") d += usd(num(i.value) - num(i.dataset.old), a.cur); });
  $("#recd").innerHTML = Math.abs(d) > 0.005 ? `总资产将变化 ${sgn(d, "USD")}` : "";
});
document.addEventListener("submit", ev => {
  if (ev.target.id !== "recf") return; ev.preventDefault();
  const back = JSON.stringify(S); let n = 0, d = 0;
  ev.target.querySelectorAll("input").forEach(i => { const a = acct(i.name.slice(2)); if (!a || i.value.trim() === "") return; const v = r2(num(i.value)); if (Math.abs(v - a.cash) > 0.004) { n++; d += usd(v - a.cash, a.cur); a.cash = v; } });
  S.set.lastRec = today(); save(); go("home");
  toast(n ? `对账完成,改了 ${n} 个账户,总资产 ${d >= 0 ? "+" : "-"}${fmt(Math.abs(d), "USD")}` : "对账完成,都没变", n ? back : null);
});

// ---------- 事件 ----------
function toast(msg, undo) {
  document.querySelectorAll(".toast").forEach(t => t.remove());
  const t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status");
  t.innerHTML = `<span>${esc(msg)}</span>${undo ? `<button>撤销</button>` : ""}`;
  if (undo) t.querySelector("button").onclick = () => { S = JSON.parse(undo); save(); render(); t.remove(); };
  document.body.append(t); setTimeout(() => t.remove(), undo ? 6000 : 2200);
}
function del(fn, msg) { const back = JSON.stringify(S); fn(); save(); $("#dlg").close(); render(); toast(msg, back); }
document.addEventListener("click", ev => {
  const b = ev.target.closest("[data-go],[data-act],[data-open],[data-hold],[data-rec],[data-tx],[data-txm],[data-theme],[data-kind]"); if (!b) return;
  const d = b.dataset;
  if (d.go) return go(d.go);
  if (d.open) return go("acct", d.open);
  if (d.hold) return holdForm(S.hold.find(h => h.id === d.hold));
  if (d.rec) return recForm(S.recs.find(r => r.id === d.rec));
  if (d.tx) return txForm(S.txs.find(t => t.id === d.tx));
  if (d.txm) { ui.txm = d.txm; return render(); }
  if (d.theme) { S.set.theme = d.theme; save(); return render(); }
  if (d.kind) { $("#dlg").querySelector("[name=kind]").value = d.kind; return kindUI(); }
  switch (d.act) {
    case "close": return $("#dlg").close();
    case "hide": S.set.hide = !S.set.hide; save(); return render();
    case "newAcct": return acctForm();
    case "editAcct": return acctForm(acct(ui.acct));
    case "setCash": return cashForm();
    case "newHold": return holdForm();
    case "newRec": return recForm();
    case "delRec": return del(() => { S.recs = S.recs.filter(r => r.id !== d.id); }, "定期存入已删除(已记的流水保留)");
    case "newTx": return S.accts.length ? txForm() : acctForm();
    case "prices": return priceForm();
    case "delAcct": { const a = acct(ui.acct); if (!confirmDel(`删除「${a.name}」?它的持仓和流水也会一起删除。`)) return; view = "accts"; return del(() => { S.accts = S.accts.filter(x => x.id !== a.id); S.hold = S.hold.filter(h => h.acct !== a.id); S.txs = S.txs.filter(t => t.acct !== a.id && t.to !== a.id); S.recs = (S.recs || []).filter(r => r.acct !== a.id); }, "账户已删除"); }
    case "delHold": return del(() => { S.hold = S.hold.filter(h => h.id !== d.id); }, "持仓已删除");
    case "delTx": return del(() => { const t = S.txs.find(x => x.id === d.id); apply(t, -1); S.txs = S.txs.filter(x => x.id !== d.id); }, "流水已删除,余额已退回");
    case "saveFx": { const v = num($("#fxCNY").value); if (v > 0) { S.set.fx.CNY = v; save(); toast("汇率已保存"); } return; }
    case "export": return exportBak();
    case "wipe": if (confirmDel("确定清空全部数据?建议先导出备份。")) { const back = JSON.stringify(S); S = blank(); S.snaps = {}; save(); render(); toast("已清空", back); } return;
  }
});
// 删除前的二次确认:用原生 confirm 最直接(只在删除整个账户和清空时用)
function confirmDel(msg) { return window.confirm(msg); }
$("#dlg").addEventListener("submit", ev => {
  ev.preventDefault();
  const err = onSubmit && onSubmit();
  if (typeof err === "string") { toast(err); return; }
  $("#dlg").close();
});
document.addEventListener("change", ev => {
  if (ev.target.id !== "imp") return;
  const f = ev.target.files[0]; if (!f) return;
  f.text().then(txt => {
    let o; try { o = JSON.parse(txt); } catch { return toast("文件读不出来"); }
    if (!o || (o.app !== "jiadi")  || !Array.isArray(o.accts)) return toast("这不是 PIXIU 的备份文件");
    if (S.accts.length && !window.confirm(`用备份里的 ${o.accts.length} 个账户替换现在的数据?`)) return;
    const back = JSON.stringify(S); S = Object.assign(blank(), o); S.set = Object.assign(blank().set, o.set || {}); save(); go("home"); toast("备份已导入", back);
  });
});
function exportBak() {
  S.set.lastBak = today(); save();
  const blob = new Blob([JSON.stringify(S, null, 1)], { type: "application/json" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `PIXIU备份-${today()}.json`; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000); render(); toast("备份已导出,存到安全的地方");
}

// ---------- 启动 ----------
(async () => {
  try {
    db = await idb(); const st = await load();
    if (st && st.app === "jiadi") { S = Object.assign(blank(), st); S.set = Object.assign(blank().set, st.set || {}); }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  } catch (e) { $("#app").innerHTML = `<p class="bad">这个浏览器不能保存数据(可能是无痕模式)。请换普通模式打开。</p>`; return; }
  catchUp(); render();
  document.addEventListener("visibilitychange", () => { if (!document.hidden && catchUp()) render(); });
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
// 测试用
window.__jiadi = { get S() { return S; }, set S(v) { S = v; }, apply, totals, income };
})();
