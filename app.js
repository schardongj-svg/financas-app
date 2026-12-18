// shortcut: dados em localStorage (cabe de sobra; sem sync entre aparelhos), migrar para Supabase na fase 2.
const KEY = 'financas.v1';
let S = JSON.parse(localStorage.getItem(KEY) || 'null') || { tx: [], fixed: [], installments: [], portfolios: [], price: null };
const save = () => { localStorage.setItem(KEY, JSON.stringify(S)); queuePush(); };
// ---------- nuvem (Supabase). Sem config.js preenchido, tudo segue local. ----------
let db = null, sbc = null, obMsg = '', user = null, booting = false, syncMsg = '', pushT, chain = Promise.resolve(), login = { email: '', msg: '' };
const dirty = v => v === undefined ? localStorage.getItem(KEY + '.dirty') : v ? localStorage.setItem(KEY + '.dirty', '1') : localStorage.removeItem(KEY + '.dirty');
function queuePush() { if (!db || !user) return; dirty(true); syncMsg = 'a sincronizar…'; clearTimeout(pushT); pushT = setTimeout(flush, 800); }
const flush = () => (chain = chain.then(async () => {
  clearTimeout(pushT);
  try { await db.push(S); dirty(false); syncMsg = 'sincronizado'; } catch (e) { syncMsg = 'sem conexão ou erro: tentando de novo'; pushT = setTimeout(flush, 30000); }
  if (tab === 'more') render();
}));
function exportBackup() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: 'application/json' })); a.download = `financas-${today}.json`; a.click(); }
async function obSync() {                          // Open Finance: a função no servidor põe as transações do banco na Inbox
  obMsg = 'Buscando no banco…'; render();
  try {
    await flush();
    const { data, error } = await sbc.functions.invoke('pluggy-sync', { body: { days: 90 } });
    if (error) { let m = error.message; try { m = (await error.context.json()).erro || m; } catch { /* sem corpo */ } throw new Error(m); }
    S = { ...S, ...await db.load(), bankInv: data.investimentos || [] }; localStorage.setItem(KEY, JSON.stringify(S)); // shortcut: investimentos dos bancos ficam só neste aparelho (leitura); refazem-se a cada busca
    obMsg = data.novos ? `${data.novos} novos lançamentos na Caixa de entrada (de ${data.lidos} lidos).` : `Nada novo (${data.lidos} lidos).`;
  } catch (e) { obMsg = 'Não deu: ' + e.message; }
  render();
}
async function startSync(session) {
  user = session.user; booting = true; render();
  try {
    const mig = KEY + '.mig.' + user.id, hasLocal = S.tx.length || S.portfolios.length || S.fixed.length;
    if (!localStorage.getItem(mig)) {                       // primeiro acesso deste aparelho
      if (await db.isEmptyRemote()) { S = DB.toUuids({ ...DB.empty(), price: null, ...S }); await db.load(); await db.push(S); }
      else {
        if (hasLocal) { exportBackup(); if (!confirm('Já existem dados na nuvem. Usar os da nuvem e descartar os deste aparelho? (um backup foi baixado)')) { await db.signOut(); user = null; booting = false; return render(); } }
        S = { ...S, ...await db.load() };
      }
      localStorage.setItem(mig, '1');
    } else {
      if (dirty()) { await db.load(); db.forceAll(); await db.push(S); dirty(false); } // alterações feitas offline: sobem sem apagar nada
      S = { ...S, ...await db.load() };
    }
    syncMsg = 'sincronizado';
  } catch (e) { syncMsg = 'offline: usando os dados deste aparelho'; }
  localStorage.setItem(KEY, JSON.stringify(S)); booting = false; render();
}
addEventListener('online', () => dirty() && flush());
const $ = s => document.querySelector(s);
const uid = () => crypto.randomUUID();
const fmt = c => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const sats = n => n.toLocaleString('pt-BR');
const btc = n => (n / 1e8).toLocaleString('pt-BR', { minimumFractionDigits: 8, maximumFractionDigits: 8 });
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const parseBRL = Calc.parseBRL;
const today = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10); // data local (toISOString dá amanhã à noite no Brasil)
let tab = 'home', mon = today.slice(0, 7), openP = null;
const MES = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const monLabel = m => `${MES[+m.slice(5) - 1]}/${m.slice(0, 4)}`;
const inMon = m => S.tx.filter(t => t.date.startsWith(m));
const sum = (a, f) => a.reduce((s, t) => s + (f(t) ? t.cents : 0), 0);

// ---------- formulário genérico (modal) ----------
function form(title, fields, onSave, extra = [], ok = 'Salvar') {
  const m = $('#modal');
  m.innerHTML = `<form><h1>${title}</h1>${fields.map(f => f.p ? `<p class="mut">${f.p}</p>` : `<label>${f.label}</label>` + (f.options
    ? `<select name="${f.k}">${f.options.map(o => `<option value="${o[0]}" ${o[0] == f.value ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>`
    : f.type === 'checkbox' ? `<input type="checkbox" name="${f.k}" ${f.value ? 'checked' : ''}>`
    : `<input name="${f.k}" type="${f.type || 'text'}" value="${esc(f.value ?? '')}" ${f.ph ? `placeholder="${f.ph}"` : ''} ${f.type === 'date' || f.type === 'number' ? '' : 'inputmode="' + (f.mode || 'text') + '"'}>`)).join('')}
    <div class="btns">${extra.map((e, i) => `<button type="button" class="${e.cls || 'sec'}" data-x="${i}">${e.label}</button>`).join('')}
    <button type="button" class="sec" data-x="c">Cancelar</button><button>${ok}</button></div></form>`;
  m.hidden = false;
  const fm = m.querySelector('form');
  const vals = () => Object.fromEntries(fields.filter(f => f.k).map(f => [f.k, f.type === 'checkbox' ? fm[f.k].checked : fm[f.k].value]));
  fm.onsubmit = e => { e.preventDefault(); if (onSave(vals()) !== false) close(); };
  fm.onclick = e => { const x = e.target.dataset?.x; if (x === 'c') close(); else if (x != null) { extra[x].fn(vals()); close(); } };
}
const close = () => { $('#modal').hidden = true; render(); };

// ---------- lançamentos ----------
function txForm(t) {
  const nw = !t;
  t = t || { id: uid(), date: today, type: 'out', desc: '', cents: 0, status: 'pago', cat: '', src: 'manual' };
  form(nw ? 'Novo lançamento' : 'Editar', [
    { k: 'type', label: 'Tipo', options: [['out', 'Despesa'], ['in', 'Receita']], value: t.type },
    { k: 'desc', label: 'Descrição', value: t.desc },
    { k: 'val', label: 'Valor (R$)', value: t.cents ? (t.cents / 100).toFixed(2).replace('.', ',') : '', mode: 'decimal', ph: '0,00' },
    { k: 'date', label: 'Data', type: 'date', value: t.date },
    { k: 'cat', label: 'Categoria', value: t.cat },
    { k: 'status', label: 'Status', options: [['pago', 'Pago'], ['aberto', 'Em aberto']], value: t.status }],
    v => { const c = parseBRL(v.val); if (!v.desc.trim() || isNaN(c)) { alert('Informe descrição e valor.'); return false; }
      Object.assign(t, { type: v.type, desc: v.desc.trim(), cents: c, date: v.date, cat: v.cat.trim(), status: v.status });
      if (nw) S.tx.push(t); save(); },
    nw ? [] : [{ label: 'Excluir', cls: 'del', fn: () => { if (confirm('Excluir este lançamento?')) { S.tx = S.tx.filter(x => x.id !== t.id); Inbox.forget(S, t); save(); } } }]);
}
const weekCard = () => { const w = Calc.week(S.tx, today), max = Math.max(...w.days, 1), d = w.prev ? Math.round((w.total - w.prev) / w.prev * 100) : null;
  return `<div class="card"><div class="mut">Gastos essa semana</div><div class="row"><div class="big">${fmt(w.total)}</div>${d === null ? '' : `<div class="delta ${d > 0 ? 'bad' : ''}">${d > 0 ? '↑' : '↓'} ${Math.abs(d)}% vs. semana passada</div>`}</div>
  <div class="wk" role="img" aria-label="Gastos por dia: ${w.days.map((c, i) => ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'][i] + ' ' + fmt(c)).join(', ')}">${w.days.map((c, i) => `<div class="${i === w.todayIdx ? 'hoje' : ''}"><i style="height:${c ? Math.max(6, Math.round(c / max * 100)) : 0}%"${c ? '' : ' class="zero"'}></i><span>${['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'][i]}</span></div>`).join('')}</div></div>`; };
const catCls = c => 'c' + (1 + [...(c || '?')].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 5);
const txRow = t => `<div class="item" data-act="tx" data-id="${t.id}"><div class="ico ${catCls(t.cat)}" aria-hidden="true">${esc((t.cat || t.desc || '?').trim().charAt(0).toUpperCase())}</div><div class="grow"><div>${esc(t.desc)}</div><div class="mut">${t.date.slice(8)}/${t.date.slice(5, 7)}${t.cat ? ' · ' + esc(t.cat) : ''}</div></div>
  <div style="text-align:right"><div class="${t.type === 'in' ? 'ok' : ''}">${t.type === 'in' ? '+' : '−'}${fmt(t.cents)}</div><span class="chip ${t.status}" data-act="tog" data-id="${t.id}">${t.status === 'pago' ? 'pago' : 'em aberto'}</span></div></div>`;
const monSel = () => { const ms = [...new Set([...S.tx.map(t => t.date.slice(0, 7)), mon])].sort();
  return `<select class="mon" data-act="mon">${ms.map(m => `<option value="${m}" ${m === mon ? 'selected' : ''}>${monLabel(m)}</option>`).join('')}</select>`; };

// ---------- fixos e parcelados ----------
function genFixed() {
  let n = 0;
  for (const f of S.fixed) if (!S.tx.some(t => t.fixedId === f.id && t.date.startsWith(mon))) {
    S.tx.push({ id: uid(), fixedId: f.id, date: `${mon}-${String(f.day || 1).padStart(2, '0')}`, type: 'out', desc: f.desc, cents: f.cents || 0, status: 'aberto', cat: f.cat || '', src: 'fixo' }); n++;
  }
  save(); alert(n ? `${n} lançamentos gerados em ${monLabel(mon)}. Os de valor variável ficaram com R$ 0,00 para você preencher.` : 'Todos os fixos já estão neste mês.'); render();
}
function fixedForm(f) {
  const nw = !f; f = f || { id: uid(), desc: '', cents: null, day: 1, cat: '' };
  form(nw ? 'Novo gasto fixo' : 'Editar fixo', [
    { k: 'desc', label: 'Descrição', value: f.desc }, { k: 'val', label: 'Valor (R$) — vazio se variável', value: f.cents ? (f.cents / 100).toFixed(2).replace('.', ',') : '', mode: 'decimal' },
    { k: 'day', label: 'Dia do vencimento', type: 'number', value: f.day }, { k: 'cat', label: 'Categoria', value: f.cat }],
    v => { if (!v.desc.trim()) return false; const c = parseBRL(v.val);
      Object.assign(f, { desc: v.desc.trim(), cents: isNaN(c) ? null : c, day: Math.min(28, Math.max(1, +v.day || 1)), cat: v.cat.trim() }); if (nw) S.fixed.push(f); save(); },
    nw ? [] : [{ label: 'Excluir', cls: 'del', fn: () => { S.fixed = S.fixed.filter(x => x.id !== f.id); save(); } }]);
}
function instForm() {
  form('Compra parcelada', [{ k: 'desc', label: 'Descrição' }, { k: 'val', label: 'Valor total (R$)', mode: 'decimal' },
    { k: 'n', label: 'Nº de parcelas', type: 'number', value: 3 }, { k: 'date', label: 'Data da 1ª parcela', type: 'date', value: today }, { k: 'cat', label: 'Categoria / cartão' }],
    v => { const c = parseBRL(v.val), n = Math.round(+v.n); if (!v.desc.trim() || isNaN(c) || n < 1 || n > 120) { alert('Confira descrição, valor e parcelas (1 a 120).'); return false; }
      const g = uid(); S.installments.push({ id: g, desc: v.desc.trim(), total: c, n });
      for (const p of Calc.installments(c, n, v.date)) S.tx.push({ id: uid(), group: g, date: p.date, type: 'out', desc: `${v.desc.trim()} (${p.k}/${n})`, cents: p.cents, status: 'aberto', cat: v.cat.trim(), src: 'parcela' });
      save(); });
}

// ---------- investimentos ----------
const prc = () => S.price || 0;
async function refreshPrice() {
  try { const j = await (await fetch('https://api.binance.com/api/v3/ticker/price?symbol=BTCBRL')).json();
    S.price = Math.round(parseFloat(j.price) * 100); S.priceAt = new Date().toISOString(); save(); render();
  } catch { form('Cotação manual', [{ k: 'p', label: 'Preço do BTC (R$)', mode: 'decimal' }], v => { const c = parseBRL(v.p); if (isNaN(c)) return false; S.price = c; S.priceAt = new Date().toISOString(); save(); }); }
}
function opForm(p, o) {
  const nw = !o; o = o || { id: uid(), date: today, type: 'buy', sats: 0, cents: 0, feeCents: 0, estimated: false, note: '' };
  form(nw ? `Nova operação — ${esc(p.name)}` : 'Editar operação', [
    { k: 'type', label: 'Tipo', options: [['buy', 'Compra'], ['sell', 'Venda']], value: o.type }, { k: 'date', label: 'Data', type: 'date', value: o.date },
    { k: 'val', label: 'Valor em R$ (pago / recebido)', value: o.cents ? (o.cents / 100).toFixed(2).replace('.', ',') : '', mode: 'decimal' },
    { k: 'sats', label: 'Quantidade em sats (deixe vazio para estimar)', value: o.sats || '', mode: 'numeric' },
    { k: 'price', label: 'Cotação do dia R$/BTC (só para estimar)', mode: 'decimal' },
    { k: 'fee', label: 'Taxa (R$)', value: o.feeCents ? (o.feeCents / 100).toFixed(2).replace('.', ',') : '', mode: 'decimal' }, { k: 'note', label: 'Observação', value: o.note }],
    v => { const c = parseBRL(v.val); let s = Math.round(+String(v.sats).replace(/\D/g, '')), est = false;
      if (isNaN(c)) { alert('Informe o valor em R$.'); return false; }
      if (!s) { const pc = parseBRL(v.price); if (isNaN(pc)) { alert('Informe os sats ou a cotação para estimar.'); return false; } s = Calc.estimateSats(c, pc); est = true; }
      const next = { ...o, type: v.type, date: v.date, cents: c, sats: s, feeCents: parseBRL(v.fee) || 0, estimated: est || (!nw && o.estimated && s === o.sats), note: v.note };
      const ops = nw ? [...p.ops, next] : p.ops.map(x => x.id === o.id ? next : x);
      try { Calc.position(ops); } catch (e) { alert(e.message); return false; }
      p.ops = ops; save(); },
    nw ? [] : [{ label: 'Excluir', cls: 'del', fn: () => { p.ops = p.ops.filter(x => x.id !== o.id); save(); } }]);
}
function portView(p) {
  let pos; try { pos = Calc.position(p.ops); } catch (e) { return `<div class="card bad">${esc(p.name)}: ${esc(e.message)}</div>`; }
  const m = prc() ? Calc.mark(pos, prc()) : null, est = p.ops.some(o => o.estimated);
  return `<div class="card"><div class="row" data-act="port" data-id="${p.id}"><div><b>${esc(p.name)}</b> ${est ? '<span class="chip est">estimado</span>' : ''}<div class="mut">${btc(pos.sats)} BTC</div></div>
    ${m ? `<div style="text-align:right"><div class="big ${m.pnl < 0 ? 'bad' : 'ok'}">${m.pnl < 0 ? '−' : '+'}${fmt(Math.abs(m.pnl))}</div><div class="mut">${(m.pct * 100).toFixed(1).replace('.', ',')}%</div></div>` : ''}</div>
    <div class="grid" style="margin-top:10px"><div><div class="mut">Preço médio</div>${fmt(pos.avgCents)}</div><div><div class="mut">Custo</div>${fmt(pos.cost)}</div>
    <div><div class="mut">Valor atual</div>${m ? fmt(m.value) : '—'}</div><div><div class="mut">Realizado (vendas)</div>${fmt(pos.realized)}</div></div>
    ${openP === p.id ? `<h2>Operações</h2>${[...p.ops].sort((a, b) => b.date.localeCompare(a.date)).map(o => `<div class="item row" data-act="op" data-p="${p.id}" data-id="${o.id}">
      <div><div>${o.type === 'buy' ? 'Compra' : 'Venda'} ${o.estimated ? '<span class="chip est">estimado</span>' : ''}</div><div class="mut">${o.date.split('-').reverse().join('/')} · ${sats(o.sats)} sats${o.note ? ' · ' + esc(o.note) : ''}</div></div><div>${fmt(o.cents)}</div></div>`).join('')}
      <div class="btns"><button data-act="addop" data-id="${p.id}">+ Operação</button></div>` : ''}</div>`;
}

async function authGo(fn) {
  const email = $('#lemail').value.trim(), pw = $('#lpw').value; login.email = email;
  if (!email || !pw) { login.msg = 'Informe e-mail e senha.'; return render(); }
  if (fn === db.signUp && pw.length < 10) { login.msg = 'Use uma senha com 10 ou mais caracteres.'; return render(); }
  try { await startSync(await fn(email, pw)); } catch (e) { login.msg = /invalid login/i.test(e.message) ? 'E-mail ou senha incorretos.' : e.message; render(); }
}

// ---------- caixa de entrada ----------
let undo = null, undoTimer;
const offerUndo = (id, label, ms = 6000) => { undo = { id, label }; clearTimeout(undoTimer); undoTimer = setTimeout(() => { undo = null; render(); }, ms); };
const inboxCard = it => `<div class="card inbox"><div class="meta">${{ extrato: 'Extrato', openfinance: 'Banco', comprovante: 'Comprovante', manual: 'Manual' }[it.source] || esc(it.source)} · ${it.date.split('-').reverse().join('/')}</div>
  <div class="row"><div>${esc(it.desc)}<div class="mut">${it.cat ? esc(it.cat) : 'sem categoria'}</div></div><div class="big ${it.type === 'in' ? 'ok' : ''}">${it.type === 'in' ? '+' : '−'}${fmt(it.cents)}</div></div>
  <div class="acts"><button data-act="iok" data-id="${it.id}" aria-label="Aprovar ${esc(it.desc)} ${fmt(it.cents)}">Aprovar</button>
  <button class="sec" data-act="ied" data-id="${it.id}" aria-label="Editar ${esc(it.desc)}">Editar</button>
  <button class="sec" data-act="img" data-id="${it.id}" aria-label="Mesclar ${esc(it.desc)} com um lançamento existente">Mesclar</button>
  <button class="del" data-act="iex" data-id="${it.id}" aria-label="Excluir ${esc(it.desc)} ${fmt(it.cents)}">Excluir</button></div></div>`;
function inboxEdit(it) {
  form('Editar e aprovar', [{ k: 'type', label: 'Tipo', options: [['out', 'Despesa'], ['in', 'Receita']], value: it.type }, { k: 'desc', label: 'Descrição', value: it.desc },
    { k: 'val', label: 'Valor (R$)', value: (it.cents / 100).toFixed(2).replace('.', ','), mode: 'decimal' }, { k: 'date', label: 'Data', type: 'date', value: it.date }, { k: 'cat', label: 'Categoria', value: it.cat || '' }],
    v => { const c = parseBRL(v.val); if (!v.desc.trim() || isNaN(c) || c < 0) { alert('Informe descrição e valor.'); return false; }
      Inbox.approve(S, it.id, { type: v.type, desc: v.desc, cents: c, date: v.date, cat: v.cat.trim() }); save(); offerUndo(it.id, 'Aprovado'); });
}
function inboxMerge(it) {
  const c = Inbox.candidates(S, it); if (!c.length) return alert('Nenhum lançamento parecido (mesmo valor e tipo, até 7 dias de diferença).');
  form('Mesclar com qual lançamento?', [{ k: 't', label: 'Lançamento existente', options: c.map(t => [t.id, `${t.date.slice(8)}/${t.date.slice(5, 7)} · ${t.desc}`]) }],
    v => { Inbox.merge(S, it.id, v.t); save(); offerUndo(it.id, 'Mesclado'); });
}
async function importCsv(file) {
  const { rows, bad } = Inbox.parseCsv(await file.text());
  if (!rows.length) return alert('Nenhuma linha válida. Use: data;descrição;valor (ex.: 17/12/2026;Padaria;-24,50).');
  const r = Inbox.importRows(S, rows, 'extrato'); save(); tab = 'inbox'; render();
  alert(`${r.novo} novos na caixa de entrada · ${r.duplicado} já conhecidos · ${r.excluido} excluídos antes (não voltam)${bad ? ` · ${bad} linhas ignoradas` : ''}.`);
}

// ---------- telas ----------
let hp = 'resumo';
function resumoPane() {
  const t = inMon(mon), rec = sum(t, x => x.type === 'in'), des = sum(t, x => x.type === 'out'), ab = sum(t, x => x.type === 'out' && x.status === 'aberto');
  const abertos = t.filter(x => x.type === 'out' && x.status === 'aberto').sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8);
  const sobra = rec - des, pct = rec ? Math.min(100, Math.round(des / rec * 100)) : 0, ncat = new Set(t.filter(x => x.type === 'out').map(x => x.cat || '')).size;
  return `<div class="mut">Sobra do mês</div><div class="hero ${sobra < 0 ? 'bad' : ''}">${fmt(sobra)}</div>
    <div class="delta ${sobra < 0 ? 'bad' : ''}">${rec ? pct + '% das receitas já gasto' : 'sem receitas neste mês'}</div>
    <div class="bar" role="img" aria-label="${pct}% das receitas gasto"><i class="${des > rec ? 'over' : ''}" style="width:${pct}%"></i></div>
    <div class="grid" style="margin-top:16px"><div class="card"><div class="mut">Receitas</div><div class="big ok">${fmt(rec)}</div></div>
      <div class="card" data-act="hp" data-id="gastos"><div class="mut">Gastos · ${monLabel(mon).split('/')[0]}</div><div class="big">${fmt(des)}</div><div class="mut">${ncat} categoria${ncat === 1 ? '' : 's'}</div></div></div>
    ${Inbox.pending(S).length || db ? `<div class="card" data-act="goto" data-id="inbox"><div class="row"><div><div>Caixa de entrada</div><div class="mut">${Inbox.pending(S).length ? Inbox.pending(S).length + ' para revisar' : 'nada para revisar'}</div></div><div class="mut" aria-hidden="true">›</div></div></div>` : ''}
    ${weekCard()}
    <div class="card"><div class="row"><div class="mut">Em aberto</div><div class="big warn">${fmt(ab)}</div></div></div>
    <h2>A pagar</h2><div class="card">${abertos.map(txRow).join('') || '<span class="mut">Nada em aberto 🎉</span>'}</div>`;
}
function gastosPane() {
  const t = inMon(mon).filter(x => x.type === 'out'), tot = sum(t, () => true), by = {};
  t.forEach(x => by[x.cat || 'Sem categoria'] = (by[x.cat || 'Sem categoria'] || 0) + x.cents);
  const cats = Object.entries(by).sort((a, b) => b[1] - a[1]);
  return `<div class="mut">Gastos no mês de ${monLabel(mon).split('/')[0]}</div><div class="hero">${fmt(tot)}</div>
    <div class="bubbles" role="img" aria-label="Maiores categorias">${cats.slice(0, 5).map(([c, v]) => `<div class="${catCls(c)}" style="width:${Math.round(64 + v / tot * 120)}px;height:${Math.round(64 + v / tot * 120)}px"><span>${Math.round(v / tot * 100)}%</span></div>`).join('')}</div>
    <div class="card">${cats.map(([c, v]) => `<div class="item"><div class="ico ${catCls(c)}" aria-hidden="true">${esc(c.charAt(0).toUpperCase())}</div><div class="grow"><div>${esc(c)}</div><div class="mut">${Math.round(v / tot * 100)}%</div></div><div>${fmt(v)}</div></div>`).join('') || '<span class="mut">Sem gastos neste mês.</span>'}</div>`;
}
function invPane() {
  const all = S.portfolios.map(p => { try { return Calc.position(p.ops); } catch { return { cost: 0, sats: 0 }; } });
  const cost = all.reduce((s, x) => s + x.cost, 0), sat = all.reduce((s, x) => s + x.sats, 0), m = prc() ? Calc.mark({ sats: sat, cost }, prc()) : null;
  const btcV = m ? m.value : cost, bankT = (S.bankInv || []).reduce((t, x) => t + Math.max(x.saldoCents, 0), 0);
  const ops = S.portfolios.flatMap(p => p.ops).sort((a, b) => a.date.localeCompare(b.date)); let run = 0;
  const pts = ops.map(o => (run += (o.type === 'buy' ? 1 : -1) * o.cents)); if (m) pts.push(m.value);
  const mx = Math.max(...pts, 1), mn = Math.min(...pts, 0), W = 300, H = 110, xy = pts.map((v, i) => [pts.length > 1 ? i / (pts.length - 1) * W : W, H - (v - mn) / ((mx - mn) || 1) * (H - 8) - 4]);
  const line = xy.map(p => p.join(',')).join(' ');
  return `<div class="row"><div><div class="mut">Total investido</div><div class="hero">${fmt(btcV + bankT)}</div></div><button data-act="invest">Investir</button></div>
    <div class="card" style="margin-top:12px">${S.portfolios.map((p, i) => `<div class="item"><div class="ico c1" aria-hidden="true">₿</div><div class="grow"><div>${esc(p.name)}</div><div class="mut">${btc(all[i].sats)} BTC</div></div><div>${fmt(prc() ? Calc.mark(all[i], prc()).value : all[i].cost)}</div></div>`).join('')}${bankGroups().map(x => `<div class="item"><div class="ico c3" aria-hidden="true">${esc(x.nome.charAt(0))}</div><div class="grow"><div>${esc(x.nome)}</div><div class="mut">${esc(x.tipo)}</div></div><div>${fmt(x.saldo)}</div></div>`).join('')}
      <div class="row" style="padding-top:12px"><b>Total</b><b>${fmt(btcV + bankT)}</b></div></div>
    ${m ? `<div class="delta ${m.pnl < 0 ? 'bad' : ''}">BTC ${m.pnl < 0 ? '↓' : '↑'} ${fmt(Math.abs(m.pnl))} (${(m.pct * 100).toFixed(1).replace('.', ',')}%) desde o início</div>` : '<div class="mut">Toque em “BTC” para buscar a cotação.</div>'}
    ${pts.length > 1 ? `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolução do valor investido"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".35"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><polygon fill="url(#g)" points="0,${H} ${line} ${W},${H}"/><polyline fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${line}"/></svg>` : ''}
    <div class="row" style="margin-top:16px"><h2 style="margin:0">Seus títulos (${S.portfolios.length})</h2><button class="sec" data-act="price">${prc() ? 'BTC ' + fmt(prc()) : 'Cotação'} ↻</button></div>
    <div class="card">${S.portfolios.map((p, i) => `<div class="item" data-act="port" data-id="${p.id}"><div class="ico c1" aria-hidden="true">₿</div><div class="grow"><div>${esc(p.name)}</div><div class="mut">${btc(all[i].sats)} BTC</div></div><div>${prc() ? fmt(Calc.mark(all[i], prc()).value) : fmt(all[i].cost)}</div></div>${openP === p.id ? portView(p) : ''}`).join('') || '<span class="mut">Nenhuma carteira ainda.</span>'}</div>
    <div class="btns"><button class="sec" data-act="addport">+ Carteira</button></div>
    ${bankInvCard()}`;
}
function bankGroups() {
  const g = {}; (S.bankInv || []).filter(x => x.saldoCents > 0).forEach(x => { const k = x.nome.replace(/^(CDB|LCI|LCA|LC)\s*-\s*/i, '').replace(/\(BRASIL\)/i, '').replace(/\s+S\.A\..*$/i, '').replace(/^BANCO\s+/i, '').trim().toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()); (g[k] ||= { nome: k, tipo: x.tipo, saldo: 0, n: 0, venc: x.vencimento }).saldo += x.saldoCents; g[k].n++; if (x.vencimento < g[k].venc) g[k].venc = x.vencimento; });
  return Object.values(g).sort((a, b) => b.saldo - a.saldo);
}
function bankInvCard() {
  if (!(S.bankInv || []).length) return db ? '<p class="mut">Investimentos dos bancos: toque em “Buscar do banco” na Caixa de entrada para trazer.</p>' : '';
  const rows = bankGroups(), tot = rows.reduce((s, x) => s + x.saldo, 0);
  return `<h2>Nos bancos (só leitura)</h2><div class="card"><div class="row"><div class="mut">Total aplicado</div><div class="big">${fmt(tot)}</div></div>${rows.map(x => `<div class="item"><div class="ico c3" aria-hidden="true">${esc(x.nome.charAt(0))}</div><div class="grow"><div>${esc(x.nome)}</div><div class="mut">${esc(x.tipo)} · ${x.n} aplicaç${x.n === 1 ? 'ão' : 'ões'}</div></div><div>${fmt(x.saldo)}</div></div>`).join('') || '<span class="mut">Nenhum saldo aplicado.</span>'}</div>`;
}
const V = {
  login() { return `<h1>Entrar</h1><div class="card"><p class="mut">Seus dados ficam na sua conta. Na primeira vez, toque em Criar conta (senha com 10 ou mais caracteres).</p>
    <label for="lemail">E-mail</label><input id="lemail" type="email" autocomplete="email" value="${esc(login.email)}">
    <label for="lpw">Senha</label><input id="lpw" type="password" autocomplete="current-password">
    <div class="btns"><button data-act="signin">Entrar</button><button class="sec" data-act="signup">Criar conta</button></div>
    ${login.msg ? `<p class="mut" role="status" style="margin-top:12px">${esc(login.msg)}</p>` : ''}</div>`; },
  inbox() { const p = Inbox.pending(S);
    return `<div class="row"><button class="sec" data-act="goto" data-id="home" aria-label="Voltar ao Início">‹ Início</button></div><div class="row"><h1>Caixa de entrada</h1><div class="btns" style="margin:0">${db ? '<button data-act="obsync">Buscar do banco</button>' : ''}${p.length ? '<button data-act="organize">Organizar sozinho</button>' : ''}<button class="sec" data-act="csv">Importar CSV</button></div></div>${obMsg ? `<p class="mut" role="status">${esc(obMsg)}</p>` : ''}<input type="file" id="csv" accept=".csv,text/csv,.txt" hidden>
      ${p.map(inboxCard).join('') || '<div class="card empty">Nada para revisar.<div><button class="sec" data-act="csv">Importar extrato (CSV)</button></div></div>'}
      <p class="mut">Nada entra nos números antes de você aprovar. O que você exclui aqui não volta.</p>`; },
  home() {
    const pane = { resumo: resumoPane, gastos: gastosPane, inv: invPane }[hp]();
    return `<div class="top"><div class="avatar" aria-hidden="true">${esc((user?.email || 'F').charAt(0).toUpperCase())}</div>${monSel()}</div>
      <div class="pills" role="tablist">${[['resumo', 'Resumo'], ['gastos', 'Gastos'], ['inv', 'Investimentos']].map(([k, l]) => `<button role="tab" aria-selected="${k === hp}" class="pill ${k === hp ? 'on' : ''}" data-act="hp" data-id="${k}">${l}</button>`).join('')}</div>${pane}`;
  },
  tx() { const t = inMon(mon).sort((a, b) => b.date.localeCompare(a.date) || a.desc.localeCompare(b.desc));
    return `<div class="row"><h1>Lançamentos</h1>${monSel()}</div><div class="card">${t.map(txRow).join('') || '<span class="mut">Sem lançamentos neste mês.</span>'}</div>`; },
  plan() {
    const gs = S.installments.map(g => { const p = S.tx.filter(x => x.group === g.id), rest = sum(p, x => x.status === 'aberto'); return `<div class="item row"><div>${esc(g.desc)}<div class="mut">${g.n}x · total ${fmt(g.total)}</div></div><div class="warn">${fmt(rest)} a pagar</div></div>`; }).join('');
    return `<h1>Fixos e parcelados</h1><div class="row"><h2>Gastos fixos (${S.fixed.length})</h2><button class="sec" data-act="genfixed">Gerar ${monLabel(mon)}</button></div>
      <div class="card">${S.fixed.map(f => `<div class="item row" data-act="fixed" data-id="${f.id}"><div>${esc(f.desc)}<div class="mut">dia ${f.day}</div></div><div>${f.cents ? fmt(f.cents) : '<span class="mut">variável</span>'}</div></div>`).join('') || '<span class="mut">Nenhum fixo.</span>'}
      <div class="btns"><button data-act="addfixed">+ Fixo</button></div></div>
      <h2>Compras parceladas</h2><div class="card">${gs || '<span class="mut">Nenhuma.</span>'}<div class="btns"><button data-act="addinst">+ Parcelada</button></div></div>`;
  },
  more() { return `<h1>Mais</h1><div class="card"><div class="btns" style="flex-direction:column"><button data-act="seed">Carregar dados iniciais (seed.json)</button><button class="sec" data-act="export">Exportar backup</button>
    <button class="sec" data-act="import">Restaurar backup</button><button class="del" data-act="reset">Apagar tudo</button></div><p class="mut" style="margin-top:10px">${S.tx.length} lançamentos · ${db ? `conta ${esc(user?.email || '')} · ${esc(syncMsg)}` : 'dados só neste aparelho. Faça backup de vez em quando.'}</p>${db ? '<div class="btns"><button class="sec" data-act="logout">Sair</button></div>' : ''}</div>
    <input type="file" id="file" accept=".json" hidden>`; },
};
const IC = { home: '<path d="M4 11l8-7 8 7v9H4z"/>', tx: '<path d="M7 4h10v16l-2-1.5L12 20l-3-1.5L7 20z"/><path d="M10 9h4M10 13h4"/>', plan: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/>', inv: '<path d="M4 18l5-6 4 3 7-9"/><path d="M15 6h5v5"/>', inbox: '<path d="M4 13l2-7h12l2 7v6H4z"/><path d="M4 13h5l1 2h4l1-2h5"/>', more: '<circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/>' };
const TABS = [['home', 'Início'], ['tx', 'Lançar'], ['plan', 'Planejar'], ['more', 'Mais']];
function render() {
  if (booting || (db && !user)) { $('#tabs').innerHTML = ''; $('#view').innerHTML = booting ? '<p class="mut" role="status">Carregando…</p>' : V.login(); return; }
  $('#view').innerHTML = V[tab]() + ((tab === 'home' && hp !== 'inv') || tab === 'tx' ? '<button class="fab" data-act="new" aria-label="Novo lançamento">+</button>' : '')
    + (undo ? `<div class="toast" role="status"><span>${undo.label}</span><button class="sec" data-act="undo">Desfazer</button></div>` : '');
  $('#tabs').innerHTML = TABS.map(t => `<a href="#" data-tab="${t[0]}" class="${t[0] === (tab === 'inbox' ? 'home' : tab) ? 'on' : ''}" ${t[0] === (tab === 'inbox' ? 'home' : tab) ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${IC[t[0]]}</svg>${t[1]}</a>`).join('');
}

// ---------- eventos ----------
document.addEventListener('click', async e => {
  const tb = e.target.closest('[data-tab]'); if (tb) { e.preventDefault(); tab = tb.dataset.tab; return render(); }
  const el = e.target.closest('[data-act]'); if (!el) return; const d = el.dataset;
  if (d.act === 'tog') { e.stopPropagation(); const t = S.tx.find(x => x.id === d.id); t.status = t.status === 'pago' ? 'aberto' : 'pago'; save(); return render(); }
  const A = {
    signin: () => authGo(db.signIn), signup: () => authGo(db.signUp),
    logout: async () => { await flush(); if (dirty() && !confirm('Há alterações que não subiram para a nuvem. Sair mesmo assim e perdê-las?')) return;
      await db.signOut(); user = null; S = DB.toUuids({ ...DB.empty(), price: null }); localStorage.removeItem(KEY); dirty(false); render(); },
    iok: () => { Inbox.approve(S, d.id); save(); offerUndo(d.id, 'Aprovado'); render(); },
    iex: () => { Inbox.exclude(S, d.id); save(); offerUndo(d.id, 'Excluído (não volta)'); render(); },
    ied: () => inboxEdit(Inbox.get(S, d.id)), img: () => inboxMerge(Inbox.get(S, d.id)),
    undo: () => { [].concat(undo.id).forEach(i => Inbox.undo(S, i)); undo = null; save(); render(); }, csv: () => $('#csv').click(),
    new: () => txForm(), tx: () => txForm(S.tx.find(x => x.id === d.id)), genfixed: genFixed, addfixed: () => fixedForm(), fixed: () => fixedForm(S.fixed.find(x => x.id === d.id)),
    organize: () => { const pl = Inbox.plan(S), n = pl.exclude.length + pl.approve.length;
      if (!n) return form('Organizar sozinho', [{ p: 'Nada para organizar sozinho. O resto precisa da sua decisão.' }], () => {}, [], 'OK');
      const por = {}; pl.exclude.forEach(x => por[x.why] = (por[x.why] || 0) + 1);
      form('Organizar sozinho?', [{ p: `<b>${pl.approve.length}</b> serão aprovados com a categoria do banco.` }, { p: `<b>${pl.exclude.length}</b> serão excluídos, porque só duplicariam: ${Object.entries(por).map(([k, v]) => v + ' ' + esc(k)).join('; ') || 'nenhum'}. Excluídos não voltam.` },
        { p: `<b>${pl.review.length}</b> ficam para você (PIX e o que não reconheço). Depois de organizar, você tem 20 segundos para desfazer.` }],
        () => { const ids = Inbox.apply(S, pl); save(); offerUndo(ids, `${n} organizados`, 20000); }, [], 'Organizar'); },
    goto: () => { tab = d.id; render(); scrollTo(0, 0); },
    obsync: obSync,
    hp: () => { hp = d.id; render(); },
    invest: () => { if (S.portfolios.length === 1) return opForm(S.portfolios[0]); if (!S.portfolios.length) return alert('Crie uma carteira primeiro (+ Carteira).');
      form('Investir em qual carteira?', [{ k: 'p', label: 'Carteira', options: S.portfolios.map(p => [p.id, p.name]), value: S.portfolios[0].id }], v => { const p = S.portfolios.find(x => x.id === v.p); setTimeout(() => opForm(p), 0); }); },
    addinst: instForm, price: refreshPrice, port: () => { openP = openP === d.id ? null : d.id; render(); }, addop: () => opForm(S.portfolios.find(x => x.id === d.id)),
    op: () => { const p = S.portfolios.find(x => x.id === d.p); opForm(p, p.ops.find(x => x.id === d.id)); },
    addport: () => form('Nova carteira', [{ k: 'n', label: 'Nome' }], v => { if (!v.n.trim()) return false; S.portfolios.push({ id: uid(), name: v.n.trim(), ops: [] }); save(); }),
    export: exportBackup,
    import: () => $('#file').click(),
    reset: () => { if (confirm(db ? 'Apagar TODOS os dados, inclusive na nuvem?' : 'Apagar TODOS os dados deste aparelho?')) { S = { tx: [], fixed: [], installments: [], portfolios: [], price: null }; save(); render(); } },
    seed: async () => { if (S.tx.length && !confirm('Isso substitui os dados atuais. Continuar?')) return;
      try { const j = await (await fetch('seed.json')).json(); S = DB.toUuids({ ...DB.empty(), ...S, ...j }); save(); mon = '2026-12'; render(); } catch { alert('seed.json não encontrado. Use "Restaurar backup".'); } },
  };
  if (d.act !== 'mon') A[d.act]?.();
});
document.addEventListener('change', e => {
  if (e.target.dataset.act === 'mon') { mon = e.target.value; render(); }
  if (e.target.id === 'csv') { const f = e.target.files[0]; if (f) importCsv(f); }
  if (e.target.id === 'file') { const f = e.target.files[0]; if (!f) return; f.text().then(t => { try { const j = JSON.parse(t); if (!Array.isArray(j.tx)) throw 0; S = DB.toUuids({ ...DB.empty(), price: null, ...j }); save(); render(); } catch { alert('Arquivo inválido.'); } }); }
});
if (typeof CONFIG !== 'undefined' && CONFIG.url) { sbc = supabase.createClient(CONFIG.url, CONFIG.anonKey); db = DB.create(sbc); booting = true; }
render();
if (db) db.session().then(s => s ? startSync(s) : (booting = false, render())).catch(() => { booting = false; render(); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
