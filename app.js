// shortcut: dados em localStorage (cabe de sobra; sem sync entre aparelhos), migrar para Supabase na fase 2.
const KEY = (typeof CONFIG !== 'undefined' && CONFIG.key) || 'financas.v1';   // a cópia simples usa outra chave: mesmo site, dados separados
let S = JSON.parse(localStorage.getItem(KEY) || 'null') || { tx: [], fixed: [], installments: [], portfolios: [], price: null };
const save = () => { applyPct(); localStorage.setItem(KEY, JSON.stringify(S)); queuePush(); limitCheck(); };
// aviso na hora em que um gasto faz o mês atual passar de um limite; wasOver é atualizado a cada render
let wasOver = null;
const overNow = () => Smart.limits(S, today.slice(0, 7)).filter(l => l.pct > 1);
function limitCheck() {
  if (!wasOver) return;
  const novos = overNow().filter(l => !wasOver.includes(l.cat)); if (!novos.length) return;
  wasOver.push(...novos.map(l => l.cat)); setTimeout(() => alert(novos.map(Smart.limitText).join('\n')), 0);
}
// ---------- nuvem (Supabase). Sem config.js preenchido, tudo segue local. ----------
let db = null, sbc = null, bankBusy = false, obMsg = '', user = null, booting = false, syncMsg = '', pushT, chain = Promise.resolve(), login = { email: '', msg: '' };
const dirty = v => v === undefined ? localStorage.getItem(KEY + '.dirty') : v ? localStorage.setItem(KEY + '.dirty', '1') : localStorage.removeItem(KEY + '.dirty');
function queuePush() { if (!db || !user) return; dirty(true); syncMsg = 'a sincronizar…'; clearTimeout(pushT); pushT = setTimeout(flush, 800); }
const flush = () => (chain = chain.then(async () => {
  clearTimeout(pushT);
  try { await db.push(S); dirty(false); syncMsg = 'sincronizado'; } catch (e) { syncMsg = e.message.startsWith('Proteção') ? e.message : 'sem conexão ou erro: tentando de novo'; pushT = setTimeout(flush, 30000); }
  if (tab === 'more') render();
}));
function exportBackup() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: 'application/json' })); a.download = `financas-${today}.json`; a.click(); }
// Open Finance só para saldo e investimentos (a função no servidor lê o Pluggy; nada vira lançamento).
// shortcut: saldo e investimentos ficam só neste aparelho (leitura) e refazem-se a cada busca; upgrade: tabela própria se precisar de histórico.
async function bankSync(manual) {
  if (SIMPLE || !db || !sbc || !user || bankBusy) return;
  if (!manual && S.bankAt && Date.now() - Date.parse(S.bankAt) < 15 * 60e3) return;
  bankBusy = true; obMsg = 'Atualizando…'; render();
  try {
    const { data, error } = await sbc.functions.invoke('pluggy-sync', { body: {} });
    if (error) { let m = error.message; try { m = (await error.context.json()).erro || m; } catch { /* sem corpo */ } throw new Error(m); }
    S.bankInv = data.investimentos || []; delete S.bankAcc;
    S.bankHist = Calc.bankSnap(S.bankHist, S.bankInv, today);
    S.bankAt = new Date().toISOString(); localStorage.setItem(KEY, JSON.stringify(S)); obMsg = '';
  } catch (e) { obMsg = 'Não consegui atualizar o banco: ' + e.message; }
  bankBusy = false; render();
}
async function startSync(session) {
  user = session.user; booting = true; render();
  try {
    const mig = KEY + '.mig.' + user.id, hasLocal = S.tx.length || S.portfolios.length || S.fixed.length;
    if (!localStorage.getItem(mig)) {                       // primeiro acesso deste aparelho
      if (await db.isEmptyRemote()) { S = DB.toUuids({ ...DB.empty(), price: null, ...S }); await db.load(); db.forceAll(); await db.push(S); S = { ...S, ...await db.load() }; }
      else {
        if (hasLocal) { exportBackup(); if (!confirm('Já existem dados na nuvem. Usar os da nuvem e descartar os deste aparelho? (um backup foi baixado)')) { await db.signOut(); user = null; booting = false; return render(); } }
        S = { ...S, ...await db.load() };
      }
      localStorage.setItem(mig, '1');
    } else {
      if (dirty()) { await db.load(); db.forceAll(); await db.push(S); dirty(false); } // alterações feitas offline: sobem sem apagar nada
      S = { ...S, ...await db.load() };
    }
    if (!catList().length) { S.cats = [...CATS]; save(); }
    syncMsg = 'sincronizado';
  } catch (e) { syncMsg = 'offline: usando os dados deste aparelho'; }
  localStorage.setItem(KEY, JSON.stringify(S)); booting = false; render(); if (locked && localStorage.getItem(LK)) unlock(); else bankSync();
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
function fieldHtml(f) {
  if (f.p) return `<p class="mut">${f.p}</p>`;
  if (f.det) return `<details class="more"><summary>${f.det}</summary>`;
  if (f.k && f.tg) return `<label class="tg"><input type="checkbox" name="${f.k}" ${f.value ? 'checked' : ''}><span>${f.label}</span></label>`;
  const lab = `<label>${f.label}</label>`;
  if (f.options && f.seg) return `${lab}<input type="hidden" name="${f.k}" value="${esc(f.value ?? '')}"><div class="seg" data-for="${f.k}">${f.options.map(o => `<button type="button" data-seg="${esc(o[0])}" class="sec ${o[0] == f.value ? 'on' : ''}">${o[1]}</button>`).join('')}</div>`;
  if (f.options) return `${lab}<select name="${f.k}">${f.options.map(o => `<option value="${o[0]}" ${o[0] == f.value ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>`;
  if (f.type === 'checkbox') return `${lab}<input type="checkbox" name="${f.k}" ${f.value ? 'checked' : ''}>`;
  return `${lab}<input name="${f.k}" class="${f.big ? 'bigin' : ''}" type="${f.type || 'text'}" value="${esc(f.value ?? '')}" ${f.ph ? `placeholder="${f.ph}"` : ''} ${f.max ? `maxlength="${f.max}"` : ''} ${f.list ? `list="dl-${f.k}"` : ''} ${f.focus ? 'autofocus' : ''} ${f.type === 'date' || f.type === 'number' ? '' : 'inputmode="' + (f.mode || 'text') + '"'}>`
    + (f.list ? `<datalist id="dl-${f.k}">${f.list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : '')
    + (f.chips ? `<div class="chips" data-for="${f.k}">${f.chips.map(c => `<button type="button" data-chip="${esc(c)}" class="sec ${c === f.value ? 'on' : ''}">${esc(c)}</button>`).join('')}</div>` : '');
}
function form(title, fields, onSave, extra = [], ok = 'Salvar') {
  const m = $('#modal');
  m.innerHTML = `<form><h1>${title}</h1>${fields.map(fieldHtml).join('')}${fields.some(f => f.det) ? '</details>' : ''}
    <div class="btns">${extra.map((e, i) => `<button type="button" class="${e.cls || 'sec'}" data-x="${i}">${e.label}</button>`).join('')}
    <button type="button" class="sec" data-x="c">Cancelar</button><button>${ok}</button></div></form>`;
  m.hidden = false;
  const fm = m.querySelector('form');
  const vals = () => Object.fromEntries(fields.filter(f => f.k).map(f => [f.k, f.type === 'checkbox' || f.tg ? fm[f.k].checked : fm[f.k].value]));
  fm.onsubmit = e => { e.preventDefault(); if (onSave(vals()) !== false) close(); };
  fm.onclick = e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.seg != null) { const g = b.parentElement; fm[g.dataset.for].value = d.seg; g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); }
    else if (d.chip != null) { const g = b.parentElement, i = fm[g.dataset.for]; i.value = i.value === d.chip ? '' : d.chip; g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.chip === i.value)); }
    else if (d.x === 'c') close(); else if (d.x != null) { extra[d.x].fn(vals()); close(); } };
  // Categoria automática enquanto digita o nome; se a pessoa escolher uma, não mexe mais.
  if (fm.desc && fm.cat) { let auto = !fm.cat.value; const meu = e => { if (e.target === fm.cat || e.target.closest?.('[data-chip]')) auto = false; };
    fm.addEventListener('click', meu); fm.cat.addEventListener('input', meu);
    fm.desc.addEventListener('input', () => { if (!auto) return; fm.cat.value = Inbox.guess(S, fm.desc.value, catList()); fm.querySelectorAll('[data-chip]').forEach(x => x.classList.toggle('on', x.dataset.chip === fm.cat.value)); }); }
  m.querySelector('[autofocus]')?.focus();
}
const close = () => { $('#modal').hidden = true; render(); };

// ---------- lançamentos ----------
const PAY = [['', 'Não informado'], ['cartao', 'Cartão'], ['boleto', 'Boleto'], ['pix', 'PIX'], ['debito', 'Débito'], ['dinheiro', 'Dinheiro']], PAYL = Object.fromEntries(PAY);
const venc = t => (t.due ? `vence ${t.due.slice(8)}/${t.due.slice(5, 7)}` : '');
const atraso = t => t.status === 'aberto' && t.due && t.due < today;
const payTxt = t => (t.pay ? (t.pay === 'cartao' && t.card ? `cartão ${t.card}` : PAYL[t.pay].toLowerCase()) : '');
// categorias de partida, tiradas dos gastos do dono; voltam se a conta ficar sem nenhuma
const CATS = ['Assinaturas', 'Bem-estar', 'Carro', 'Combustível', 'Compras', 'Delivery', 'Energia', 'Escritório', 'Estacionamento', 'Farmácia', 'Impostos', 'Investimento', 'Livros', 'Loteria', 'Mercado', 'Moradia', 'Outros', 'Pedágio', 'Presentes', 'Receita', 'Restaurantes', 'Roupas', 'Saúde', 'Seguros', 'Serviços', 'Telefone e internet'];
const catList = () => [...new Set([...(S.cats || []), ...S.tx.map(t => t.cat), ...S.fixed.map(f => f.cat)].filter(Boolean))].sort((a, b) => a.localeCompare(b));
const cardNames = () => (S.cards || []).map(c => c.name), cardOf = n => (S.cards || []).find(c => c.name === n);
const topCats = () => { const n = {}; S.tx.forEach(x => x.cat && (n[x.cat] = (n[x.cat] || 0) + 1)); return catList().sort((a, b) => (n[b] || 0) - (n[a] || 0)); };
// transforma uma linha (avulsa ou de um fixo) em parcelada: `faltam` conta a própria linha; o valor é o de cada parcela
function parcelar(t, faltam) {
  const g = uid(), f = S.fixed.find(x => x.id === t.fixedId);
  if (f) { S.fixed = S.fixed.filter(x => x !== f); S.tx = S.tx.filter(x => !(x.fixedId === f.id && x !== t && x.status === 'aberto' && x.date > t.date)); }
  delete t.fixedId; t.group = g; t.src = 'parcela';
  S.installments.push({ id: g, desc: t.desc, total: t.cents * faltam, n: faltam });
  S.tx = Calc.reparcel(S.tx, g, t.cents, t.status === 'pago' ? faltam - 1 : faltam, uid);
}
function parcelarForm(t) {
  form('É parcelado', [{ p: `<b>${esc(t.desc)}</b> · ${fmt(t.cents)} por parcela` }, { k: 'n', label: 'Quantas parcelas faltam, contando a deste mês?', type: 'number', value: 2 }],
    v => { const n = Math.round(+v.n); if (!(n >= 1 && n <= 120) || !t.cents) { alert(t.cents ? 'De 1 a 120.' : 'Informe primeiro o valor da parcela.'); return false; } parcelar(t, n); save(); });
}
function instEdit(g) {
  const rows = S.tx.filter(t => t.group === g.id), ab = rows.filter(t => t.status !== 'pago').sort((a, b) => a.date.localeCompare(b.date)), soma = ab.reduce((a, t) => a + t.cents, 0);
  const money = c => (c / 100).toFixed(2).replace('.', ','), acerta = () => { const r = S.tx.filter(t => t.group === g.id); Object.assign(g, { n: r.length || 1, total: r.reduce((a, t) => a + t.cents, 0) }); save(); };
  const poeCat = v => S.tx.forEach(t => { if (t.group === g.id) t.cat = v.cat.trim(); });
  form(esc(g.desc), [{ p: ab.length ? `Faltam ${ab.length} parcelas · ${fmt(soma)}` : 'Tudo pago.' },
    catField(rows[0]?.cat),
    { k: 'val', label: 'Valor de cada parcela que falta', value: ab[0] ? money(ab[0].cents) : '', mode: 'decimal' }, { k: 'n', label: 'Quantas faltam', type: 'number', value: ab.length },
    ...(ab.length ? [{ k: 'quit', label: 'Se for quitar: quanto pagou (vazio = a soma do que falta)', value: '', mode: 'decimal', ph: money(soma) }] : [])],
    v => { const c = parseBRL(v.val), n = Math.round(+v.n); if (!rows.length) return true; if (!(n >= 0 && n <= 120) || (n && !(c > 0))) { alert('Confira o valor e a quantidade.'); return false; }
      poeCat(v); S.tx = Calc.reparcel(S.tx, g.id, c || 0, n, uid); acerta(); },
    ab.length ? [{ label: 'Quitei o restante', fn: v => { poeCat(v); const q = v.quit.trim() ? parseBRL(v.quit) : soma; S.tx = Calc.payoff(S.tx, g.id, isNaN(q) ? soma : q, today, uid); acerta(); } }] : []);
}
// esconde o que não se aplica e troca as perguntas conforme a escolha
function tidyTx() {
  const fm = $('#modal form'), upd = () => {
    const inn = fm.type.value === 'in', open = fm.status.value === 'aberto', card = !inn && fm.pm.value.startsWith('card:');
    const show = (k, on) => { const el = fm[k]; if (!el) return; const box = el.type === 'hidden' ? el.nextElementSibling : el; for (const x of [box, el.type === 'hidden' ? el.previousElementSibling : el.previousElementSibling]) if (x) x.style.display = on ? '' : 'none'; };
    const label = (k, txt) => { const el = fm[k]; el.previousElementSibling.textContent = txt; };
    const pc = !inn && fm.vm.value === 'pct';
    show('vm', !inn); show('kind', pc); for (let i = 0; fm['g' + i]; i++) show('g' + i, pc);
    label('val', pc ? 'Quantos por cento?' : 'Quanto?'); fm.val.placeholder = pc ? '6' : '0,00';
    show('rep', !inn); show('pm', !inn); show('n', !inn && fm.rep?.value === 'parc');
    const btn = v => fm.querySelector(`.seg[data-for=status] [data-seg=${v}]`);
    btn('pago').textContent = inn ? 'Já recebi' : 'Já paguei'; btn('aberto').textContent = inn ? 'Vou receber' : 'Vou pagar';
    label('status', inn ? 'Já recebeu?' : 'Já pagou?');
    label('date', card ? 'Dia da compra' : 'Quando?');
    label('due', card ? 'Vencimento (vazio = sai da fatura)' : inn ? 'Previsto para receber (opcional)' : 'Vencimento (opcional)');
  };
  fm.addEventListener('click', upd); upd();
}
const catField = value => ({ k: 'cat', label: 'Categoria', value: value || '', list: catList(), chips: catList(), ph: 'toque abaixo ou digite' });
function makeFixed(t) {                                        // "repetir todo mês": cria o modelo e já põe nos meses seguintes que estiverem abertos
  const f = { id: uid(), desc: t.desc, cents: t.cents || null, day: Math.min(28, +(t.due || t.date).slice(8) || 1), cat: t.cat || '' };
  const ja = S.fixed.find(x => x.desc.trim().toLowerCase() === t.desc.trim().toLowerCase());
  if (ja) { t.fixedId = ja.id; t.src = 'fixo'; return; }
  S.fixed.push(f); t.fixedId = f.id; t.src = 'fixo';
  for (const m of nextMons()) if (m <= t.date.slice(0, 7)) (S.exclusions ||= []).push(`fx:${f.id}:${m}`);   // não repete antes do mês em que começa
  fillFixed();
}
function txForm(t, preset) {
  const nw = !t;
  t = t || { id: uid(), date: today, type: 'out', desc: '', cents: 0, status: 'pago', cat: '', src: 'manual', ...preset };
  const cards = [...new Set([...cardNames(), ...(t.card ? [t.card] : [])])], pm = t.card ? 'card:' + t.card : t.pay || '';
  const PM = [['pix', 'PIX'], ...(cards.length ? cards.map(n => ['card:' + n, esc(n)]) : [['cartao', 'Cartão']]), ['boleto', 'Boleto'], ['debito', 'Débito'], ['dinheiro', 'Dinheiro']];
  const rule = nw ? undefined : pctOf(t), names = incNames(t.date.slice(0, 7));
  form(nw ? 'Novo lançamento' : 'Editar', [
    { k: 'type', label: '', options: [['out', 'Gastei'], ['in', 'Ganhei']], value: t.type, seg: true },
    { k: 'vm', label: 'Valor em', options: [['', 'Reais'], ['pct', 'Porcentagem dos ganhos']], value: rule ? 'pct' : '', seg: true },
    { k: 'val', label: 'Quanto?', value: rule ? pctTxt(rule.p) : t.cents ? (t.cents / 100).toFixed(2).replace('.', ',') : '', mode: 'decimal', ph: '0,00', big: true, focus: nw },
    { k: 'kind', label: 'É gasto ou investimento?', options: [['out', 'Gasto'], ['save', 'Investimento']], value: t.cat === 'Investimento' ? 'save' : 'out', seg: true },
    ...incFields(names, rule),
    { k: 'desc', label: 'Com o quê?', value: t.desc, ph: 'ex.: mercado, aluguel' },
    { k: 'cat', label: 'Categoria', value: t.cat, list: catList(), chips: topCats(), ph: 'toque abaixo ou digite' },
    ...(t.fixedId || t.group ? [] : [{ k: 'rep', label: 'Se repete?', options: [['', 'Só uma vez'], ['parc', 'Parcelado'], ['fixo', 'Todo mês']], value: '', seg: true }]),
    { k: 'n', label: nw ? 'Em quantas vezes? (o valor acima é o total)' : 'Quantas parcelas faltam, contando esta? (o valor acima é o de cada uma)', type: 'number', value: 2 },
    { k: 'status', label: 'Já pagou?', options: [['pago', 'Já paguei'], ['aberto', 'Vou pagar']], value: t.status, seg: true },
    { k: 'pm', label: 'Como?', options: PM, value: pm, seg: true },
    { k: 'date', label: 'Quando?', type: 'date', value: t.date },
    { k: 'due', label: 'Vencimento', type: 'date', value: t.due || '' },
    ...(nw ? [{ det: 'Paguei só uma parte' }, { k: 'part', label: 'Quanto já foi (R$)', value: '', mode: 'decimal', ph: '0,00' }] : [])],
    v => { const out = v.type === 'out', pc = out && v.vm === 'pct', r = pc ? { p: parsePct(v.val), skip: readSkip(names, v, rule) } : null;
      if (pc && isNaN(r.p)) { alert('Informe uma porcentagem de 0 a 100.'); return false; }
      if (pc && v.rep === 'parc') { alert('Porcentagem não pode ser parcelada. Escolha “Só uma vez” ou “Todo mês”.'); return false; }
      const c = pc ? pctValue(r, v.date.slice(0, 7)) : parseBRL(v.val), part = v.part ? parseBRL(v.part) : 0, parc = out && v.rep === 'parc', n = parc ? Math.round(+v.n || 0) : 1;
      const card = out && v.pm.startsWith('card:') ? v.pm.slice(5) : '', pay = card ? 'cartao' : out ? v.pm : '', cd = cardOf(card), desc = v.desc.trim(), fixo = out && v.rep === 'fixo';
      if (!desc || isNaN(c)) { alert('Informe o valor e com o que foi.'); return false; }
      if (parc && (n < 2 || n > 120)) { alert('Parcelado: de 2 a 120 vezes.'); return false; }
      if (nw && v.part && (isNaN(part) || part < 0 || part > c)) { alert('O que já foi não pode passar do valor total.'); return false; }
      if (n > 1 && part) { alert('Parcelado: deixe “paguei só uma parte” vazio.'); return false; }
      const base = { type: v.type, cat: pc && v.kind === 'save' ? 'Investimento' : pc && v.cat.trim() === 'Investimento' ? '' : v.cat.trim(), ...(pay && { pay }), ...(card && { card }) };
      const due1 = v.due || (cd ? Calc.cardDue(v.date, cd.best, cd.due) : v.status === 'aberto' ? v.date : '');   // vazio: fatura do cartão, ou a própria data se ainda falta pagar
      if (nw && n > 1) { const g = uid(), dues = v.due ? Calc.installments(c, n, v.due).map(p => p.date) : null; S.installments.push({ id: g, desc, total: c, n });          // a 1ª parcela segue a situação escolhida; as demais ficam em aberto
        for (const p of Calc.installments(c, n, v.date)) S.tx.push({ id: uid(), group: g, date: p.date, desc: `${desc} (${p.k}/${n})`, cents: p.cents, status: p.k === 1 ? v.status : 'aberto', src: 'parcela', ...base, due: dues ? dues[p.k - 1] : cd ? Calc.cardDue(p.date, cd.best, cd.due) : p.date });
        save(); return; }
      delete t.pay; delete t.card; delete t.due; if (t.cents !== c || v.status !== t.status) delete t.got; Object.assign(t, base, { desc, cents: c, date: v.date, status: v.status }, due1 && { due: due1 });
      if (nw && part > 0 && part < c) { t.got = part; t.status = 'aberto'; } else if (nw && part >= c && c > 0) t.status = 'pago';   // só uma parte: a linha fica cheia, com o que já entrou
      else if (t.status === 'pago') delete t.got;
      if (nw) S.tx.push(t); if (parc && !nw) parcelar(t, n); if (fixo && !t.fixedId) makeFixed(t);
      const key = t.fixedId || t.id;
      if (pc) { (cfg().pctx ||= {})[key] = r; const f = S.fixed.find(x => x.id === t.fixedId); if (f) f.cents = null; } else if (S.cfg?.pctx) delete S.cfg.pctx[key];
      save(); },
    nw ? [] : [{ label: 'Excluir', cls: 'del', fn: () => { const i = S.tx.findIndex(x => x.id === t.id), was = !!t.key && (S.exclusions || []).includes(t.key);   // sem confirm(): o celular pode bloquear a janelinha; exclui e deixa Desfazer
      S.tx.splice(i, 1); Inbox.forget(S, t); save(); offerUndo(null, 'Lançamento excluído', 15000);
      undo.fn = () => { S.tx.splice(Math.min(i, S.tx.length), 0, t); if (t.key && !was) S.exclusions = S.exclusions.filter(k => k !== t.key); }; } }]);
  tidyTx();
}
// ---------- assistente: frase ou voz -> lançamentos (sempre confirma antes de gravar) ----------
let iaNote = '', iaBusy = false;
function addAssist(it) {
  const base = { type: it.type, cat: it.cat, ...(it.pay && { pay: it.pay }), ...(it.card && it.pay === 'cartao' && { card: it.card }), ...(it.due && { due: it.due }) };
  const made = [];
  if (it.n > 1 && it.type === 'out') { const g = uid(); made.g = g; S.installments.push({ id: g, desc: it.desc, total: it.cents, n: it.n }); const dues = it.due ? Calc.installments(it.cents, it.n, it.due) : null;
    for (const p of Calc.installments(it.cents, it.n, it.date)) S.tx.push({ id: made[made.push(uid()) - 1], group: g, date: p.date, desc: `${it.desc} (${p.k}/${it.n})`, cents: p.cents, status: p.k === 1 ? it.status : 'aberto', src: 'parcela', ...base, ...(dues && { due: dues[p.k - 1].date }) });
  } else S.tx.push({ id: made[made.push(uid()) - 1], date: it.date, desc: it.desc, cents: it.cents, status: it.status, src: 'manual', ...base });
  return made;
}
async function assistRun(text) {
  text = text.trim(); if (!text || iaBusy) return;
  const ctx = { today, S, cards: cardNames(), cats: catList() }; let itens = [], how = 'simples';
  if (db && sbc && !SIMPLE) {
    iaBusy = true; iaNote = 'Entendendo…'; render();
    try { const { data, error } = await Promise.race([sbc.functions.invoke('lancar-ia', { body: { texto: text, hoje: today, categorias: catList() } }), new Promise((_, no) => setTimeout(() => no(new Error('demorou')), 8000))]);
      if (error) throw new Error(error.message); itens = Assist.fromAI(data.itens, ctx); if (itens.length) how = 'IA'; } catch { /* sem chave ou fora do ar: cai no modo simples */ }
    iaBusy = false;
  }
  if (!itens.length) itens = Assist.parse(text, ctx);
  iaNote = ''; render(); if (!itens.length) return alert('Não achei um valor nessa frase. Ex.: “gastei 45,90 no mercado”.');
  const cm = Assist.matchCard(text, cardNames());
  itens.forEach(it => { if (!it.cat) it.cat = Inbox.guess(S, it.desc, catList()); if (cm && !it.card) { it.card = cm.name; it.pay = 'cartao'; }
    const cd = cardOf(it.card); if (cd && !it.due) it.due = Calc.cardDue(it.date, cd.best, cd.due); });
  const line = it => `<b>${esc(it.desc)}</b> · ${fmt(it.cents)}${it.n > 1 ? ` em ${it.n}x` : ''}<br><span class="mut">${it.type === 'in' ? 'receita' : 'despesa'} · ${it.cat ? esc(it.cat) : 'sem categoria'} · ${it.date.slice(8)}/${it.date.slice(5, 7)}${it.pay ? ' · ' + esc(payTxt(it)) : ''}${it.due ? ' · ' + venc(it) : ''} · ${it.status === 'pago' ? (it.type === 'in' ? 'recebido' : 'pago') : 'em aberto'}</span>`;
  form('Confirmar', [...itens.map(it => ({ p: line(it) })), { p: how === 'IA' ? 'Entendido com IA.' : 'Modo simples (sem IA). Confira os dados.' }],
    () => { const made = itens.map(addAssist), ids = new Set(made.flat()), gs = new Set(made.map(m => m.g).filter(Boolean)); save(); offerUndo(null, `${itens.length} lançado${itens.length > 1 ? 's' : ''}`, 15000);
      undo.fn = () => { S.tx = S.tx.filter(x => !ids.has(x.id)); S.installments = S.installments.filter(g => !gs.has(g.id)); }; },
    itens.length === 1 && itens[0].n === 1 ? [{ label: 'Editar', fn: () => txForm(null, { type: itens[0].type, desc: itens[0].desc, cents: itens[0].cents, date: itens[0].date, status: itens[0].status, cat: itens[0].cat, pay: itens[0].pay, card: itens[0].card, due: itens[0].due }) }] : [], 'Lançar');
}
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null;
const MIC_ERR = { 'not-allowed': 'O microfone está bloqueado. Libere em Configurações do site/app → Microfone.', 'service-not-allowed': 'Este aparelho não deixa o app usar o ditado. Use o microfone do teclado.', 'audio-capture': 'Não achei o microfone.', network: 'O ditado precisa de internet.', 'no-speech': 'Não ouvi nada. Toque no microfone e fale.' };
function listen() {
  if (rec) return rec.stop();
  const say = t => { iaNote = t; const n = $('#ianote'); if (n) n.textContent = t; };
  if (!SR) return say('Sem ditado neste navegador. Toque no campo e use o microfone do teclado.');
  const mic = on => document.querySelector('[data-act="mic"]')?.classList.toggle('rec', on);
  let text = '', err = '';
  const r = new SR(); r.lang = 'pt-BR'; r.interimResults = true; r.maxAlternatives = 1;
  r.onresult = e => { text = [...e.results].map(x => x[0].transcript).join(' '); const i = $('#ia'); if (i) i.value = text; };
  r.onerror = e => { err = MIC_ERR[e.error] || 'O ditado falhou (' + e.error + '). Use o microfone do teclado.'; };
  r.onend = () => { rec = null; mic(false); if (text.trim()) { say(''); assistRun(text); } else say(err || MIC_ERR['no-speech']); };
  try { r.start(); } catch { return say('Não consegui abrir o microfone. Use o microfone do teclado.'); }
  rec = r; mic(true); say('Ouvindo… fale agora');
}
const iaCard = () => `<form class="card ia" data-ia><label for="ia" class="mut">Lançar por texto ou voz</label><div class="iarow"><input id="ia" placeholder="gastei 45 no mercado, no nubank" autocomplete="off" maxlength="600"><button type="button" class="sec mic" data-act="mic" aria-label="Falar"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></svg></button><button>Lançar</button></div><div class="mut" id="ianote" role="status">${esc(iaNote)}</div></form>`;
// ---------- categorias ----------
function renameCat(old, nw) {
  const lim = S.cfg?.lim; if (lim?.[old]) { lim[nw] ||= lim[old]; delete lim[old]; }
  S.cats = [...new Set([...(S.cats || []).map(c => (c === old ? nw : c)), nw])];
  [...S.tx, ...S.fixed, ...(S.inbox || [])].forEach(x => { if (x.cat === old) x.cat = nw; });
}
function removeCat(old) { delete S.cfg?.lim?.[old]; S.cats = (S.cats || []).filter(c => c !== old); [...S.tx, ...S.fixed, ...(S.inbox || [])].forEach(x => { if (x.cat === old) x.cat = ''; }); }
function catForm(old) {
  const cnt = S.tx.filter(t => t.cat === old).length + S.fixed.filter(f => f.cat === old).length;
  form('Editar categoria', [{ k: 'n', label: 'Nome', value: old }, { p: `${cnt} lançamento${cnt === 1 ? '' : 's'} usa${cnt === 1 ? '' : 'm'} esta categoria. Mudar o nome muda em todos.` }],
    v => { const nn = v.n.trim(); if (!nn) return false; if (nn !== old) renameCat(old, nn); save(); },
    [{ label: 'Excluir', cls: 'del', fn: () => setTimeout(() => form('Excluir categoria?', [{ p: `“${esc(old)}” sai da lista. Os ${cnt} lançamentos continuam, só ficam sem categoria.` }], () => { removeCat(old); save(); }, [], 'Excluir'), 0) }]);
}
const weekCard = () => { const w = Calc.week(S.tx.filter(t => !Calc.isSave(t)), today), max = Math.max(...w.days, 1), d = w.prev ? Math.round((w.total - w.prev) / w.prev * 100) : null;
  return `<div class="card"><div class="mut">Gastos essa semana</div><div class="row"><div class="big">${fmt(w.total)}</div>${d === null ? '' : `<div class="delta ${d > 0 ? 'bad' : ''}">${d > 0 ? '↑' : '↓'} ${Math.abs(d)}% vs. semana passada</div>`}</div>
  <div class="wk" role="img" aria-label="Gastos por dia: ${w.days.map((c, i) => ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'][i] + ' ' + fmt(c)).join(', ')}">${w.days.map((c, i) => `<div class="${i === w.todayIdx ? 'hoje' : ''}"><i style="height:${c ? Math.max(6, Math.round(c / max * 100)) : 0}%"${c ? '' : ' class="zero"'}></i><span>${['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'][i]}</span></div>`).join('')}</div></div>`; };
const catCls = c => 'c' + (1 + [...(c || '?')].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 5);
// botão de situação: um toque marca/desmarca
const payBtn = t => { const ok = t.status === 'pago', [feito, marcar] = t.type === 'in' ? ['Recebido', 'Marcar recebido'] : Calc.isSave(t) ? ['Guardado', 'Marcar guardado'] : ['Pago', 'Marcar pago'];
  return `<button type="button" class="pg ${ok ? 'on' : ''}" data-act="tog" data-id="${t.id}" aria-pressed="${ok}" aria-label="${feito}: ${esc(t.desc)}"><i aria-hidden="true">${ok ? '✓' : ''}</i>${ok ? feito : marcar}</button>`; };
const txRow = t => `<div class="item" data-act="tx" data-id="${t.id}"><div class="ico ${catCls(t.cat)}" aria-hidden="true">${esc((t.cat || t.desc || '?').trim().charAt(0).toUpperCase())}</div><div class="grow"><div>${esc(t.desc)}</div><div class="mut">${t.date.slice(8)}/${t.date.slice(5, 7)}${t.cat ? ' · ' + esc(t.cat) : ''}${payTxt(t) ? ' · ' + payTxt(t) : ''}${venc(t) ? ' · ' + venc(t) : ''}</div></div>
  <div style="text-align:right"><div class="${t.type === 'in' ? 'ok' : ''}">${t.type === 'in' ? '+' : '−'}${fmt(t.cents)}</div>${payBtn(t)}</div></div>`;
const nextMons = () => Array.from({ length: 13 }, (_, i) => { const d = new Date(+today.slice(0, 4), +today.slice(5, 7) - 1 + i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
const monSel = () => { const ms = [...new Set([...S.tx.map(t => t.date.slice(0, 7)), ...nextMons(), mon])].sort();
  return `<select class="mon" data-act="mon">${ms.map(m => `<option value="${m}" ${m === mon ? 'selected' : ''}>${monLabel(m)}</option>`).join('')}</select>`; };

// ---------- fixos e parcelados ----------
// Fixo do mês: o valor vem do padrão; se o fixo é variável, usa o último valor conhecido como estimativa (você ajusta só naquele mês).
function addFixed(m, only) {
  let n = 0;
  for (const f of only ? [only] : S.fixed) if (!S.tx.some(t => t.date.startsWith(m) && (t.fixedId === f.id || t.desc.trim().toLowerCase() === f.desc.trim().toLowerCase()))) {
    const last = [...S.tx].filter(t => t.fixedId === f.id && t.cents).sort((x, y) => y.date.localeCompare(x.date))[0]?.cents, d = `${m}-${String(f.day || 1).padStart(2, '0')}`;
    S.tx.push({ id: f.id.slice(0, 30) + m.replace('-', ''), fixedId: f.id, date: d, due: d, type: 'out', desc: f.desc, cents: f.cents ?? last ?? 0, status: 'aberto', cat: f.cat || '', src: 'fixo' }); n++;
  }
  return n;
}
// Ordem dos fixos escolhida pelo usuário: guardada como uma linha 'ordem:' em S.exclusions, que já sobe para a nuvem (sem coluna nova no banco).
// shortcut: 8 primeiros caracteres do id; upgrade: coluna position em fixed_expenses se a lista passar de ~250.
const fixRank = id => { const o = (S.exclusions || []).find(k => k.startsWith('ordem:')), i = o ? o.slice(6).split(',').indexOf(String(id).slice(0, 8)) : -1; return i < 0 ? 1e6 : i; };
const fixSorted = () => [...S.fixed].sort((a, b) => fixRank(a.id) - fixRank(b.id));
function saveOrder(ids) {
  S.exclusions = [...(S.exclusions || []).filter(k => !k.startsWith('ordem:')), 'ordem:' + ids.map(x => x.slice(0, 8)).join(',')]; save();
}
function moveFixed(id, passo) {                                // teclado: setas com o puxador em foco
  const l = fixSorted().map(f => f.id), i = l.indexOf(id), j = i + passo; if (i < 0 || j < 0 || j >= l.length) return;
  [l[i], l[j]] = [l[j], l[i]]; saveOrder(l); render(); document.querySelector(`.grip[data-id="${id}"]`)?.focus();
}
// Arrastar pelo puxador. Quem se move no DOM são as vizinhas, assim o dedo continua preso à mesma linha.
document.addEventListener('pointerdown', e => {
  const g = e.target.closest?.('.grip'); if (!g) return; e.preventDefault();
  const row = g.closest('.item'), ids = () => [...row.parentElement.querySelectorAll('.item[data-id]')].map(x => x.dataset.id), antes = String(ids());
  row.classList.add('drag');
  const move = ev => {
    let n; while ((n = row.previousElementSibling)?.dataset.id && ev.clientY < n.getBoundingClientRect().top + n.offsetHeight / 2) row.after(n);
    while ((n = row.nextElementSibling)?.dataset.id && ev.clientY > n.getBoundingClientRect().top + n.offsetHeight / 2) row.before(n);
    if (ev.clientY < 90) scrollBy(0, -14); else if (ev.clientY > innerHeight - 130) scrollBy(0, 14);
  };
  const end = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); row.classList.remove('drag'); if (String(ids()) !== antes) saveOrder(ids()); };
  addEventListener('pointermove', move); addEventListener('pointerup', end); addEventListener('pointercancel', end);
});
document.addEventListener('keydown', e => { const g = e.target.closest?.('.grip'), p = { ArrowUp: -1, ArrowDown: 1 }[e.key]; if (g && p) { e.preventDefault(); moveFixed(g.dataset.id, p); } });
// Os fixos entram sozinhos nos próximos meses do seletor, uma vez por fixo e por mês (marcado em S.exclusions, que sobe para a nuvem): linha apagada não volta.
// O mês atual não é preenchido aqui (só ao criar um fixo), para não encher de "vencido" um mês já em andamento.
function fillFixed() {
  if (booting) return;
  const done = new Set(S.exclusions ||= []); let mudou = false;
  for (const m of nextMons().slice(1)) for (const f of S.fixed) if (!done.has(`fx:${f.id}:${m}`)) { addFixed(m, f); S.exclusions.push(`fx:${f.id}:${m}`); mudou = true; }
  if (mudou) save();
}
function genFixed() {
  const n = addFixed(mon); save();
  alert(n ? `${n} fixo${n === 1 ? '' : 's'} gerado${n === 1 ? '' : 's'} em ${monLabel(mon)}. Toque na linha para ajustar o valor só deste mês.` : 'Todos os fixos já estão neste mês.'); render();
}
function fixoForm(t) {                                         // toque num fixo: valor só deste mês (e, se quiser, dos próximos)
  if (pctOf(t)) return txForm(t);
  const f = S.fixed.find(x => x.id === t.fixedId), padrao = f ? (f.cents ? fmt(f.cents) : 'variável') : '—';
  const apply = v => { const c = v.val.trim() ? parseBRL(v.val) : t.cents; if (isNaN(c) || c < 0) return false; t.cents = c; delete t.got;
    const after = t.date; if (v.due) t.due = v.due;
    const cat = v.cat.trim(); if (cat !== (t.cat || '')) { if (f) f.cat = cat; S.tx.forEach(x => { if (x === t || (f && x.fixedId === f.id)) x.cat = cat; }); }
    if (v.rem && f) { const day = Math.min(28, +(v.due || t.date).slice(8)), dd = String(day).padStart(2, '0'); f.day = day; if (c) f.cents = c;
      S.tx.forEach(x => { if (x.fixedId === f.id && x.date > after && x.status === 'aberto') { if (c) x.cents = c; x.date = x.due = `${x.date.slice(0, 8)}${dd}`; } }); } return true; };
  form(esc(t.desc), [{ p: `${monLabel(t.date.slice(0, 7))} · valor padrão: ${padrao}${t.cents ? '' : '<br><b>Informe o valor deste mês.</b>'}` },
    { k: 'val', label: 'Valor deste mês (R$)', value: t.cents ? (t.cents / 100).toFixed(2).replace('.', ',') : '', mode: 'decimal', ph: '0,00' },
    { k: 'due', label: 'Vence em', type: 'date', value: t.due || t.date },
    catField(t.cat),
    { k: 'rem', label: 'Repetir este valor e este dia nos próximos meses', type: 'checkbox', value: false }],
    v => { if (!apply(v)) { alert('Informe um valor válido.'); return false; } save(); },
    [{ label: t.status === 'pago' ? 'Reabrir' : 'Paguei', fn: v => { if (t.status === 'pago') t.status = 'aberto'; else if (apply(v)) t.status = 'pago'; save(); } }, { label: 'É parcelado', fn: v => { apply(v); save(); setTimeout(() => parcelarForm(t), 0); } }, { label: 'Mais opções', fn: () => setTimeout(() => txForm(t), 0) }]);
}
function fixedForm(f) {
  const nw = !f; f = f || { id: uid(), desc: '', cents: null, day: 1, cat: '' };
  const rule = S.cfg?.pctx?.[f.id], names = incNames(today.slice(0, 7));
  form(nw ? 'Novo gasto fixo' : 'Editar fixo', [
    { k: 'desc', label: 'Descrição', value: f.desc }, { k: 'val', label: 'Valor (R$) — vazio se variável', value: f.cents ? (f.cents / 100).toFixed(2).replace('.', ',') : '', mode: 'decimal' },
    { k: 'pct', label: 'Ou porcentagem dos ganhos (%)', value: rule ? pctTxt(rule.p) : '', mode: 'decimal', ph: 'vazio = usa o valor em reais' }, ...incFields(names, rule),
    { k: 'day', label: 'Dia do vencimento', type: 'number', value: f.day }, catField(f.cat),
    ...(nw ? [] : [{ k: 'from', label: 'Mudança vale a partir de', options: nextMons().map(m => [m, monLabel(m)]), value: today.slice(0, 7) }])],
    v => { if (!v.desc.trim()) return false; const p = v.pct.trim() ? parsePct(v.pct) : 0, c = p ? NaN : parseBRL(v.val);
      if (Number.isNaN(p)) { alert('Informe uma porcentagem de 0 a 100.'); return false; }
      if (p) (cfg().pctx ||= {})[f.id] = { p, skip: readSkip(names, v, rule) }; else if (S.cfg?.pctx) delete S.cfg.pctx[f.id];
      const antes = { ...f };
      Object.assign(f, { desc: v.desc.trim(), cents: isNaN(c) ? null : c, day: Math.min(28, Math.max(1, +v.day || 1)), cat: v.cat.trim() });
      if (f.desc !== antes.desc) S.tx.forEach(t => { if (t.fixedId === f.id) t.desc = f.desc; });   // nome novo vale para todos os meses
      if (f.cat !== antes.cat) S.tx.forEach(t => { if (t.fixedId === f.id) t.cat = f.cat; });   // categoria vale para todos os meses, pagos também
      if (nw) { S.fixed.push(f); addFixed(today.slice(0, 7), f); fillFixed(); }
      else for (const t of S.tx) if (t.fixedId === f.id && t.status === 'aberto' && !t.got && t.date.slice(0, 7) >= v.from) {
        t.desc = f.desc; t.cat = f.cat; if (f.cents && f.cents !== antes.cents) t.cents = f.cents;
        if (f.day !== antes.day) t.date = t.due = `${t.date.slice(0, 8)}${String(f.day).padStart(2, '0')}`; }
      save(); },
    nw ? [] : [{ label: 'Encerrar (não pago mais)', cls: 'del', fn: () => { S.fixed = S.fixed.filter(x => x.id !== f.id); S.tx = S.tx.filter(t => !(t.fixedId === f.id && t.status === 'aberto' && t.date.slice(0, 7) > today.slice(0, 7))); save(); } }]);
}
function instForm() {
  form('Compra parcelada', [{ k: 'desc', label: 'Descrição' }, { k: 'val', label: 'Valor de cada parcela (R$)', mode: 'decimal' },
    { k: 'n', label: 'Nº de parcelas', type: 'number', value: 3 }, { k: 'date', label: 'Data da 1ª parcela', type: 'date', value: today }, catField('')],
    v => { const n = Math.round(+v.n), c = Math.round(parseBRL(v.val) * n); if (!v.desc.trim() || isNaN(c) || n < 1 || n > 120) { alert('Confira descrição, valor e parcelas (1 a 120).'); return false; }
      const g = uid(); S.installments.push({ id: g, desc: v.desc.trim(), total: c, n });
      for (const p of Calc.installments(c, n, v.date)) S.tx.push({ id: uid(), group: g, date: p.date, type: 'out', desc: `${v.desc.trim()} (${p.k}/${n})`, cents: p.cents, status: 'aberto', cat: v.cat.trim(), src: 'parcela' });
      save(); });
}

// ---------- investimentos ----------
delete S.px; delete S.pxAt;                                    // histórico do cartão removido: libera espaço do aparelho
const prc = () => S.price || 0;
// Cotação BTC/BRL: tenta a Binance e, se falhar ou vier lixo, a Coinbase. Nunca grava NaN.
const PSRC = [['https://api.binance.com/api/v3/ticker/price?symbol=BTCBRL', j => j.price], ['https://api.coinbase.com/v2/prices/BTC-BRL/spot', j => j.data?.amount]];
let priceBusy = false, priceTry = 0;
async function fetchPrice() {
  for (const [u, get] of PSRC) { try { const v = parseFloat(get(await (await fetch(u, { signal: AbortSignal.timeout(8000) })).json())); if (v > 0 && isFinite(v)) return Math.round(v * 100); } catch { /* próxima fonte */ } }
  return 0;
}
async function refreshPrice(silent) {
  if (priceBusy) return; priceBusy = true; priceTry = Date.now(); render();
  const c = await fetchPrice(); priceBusy = false;
  if (c) { S.price = c; S.priceAt = new Date().toISOString(); save(); ensureHist(true); render(); return; }
  render(); if (!silent) form('Cotação manual', [{ p: 'Não consegui buscar a cotação agora. Digite o preço do BTC:' }, { k: 'p', label: 'Preço do BTC (R$)', mode: 'decimal' }], v => { const x = parseBRL(v.p); if (isNaN(x) || x <= 0) return false; S.price = x; S.priceAt = new Date().toISOString(); save(); });
}
const autoPrice = () => { if (!priceBusy && Date.now() - priceTry > 60e3 && (!S.priceAt || Date.now() - Date.parse(S.priceAt) > 5 * 60e3)) setTimeout(() => refreshPrice(true), 0); };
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
      <div class="btns"><button data-act="addop" data-id="${p.id}">+ Operação</button><button class="sec" data-act="editport" data-id="${p.id}">Editar carteira</button></div>` : ''}</div>`;
}

// ---------- limites, porcentagem e investimentos manuais (S.cfg) ----------
const cfg = () => (S.cfg ||= {});
const moneyVal = c => (c ? (c / 100).toFixed(2).replace('.', ',') : '');
function limitForm(cat) {
  const lim = S.cfg?.lim || {}, nw = cat === undefined;
  const opts = [['', 'Total do mês'], ...catList().filter(c => c !== 'Investimento' && c !== 'Receita').map(c => [esc(c), esc(c)])].filter(o => !nw || !lim[o[0]]);
  form(nw ? 'Novo limite' : 'Limite: ' + esc(cat || 'Total do mês'), [...(nw ? [{ k: 'cat', label: 'Onde limitar?', options: opts, value: opts[0]?.[0] }] : []),
    { k: 'val', label: 'Limite por mês (R$)', value: moneyVal(lim[cat]), mode: 'decimal', ph: '0,00', big: true }, { p: 'Avisa ao chegar em 80% e quando passar.' }],
    v => { const c = parseBRL(v.val); if (!(c > 0)) { alert('Informe um valor maior que zero.'); return false; } (cfg().lim ||= {})[nw ? v.cat : cat] = c; save(); },
    nw ? [] : [{ label: 'Excluir', cls: 'del', fn: () => { delete cfg().lim[cat]; save(); } }]);
}
const limitsTop = () => { const l = Smart.limits(S, mon).filter(x => x.pct >= 0.8);
  return l.length ? `<div class="card avisos" data-act="goto" data-id="limits" role="status">${l.map(x => `<div class="aviso ${x.pct >= 1 ? 'bad' : 'warn'}"><i aria-hidden="true"></i><span>${esc(Smart.limitText(x))}</span></div>`).join('')}</div>` : ''; };
const SIMPLE = typeof CONFIG !== 'undefined' && !!CONFIG.simple;   // cópia sem nuvem: patrimônio no lugar da evolução do BTC
const TIPOS = ['CDB', 'Tesouro', 'LCI/LCA', 'Poupança', 'Ações', 'Fundos', 'Cripto', 'Outro'], tipoDe = x => x.kind || 'Outro';
let kindSel = '';
const others = () => S.cfg?.inv || [];
const otherTotal = () => others().reduce((s, x) => s + x.value, 0);
function otherForm(x) {
  const nw = !x; x = x || { id: uid(), name: '', cents: 0, value: 0, date: today };
  form(nw ? 'Lançar investimento' : 'Editar investimento', [
    { k: 'kind', label: 'Tipo', options: TIPOS.map(t => [t, t]), value: tipoDe(x) },
    { k: 'name', label: 'Nome', value: x.name, ph: 'ex.: CDB do Nubank', max: 60 },
    { k: 'val', label: 'Quanto apliquei (R$)', value: moneyVal(x.cents), mode: 'decimal', ph: '0,00' },
    { k: 'now', label: 'Quanto vale hoje (R$) — vazio = o aplicado', value: x.value !== x.cents ? moneyVal(x.value) : '', mode: 'decimal', ph: '0,00' },
    { k: 'date', label: 'Data', type: 'date', value: x.date }],
    v => { const c = parseBRL(v.val), now = v.now.trim() ? parseBRL(v.now) : c; if (!v.name.trim() || !(c > 0) || !(now >= 0)) { alert('Informe o nome e o valor aplicado.'); return false; }
      if (now !== (nw ? c : x.value)) x.hist = [...(x.hist || []).filter(h => h.date !== today), { date: today, value: now }];   // guarda quanto valia neste dia
      Object.assign(x, { kind: v.kind, name: v.name.trim(), cents: c, value: now, date: v.date }); if (nw) (cfg().inv ||= []).push(x); save(); },
    nw ? [] : [{ label: 'Excluir', cls: 'del', fn: () => { const i = cfg().inv.indexOf(x); cfg().inv.splice(i, 1); save(); offerUndo(null, 'Investimento excluído', 15000); undo.fn = () => { cfg().inv.splice(i, 0, x); }; } }]);
}
function otherCard() {
  return `<div class="row" style="margin-top:16px"><h2 style="margin:0">Outros investimentos</h2><button class="sec" data-act="addother">+ Lançar</button></div>
    <div class="card">${others().map(x => { const d = x.value - x.cents; return `<div class="item" data-act="other" data-id="${x.id}"><div class="grow"><div>${esc(x.name)}</div><div class="mut">${esc(tipoDe(x))} · aplicado ${fmt(x.cents)} em ${x.date.split('-').reverse().join('/')}</div></div><div style="text-align:right"><div>${fmt(x.value)}</div>${d ? `<div class="${d < 0 ? 'bad' : 'ok'}">${d < 0 ? '−' : '+'}${fmt(Math.abs(d))}</div>` : ''}</div></div>`; }).join('') || '<span class="mut">CDB, Tesouro, ações: lance aqui à mão.</span>'}</div>`;
}
function wealthCard() {
  const kinds = [...new Set(others().map(tipoDe))]; if (!kinds.includes(kindSel)) kindSel = '';
  const l = others().filter(x => !kindSel || tipoDe(x) === kindSel), ser = Calc.wealth(l, today), v = l.reduce((s, x) => s + x.value, 0), c = l.reduce((s, x) => s + x.cents, 0);
  return `<h2>Evolução do patrimônio</h2><div class="card">
    ${kinds.length > 1 ? `<div class="pills" role="tablist">${['', ...kinds].map(k => `<button role="tab" aria-selected="${k === kindSel}" class="pill sm ${k === kindSel ? 'on' : ''}" data-act="kind" data-id="${esc(k)}">${esc(k || 'Tudo')}</button>`).join('')}</div>` : ''}
    ${l.length ? `<div class="row"><span class="mut">Vale ${fmt(v)} · aplicado ${fmt(c)}</span><span class="${v < c ? 'bad' : 'ok'}">${v < c ? '−' : '+'}${fmt(Math.abs(v - c))}</span></div>` : ''}
    ${ser.length > 1 ? `<div id="iread-evo" class="mut iread"></div>${evoChart(ser, true, 'evo', { label: 'Evolução do patrimônio e do valor aplicado' })}<div class="legend"><span><i class="lg v"></i>Patrimônio</span><span><i class="lg a"></i>Aplicado</span></div>` : `<p class="mut">${l.length ? 'O gráfico aparece a partir de dois dias diferentes.' : 'Lance um investimento para ver a evolução.'}</p>`}</div>`;
}
// Lançamento por porcentagem dos ganhos (imposto, investimento...). Regra em S.cfg.pctx, pela chave do fixo ou do lançamento;
// `skip` = nomes de ganhos que não entram. Linha em aberto acompanha os ganhos do mês dela; paga não muda.
const pctKey = d => (d || '').trim().toLowerCase(), pctTxt = n => String(n).replace('.', ',');
const pctOf = t => (t.type === 'out' ? S.cfg?.pctx?.[t.fixedId || t.id] : undefined);
const incomes = () => S.tx.filter(x => x.type === 'in' && x.src !== 'openfinance');
const pctValue = (r, m) => Math.round(incomes().reduce((a, x) => a + (x.date.startsWith(m) && !r.skip.includes(pctKey(x.desc)) ? x.cents : 0), 0) * r.p / 100);
function applyPct() { if (!S.cfg?.pctx) return; for (const t of S.tx) { const r = t.status === 'aberto' && !t.got && pctOf(t); if (r) t.cents = pctValue(r, t.date.slice(0, 7)); } }
const incNames = m => { const all = incomes(), l = all.filter(x => x.date.startsWith(m)); return [...new Map((l.length ? l : all).map(x => [pctKey(x.desc), x.desc])).entries()]; };
const incFields = (names, r) => names.map(([k, d], i) => ({ k: 'g' + i, label: 'Conta o ganho "' + esc(d) + '"?', options: [['s', 'Sim'], ['n', 'Não']], value: r?.skip.includes(k) ? 'n' : 's' }));
const readSkip = (names, v, r) => [...(r?.skip || []).filter(k => !names.some(x => x[0] === k)), ...names.filter((x, i) => v['g' + i] === 'n').map(x => x[0])];
const parsePct = v => { const n = +String(v || '').replace('%', '').replace(',', '.').trim(); return n > 0 && n <= 100 ? n : NaN; };
function cardForm(c) {
  const nw = !c; c = c || { id: uid(), name: '', best: 1, due: 10 };
  form(nw ? 'Novo cartão' : 'Editar cartão', [{ k: 'name', label: 'Nome', value: c.name, chips: nw ? ['Santander', 'Nubank', 'C6 Bank', 'Itaú', 'Inter'] : undefined, ph: 'ex.: Nubank', max: 30 },
    { k: 'best', label: 'Melhor dia de compra (1 a 31)', type: 'number', value: c.best }, { k: 'due', label: 'Dia do vencimento da fatura (1 a 31)', type: 'number', value: c.due },
    { p: 'O melhor dia de compra é o primeiro dia depois do fechamento da fatura: comprando nele, a compra vai para a fatura seguinte.' }],
    v => { const name = v.name.trim(), best = Math.round(+v.best), due = Math.round(+v.due);
      if (!name || !(best >= 1 && best <= 31) || !(due >= 1 && due <= 31)) { alert('Informe o nome e dias de 1 a 31.'); return false; }
      if ((S.cards || []).some(x => x.id !== c.id && x.name.toLowerCase() === name.toLowerCase())) { alert('Já existe um cartão com esse nome.'); return false; }
      if (!nw && name !== c.name) S.tx.forEach(t => { if (t.card === c.name) t.card = name; });
      Object.assign(c, { name, best, due }); if (nw) (S.cards ||= []).push(c); save(); },
    nw ? [] : [{ label: 'Excluir', cls: 'del', fn: () => { const i = S.cards.indexOf(c); S.cards.splice(i, 1); save(); offerUndo(null, 'Cartão excluído', 15000); undo.fn = () => { S.cards.splice(Math.min(i, S.cards.length), 0, c); }; } }]);
}
function editPort(p) {
  form('Editar carteira', [{ k: 'n', label: 'Nome', value: p.name }], v => { if (!v.n.trim()) return false; p.name = v.n.trim(); save(); },
    [{ label: 'Excluir', cls: 'del', fn: () => setTimeout(() => form('Excluir carteira', [{ p: `Excluir <b>${esc(p.name)}</b> e as ${p.ops.length} operações dela? Os totais de investimentos mudam. Logo depois dá para desfazer.` }],
      () => { const i = S.portfolios.indexOf(p); S.portfolios.splice(i, 1); openP = null; save(); offerUndo(null, 'Carteira excluída', 15000); undo.fn = () => { S.portfolios.splice(i, 0, p); }; }, [], 'Excluir'), 0) }]);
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
let hp = 'resumo', catOpen = null;
const planMon = m => inMon(m).filter(x => x.src !== 'openfinance');   // v1: o banco fica de fora dos totais (só consulta)
const sheetRow = t => `<div class="item" data-act="tx" data-id="${t.id}"><div class="grow"><div>${esc(t.desc)}${t.fixedId && !t.cents && !pctOf(t) ? ' <span class="warn">· informe o valor</span>' : ''}</div><div class="mut">${t.due ? `<span class="${atraso(t) ? 'bad' : ''}">${atraso(t) ? 'venceu' : 'vence'} ${t.due.slice(8)}/${t.due.slice(5, 7)}</span>` : t.date.slice(8) + '/' + t.date.slice(5, 7)}${t.cat ? ' · ' + esc(t.cat) : ''}${pctOf(t) ? ` · ${pctTxt(pctOf(t).p)}% dos ganhos` : ''}${payTxt(t) ? ' · ' + payTxt(t) : ''}</div></div>
  <div style="text-align:right"><div>${fmt(t.cents)}</div>${t.status === 'aberto' && t.got ? `<div class="mut">${t.type === 'in' ? 'recebido' : Calc.isSave(t) ? 'guardado' : 'pago'} ${fmt(t.got)}</div>` : ''}${t.status === 'aberto' && t.got ? `<div class="warn">falta ${fmt(t.cents - t.got)}</div>` : ''}${t.status === 'aberto' && t.type === 'out' && Calc.isSave(t) ? `<button type="button" class="pg" data-act="part" data-id="${t.id}" aria-label="Guardar uma parte: ${esc(t.desc)}">Guardar parte</button> ` : ''}${payBtn(t)}</div></div>`;
function gotForm(t) {                                         // toque numa linha em aberto: quanto já entrou/saiu (total até agora)
  const inn = t.type === 'in', sv = !inn && Calc.isSave(t), got = t.got || 0;
  form(inn ? 'Quanto já recebi?' : sv ? 'Quanto já guardei?' : 'Quanto já paguei?', [{ p: `<b>${esc(t.desc)}</b> · total ${fmt(t.cents)}<br>${inn ? 'Recebido' : sv ? 'Guardado' : 'Pago'} até agora: ${fmt(got)} · falta ${fmt(t.cents - got)}` },
    { k: 'val', label: inn ? 'Total recebido até agora (R$)' : sv ? 'Total guardado até agora (R$)' : 'Total pago até agora (R$)', value: got ? (got / 100).toFixed(2).replace('.', ',') : '', mode: 'decimal', ph: '0,00' }],
    v => { const c = v.val.trim() ? parseBRL(v.val) : 0; if (isNaN(c) || c < 0 || c > t.cents) { alert('Informe um valor de 0 até ' + fmt(t.cents) + '.'); return false; }
      if (c >= t.cents) { t.status = 'pago'; delete t.got; } else if (c > 0) t.got = c; else delete t.got; save(); },
    [{ label: inn ? 'Recebi tudo' : sv ? 'Guardei tudo' : 'Paguei tudo', fn: () => { t.status = 'pago'; delete t.got; save(); } }, { label: 'Editar lançamento', fn: () => setTimeout(() => txForm(t), 0) }]);
}
function saveForm() {                                         // meta do mês: o total sai da sobra prevista; o "já guardei" pode ser parcial
  form('Guardar', [{ k: 'desc', label: 'Para quê?', value: '', ph: 'ex.: reserva, viagem' },
    { k: 'val', label: 'Quanto quero guardar (R$)', value: '', mode: 'decimal', ph: '0,00', big: true },
    { k: 'got', label: 'Quanto já guardei (R$) — pode deixar vazio', value: '', mode: 'decimal', ph: '0,00' },
    { k: 'date', label: 'Quando?', type: 'date', value: mon === today.slice(0, 7) ? today : mon + '-01' }],
    v => { const c = parseBRL(v.val), g = v.got.trim() ? parseBRL(v.got) : 0;
      if (isNaN(c) || c <= 0 || isNaN(g) || g < 0 || g > c) { alert('Informe o total e, se quiser, quanto já guardou (até o total).'); return false; }
      S.tx.push({ id: uid(), date: v.date, type: 'out', desc: v.desc.trim() || 'Guardar', cents: c, status: g === c ? 'pago' : 'aberto', cat: 'Investimento', src: 'manual', ...(g > 0 && g < c && { got: g }) }); save(); });
}
// Blocos que abrem e fecham. O aparelho lembra a escolha (preferência de tela: não vai para a nuvem).
const aberto = (k, padrao) => { const v = localStorage.getItem('financas.bloco.' + k); return v === null ? padrao : v === '1'; };
document.addEventListener('toggle', e => { const k = e.target.dataset?.bloco; if (k) localStorage.setItem('financas.bloco.' + k, e.target.open ? '1' : '0'); }, true);
function bloco(k, nome, l, padrao, extra = '') {
  const tot = sum(l, () => true), pago = sum(l.map(t => ({ ...t, cents: t.status === 'pago' ? t.cents : Math.min(t.got || 0, t.cents) })), () => true);
  return `<details class="card bloco" data-bloco="${k}"${aberto(k, padrao) ? ' open' : ''}><summary><div class="row"><b>${nome}</b><b>${fmt(tot)}</b></div><div class="mut">${l.length} ${l.length === 1 ? 'item' : 'itens'} · pago ${fmt(pago)}${tot > pago ? ` · <span class="warn">falta ${fmt(tot - pago)}</span>` : ''}</div></summary>${l.length ? extra + l.map(sheetRow).join('') : '<span class="mut">Nenhum gasto neste bloco.</span>'}</details>`;
}
function resumoPane() {
  fillFixed();
  const t = planMon(mon).sort((a, b) => (a.status === b.status ? 0 : a.status === 'aberto' ? -1 : 1) || (a.due || a.date).localeCompare(b.due || b.date) || a.desc.localeCompare(b.desc)), m = Calc.month(t);
  const ins = t.filter(x => x.type === 'in'), outs = t.filter(x => x.type === 'out' && !Calc.isSave(x)), fxs = outs.filter(x => x.fixedId || x.group), outros = outs.filter(x => !x.fixedId && !x.group).sort((x, y) => S.tx.indexOf(x) - S.tx.indexOf(y)), sv = t.filter(x => x.type === 'out' && Calc.isSave(x));
  const bank = inMon(mon).filter(x => x.src === 'openfinance' && x.type === 'out'), pct = m.outTot ? Math.round(m.outPaid / m.outTot * 100) : 0, list = (r, e) => r.map(sheetRow).join('') || `<span class="mut">${e}</span>`;
  return `${limitsTop()}<section class="card destaque"><div class="mut">Sobra prevista · ${monLabel(mon).split('/')[0]}</div><div class="hero ${m.sobra < 0 ? 'bad' : ''}">${fmt(m.sobra)}</div>
    <div class="delta ${m.sobraReal < 0 ? 'bad' : ''}">Até agora: ${fmt(m.sobraReal)} (recebido − pago${m.savePaid ? ' − guardado' : ''})</div></section>
    <div class="grid" style="margin-top:16px"><div class="card"><div class="mut">Ganhos</div><div class="big ok">${fmt(m.inTot)}</div><div class="mut">recebido ${fmt(m.inPaid)}</div>${m.inOpen ? `<div class="warn">falta ${fmt(m.inOpen)}</div>` : ''}</div>
      <div class="card"><div class="mut">Despesas</div><div class="big">${fmt(m.outTot)}</div><div class="mut">pago ${fmt(m.outPaid)}</div>${m.outOpen ? `<div class="warn">falta ${fmt(m.outOpen)}</div>` : ''}</div></div>
    ${m.outTot ? `<div class="bar" role="img" aria-label="${pct}% das despesas pagas"><i style="width:${pct}%"></i></div><div class="mut">${pct}% das despesas pagas</div>` : ''}
    <div class="row" style="margin-top:16px"><h2 style="margin:0">Ganhos</h2><button class="sec" data-act="newin">+ Ganho</button></div><div class="card">${list(ins, 'Nenhum ganho lançado.')}</div>
    <div class="row" style="margin-top:16px"><h2 style="margin:0">Despesas</h2><button class="sec" data-act="newout">+ Despesa</button></div>
    ${bloco('fix', 'Fixos e parcelas', [...fxs].sort((a, b) => (a.group ? 2e6 : fixRank(a.fixedId)) - (b.group ? 2e6 : fixRank(b.fixedId))), false, '<button class="sec" data-act="goto" data-id="plan">Ordenar</button>')}
    ${bloco('out', 'Outros gastos', outros, true)}
    <div class="row" style="margin-top:16px"><h2 style="margin:0">Guardar</h2><button class="sec" data-act="newsave">+ Guardar</button></div><div class="card">${list(sv, 'Nada para guardar neste mês.')}${sv.length ? `<div class="row" style="padding-top:12px"><span class="mut">Total</span><b>${fmt(m.saveTot)}</b></div><div class="row"><span class="mut">Já guardado</span><span>${fmt(m.savePaid)}</span></div>${m.saveOpen ? `<div class="row"><span class="mut">Falta</span><span class="warn">${fmt(m.saveOpen)}</span></div>` : ''}<p class="mut">O total já sai da sobra prevista.</p>` : ''}</div>
    ${bank.length ? `<div class="card"><div class="mut">No banco neste mês (só consulta)</div><div class="big">${fmt(sum(bank, () => true))}</div><div class="mut">${bank.length} saídas · não entram nos totais acima</div></div>` : ''}
    ${weekCard()}${avisosCard()}`;
}
function gastosPane() {
  const t = planMon(mon).filter(x => x.type === 'out' && !Calc.isSave(x)), tot = sum(t, () => true), by = {};
  t.forEach(x => by[x.cat || 'Sem categoria'] = (by[x.cat || 'Sem categoria'] || 0) + x.cents);
  const cats = Object.entries(by).sort((a, b) => b[1] - a[1]);
  const sem = S.tx.filter(x => x.type === 'out' && !x.cat).length, sug = sem ? Inbox.categorize(S).length : 0;
  return `${sug ? `<div class="card" data-act="autocat"><div class="row"><div><div>${sug} despesas sem categoria</div><div class="mut">Toque para categorizar sozinho</div></div><div class="mut" aria-hidden="true">›</div></div></div>` : ''}${limitsTop()}<div class="mut">Gastos no mês de ${monLabel(mon).split('/')[0]}</div><div class="hero">${fmt(tot)}</div>
    <div class="card">${cats.map(([c, v]) => `<div class="item" data-act="catopen" data-id="${esc(c)}" role="button" tabindex="0" aria-expanded="${c === catOpen}" onkeydown="if(event.key==='Enter')this.click()"><div class="ico ${catCls(c)}" aria-hidden="true">${esc(c.charAt(0).toUpperCase())}</div><div class="grow"><div>${esc(c)}</div><div class="mut">${Math.round(v / (tot || 1) * 100)}% do total${S.cfg?.lim?.[c] ? ` · limite ${fmt(S.cfg.lim[c])}` : ''}</div><div class="bar thin ${catCls(c)}" aria-hidden="true"><i style="width:${Math.max(2, Math.round(v / (tot || 1) * 100))}%"></i></div></div><div style="text-align:right"><div>${fmt(v)}</div><div class="mut" aria-hidden="true">${c === catOpen ? '▴' : '▾'}</div></div></div>${c === catOpen ? `<div style="padding-left:16px">${t.filter(x => (x.cat || 'Sem categoria') === c).map(sheetRow).join('')}</div>` : ''}`).join('') || '<span class="mut">Sem gastos neste mês.</span>'}</div>`;
}
let ip = '1A'; const GEO = {};
const PER = [['1M', 30], ['3M', 91], ['6M', 182], ['1A', 365], ['Tudo', 0]], pct1 = x => (x * 100).toFixed(1).replace('.', ',') + '%';
async function ensureHist(force) {                       // histórico diário do BTC em R$ (API pública da Binance); sem ele o gráfico mostra só o aportado
  if (!force && S.hist && Date.now() - Date.parse(S.histAt || 0) < 6 * 36e5) return;
  try { const r = await (await fetch('https://api.binance.com/api/v3/klines?symbol=BTCBRL&interval=1d&limit=1000')).json();
    S.hist = r.map(k => ({ date: new Date(k[0]).toISOString().slice(0, 10), close: Math.round(parseFloat(k[4]) * 100) })); S.histAt = new Date().toISOString();
    localStorage.setItem(KEY, JSON.stringify(S)); if (tab === 'inv') render(); } catch { /* offline ou bloqueado */ }
}
function donut(parts) {
  const tot = parts.reduce((t, p) => t + p.v, 0) || 1, R = 40, C = 2 * Math.PI * R; let off = 0;
  return `<svg class="donut" viewBox="0 0 100 100" role="img" aria-label="Composição dos investimentos">${parts.map(p => { const len = p.v / tot * C, el = `<circle class="${p.c}" cx="50" cy="50" r="${R}" fill="none" stroke="currentColor" stroke-width="14" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 50 50)"/>`; off += len; return el; }).join('')}</svg>`;
}
const kfmt = (c, sym = 'R$') => { const r = c / 100; return sym + ' ' + (r >= 1e6 ? (r / 1e6).toFixed(1).replace('.', ',') + ' mi' : r >= 1e3 ? Math.round(r / 1e3) + ' mil' : Math.round(r)); };
const dshort = d => d.slice(8) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4);
const money = (c, sym) => sym === 'R$' ? fmt(c) : 'US$ ' + (c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function evoChart(ser, hasValue, k = 'evo', o = {}) {
  const sym = o.sym || 'R$', W = 320, H = 150, n = ser.length, vals = ser.flatMap(x => o.noInv ? [x.value] : hasValue ? [x.value, x.invested] : [x.invested]).concat(o.top ? [o.top] : []), mx = Math.max(...vals, 1) * 1.05, mn = Math.max(Math.min(...vals) * 0.9, 0);
  const X = i => n > 1 ? i / (n - 1) * W : W, Y = v => H - 6 - (v - mn) / ((mx - mn) || 1) * (H - 12);
  const pts = ser.map((x, i) => ({ ...x, x: X(i) }));
  GEO[k] = { n, ser: pts, read: o.read || (p => evoRead(p, hasValue)) };
  const pv = pts.map(p => p.x + ',' + Y(p.value)).join(' '), pi = o.noInv ? '' : pts.map(p => p.x + ',' + Y(p.invested)).join(' ');
  const ticks = [mn, (mn + mx) / 2, mx].map(v => ({ v, y: Y(v) }));
  return `<div class="cw"><svg class="ichart" data-k="${k}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${o.label || 'Evolução do valor do BTC e do valor aportado'}"><defs><linearGradient id="g${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".35"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    ${ticks.map(t => `<line x1="0" x2="${W}" y1="${t.y}" y2="${t.y}" stroke="currentColor" stroke-width="1" stroke-dasharray="2 5" vector-effect="non-scaling-stroke" opacity=".18"/>`).join('')}
    ${hasValue ? `<polygon fill="url(#g${k})" points="0,${H} ${pv} ${W},${H}"/><polyline class="lv" fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round" points="${pv}"/>` : ''}
    ${pi ? `<polyline class="li" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="5 4" vector-effect="non-scaling-stroke" points="${pi}"/>` : ''}
    ${o.top ? `<line class="top" x1="0" x2="${W}" y1="${Y(o.top)}" y2="${Y(o.top)}" stroke="var(--c-warning)" stroke-width="1.2" stroke-dasharray="6 3" vector-effect="non-scaling-stroke"/>` : ''}
    <line id="icr-${k}" x1="${W}" x2="${W}" y1="0" y2="${H}" stroke="currentColor" stroke-width="1" vector-effect="non-scaling-stroke" opacity="0"/></svg>
    ${ticks.map(t => `<span class="yl" style="top:${(t.y / H * 100).toFixed(1)}%">${kfmt(t.v, sym)}</span>`).join('')}${o.top ? `<span class="yl yr" style="top:${(Y(o.top) / H * 100).toFixed(1)}%">Topo ${kfmt(o.top, sym)}</span>` : ''}</div>
    <div class="xax"><span>${dshort(ser[0].date)}</span><span>${dshort(ser[Math.floor((n - 1) / 2)].date)}</span><span>${dshort(ser[n - 1].date)}</span></div>`;
}
const evoRead = (p, hv) => `<b>${p.date.split('-').reverse().join('/')}</b> · Valor ${p.value !== undefined && hv ? '<b class="lime">' + fmt(p.value) + '</b>' : '—'} · Aportado <b>${fmt(p.invested)}</b>${hv && p.invested > 0 ? ' · <b class="' + (p.value < p.invested ? 'bad' : 'ok') + '">' + (p.value < p.invested ? '' : '+') + pct1((p.value - p.invested) / p.invested) + '</b>' : ''}`;
document.addEventListener('pointermove', e => {
  const c = e.target.closest?.('.ichart'); if (!c) return; const k = c.dataset.k, G = GEO[k]; if (!G || G.n < 1) return;
  const r = c.getBoundingClientRect(), i = Math.max(0, Math.min(G.n - 1, Math.round((e.clientX - r.left) / r.width * (G.n - 1)))), p = G.ser[i], l = $('#icr-' + k), rd = $('#iread-' + k);
  if (l) { l.setAttribute('x1', p.x); l.setAttribute('x2', p.x); l.setAttribute('opacity', '.5'); } if (rd) rd.innerHTML = G.read(p);
});
// Evolução de tudo que está investido. Sem "aplicado": os bancos não informam quanto foi posto, e o ganho sairia falso.
function patCard(hist, ops, from, total) {
  const first = ops.map(o => o.date).sort()[0], semPreco = first && !hist.length;
  const banks = S.bankHist?.length ? S.bankHist : Calc.bankSnap([], S.bankInv, (S.bankAt || today).slice(0, 10));
  const ser = semPreco ? [] : Calc.patrimony({ btc: Calc.series(ops, hist), items: others(), banks, today, from, min: first && first < hist[0].date ? hist[0].date : null, total });
  const read = p => `<b>${p.date.split('-').reverse().join('/')}</b> · <b class="lime">${fmt(p.value)}</b>`;
  return `<h2>Evolução do patrimônio</h2><div class="card">
    <div class="pills" role="tablist">${PER.map(([k]) => `<button role="tab" aria-selected="${k === ip}" class="pill sm ${k === ip ? 'on' : ''}" data-act="ip" data-id="${k}">${k}</button>`).join('')}</div>
    ${ser.length > 1 ? `<div id="iread-pat" class="mut iread"></div>${evoChart(ser, true, 'pat', { noInv: true, read, label: 'Evolução do patrimônio investido' })}` : `<p class="mut">${semPreco ? 'Sem o histórico de preços do BTC (offline?). Abra de novo com internet.' : 'O gráfico aparece a partir de dois dias com investimento.'}</p>`}
    ${banks.length ? `<p class="mut">Os bancos entram a partir de ${banks[0].date.split('-').reverse().join('/')}: antes disso o app não guardava o saldo.</p>` : ''}</div>`;
}
function invPane() {
  const btc0 = !SIMPLE || S.portfolios.length > 0;           // na cópia simples, o que é de BTC só aparece se houver carteira
  if (btc0) { ensureHist(); autoPrice(); }
  const all = S.portfolios.map(p => { try { return Calc.position(p.ops); } catch { return { cost: 0, sats: 0, avgCents: 0 }; } });
  const cost = all.reduce((s, x) => s + x.cost, 0), sat = all.reduce((s, x) => s + x.sats, 0), m = prc() ? Calc.mark({ sats: sat, cost }, prc()) : null;
  const btcV = m ? m.value : cost, banks = bankGroups(), bankT = banks.reduce((t, x) => t + x.saldo, 0), total = btcV + bankT + otherTotal();
  const parts = [...S.portfolios.map((p, i) => ({ nome: p.name, sub: btc(all[i].sats) + ' BTC', v: prc() ? Calc.mark(all[i], prc()).value : all[i].cost, c: 'c' + (1 + i % 2) })), ...banks.map((x, i) => ({ nome: x.nome, sub: x.tipo, v: x.saldo, c: 'c' + (3 + i % 3) })), ...others().map((x, i) => ({ nome: x.name, sub: tipoDe(x), v: x.value, c: 'c' + (1 + i % 5) }))].filter(p => p.v > 0).map((p, i) => ({ ...p, c: 'c' + (1 + i % 5) }));
  const days = PER.find(x => x[0] === ip)[1], from = days ? new Date(Date.now() - days * 864e5).toISOString().slice(0, 10) : null;
  const allOps = S.portfolios.flatMap(p => p.ops), hist = S.hist || [];
  let ser = Calc.series(allOps, hist, from), hasValue = ser.length > 0;
  if (!hasValue) { let run = 0; ser = [...allOps].sort((a, b) => a.date.localeCompare(b.date)).map(o => ({ date: o.date, value: 0, invested: (run += (o.type === 'buy' ? 1 : -1) * o.cents + (o.type === 'buy' ? o.feeCents || 0 : 0)) })); }
  else if (m) ser[ser.length - 1].value = m.value;
  const avg = sat ? Math.round(cost * 1e8 / sat) : 0;
  const comp = `<h2>Composição da carteira</h2><div class="card comp">${parts.length ? `<div class="donutw">${donut(parts)}<div class="dc"><div class="mut">Total</div><b>${fmt(total)}</b></div></div>
      <div class="grow">${parts.map(p => `<div class="lrow"><i class="dot ${p.c}"></i><div class="grow"><div>${esc(p.nome)}</div><div class="mut">${esc(p.sub)}</div></div><div style="text-align:right"><div>${fmt(p.v)}</div><div class="mut">${pct1(p.v / total)}</div></div></div>`).join('')}</div>` : '<span class="mut">Nada investido ainda.</span>'}</div>`;
  return `<div class="row"><div><div class="mut">Total investido</div><div class="hero">${fmt(total)}</div></div><button data-act="invest">Investir</button></div>
    ${m && btc0 ? `<div class="delta ${m.pnl < 0 ? 'bad' : ''}">BTC ${m.pnl < 0 ? '↓' : '↑'} ${fmt(Math.abs(m.pnl))} (${pct1(m.pct)}) sobre o custo</div>` : ''}
    ${btc0 ? `<div class="row" style="margin-top:var(--s-3)"><div class="mut">${priceBusy ? 'Atualizando a cotação…' : S.priceAt ? `Cotação de ${hhmm(S.priceAt)}${Date.now() - Date.parse(S.priceAt) > 36e5 ? ' (desatualizada)' : ''}` : 'Sem cotação ainda'}</div><button class="sec" data-act="price" ${priceBusy ? 'disabled' : ''}>↻ Atualizar cotação</button></div>
    <div class="grid kpis"><div class="card"><div class="mut">Custo do BTC</div><div class="big">${fmt(cost)}</div></div><div class="card"><div class="mut">Resultado do BTC</div><div class="big ${m && m.pnl < 0 ? 'bad' : 'ok'}">${m ? (m.pnl < 0 ? '−' : '+') + fmt(Math.abs(m.pnl)) : '—'}</div></div>
      <div class="card"><div class="mut">Preço médio</div><div class="big">${avg ? fmt(avg) : '—'}</div></div><div class="card" data-act="price"><div class="mut">Cotação agora ↻</div><div class="big">${prc() ? fmt(prc()) : '—'}</div></div></div>` : ''}
    ${SIMPLE ? '' : comp + patCard(hist, allOps, from, total)}
    ${otherCard()}
    ${SIMPLE ? wealthCard() + comp : `<h2>Evolução do BTC</h2><div class="card">
      <div class="pills" role="tablist">${PER.map(([k]) => `<button role="tab" aria-selected="${k === ip}" class="pill sm ${k === ip ? 'on' : ''}" data-act="ip" data-id="${k}">${k}</button>`).join('')}</div>
      ${ser.length > 1 ? `<div id="iread-evo" class="mut iread"></div>${evoChart(ser, hasValue)}<div class="legend"><span><i class="lg v"></i>Valor do BTC</span><span><i class="lg a"></i>Aportado</span></div>
        ${hasValue ? '' : '<p class="mut">Sem o histórico de preços (offline?): mostrando só o aportado.</p>'}` : '<p class="mut">Registre compras de BTC para ver a evolução.</p>'}</div>`}
    <div class="row" style="margin-top:16px"><h2 style="margin:0">Seus títulos (${S.portfolios.length})</h2></div>
    <div class="card">${S.portfolios.map((p, i) => `<div class="item" data-act="port" data-id="${p.id}"><div class="ico c1" aria-hidden="true">₿</div><div class="grow"><div>${esc(p.name)}</div><div class="mut">${btc(all[i].sats)} BTC</div></div><div>${prc() ? fmt(Calc.mark(all[i], prc()).value) : fmt(all[i].cost)}</div></div>${openP === p.id ? portView(p) : ''}`).join('') || '<span class="mut">Nenhuma carteira ainda.</span>'}</div>
    <div class="btns"><button class="sec" data-act="addport">+ Carteira</button></div>
    ${bankInvCard()}`;
}
function bankGroups() {
  const g = {}; (S.bankInv || []).filter(x => x.saldoCents > 0).forEach(x => { const k = x.nome.replace(/^(CDB|LCI|LCA|LC)\s*-\s*/i, '').replace(/\(BRASIL\)/i, '').replace(/\s+S\.A\..*$/i, '').replace(/^BANCO\s+/i, '').trim().toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()); (g[k] ||= { nome: k, tipo: x.tipo, saldo: 0, n: 0, venc: x.vencimento }).saldo += x.saldoCents; g[k].n++; g[k].orig = g[k].n > 1 && g[k].orig === null ? null : x.aplicadoCents > 0 ? (g[k].orig || 0) + x.aplicadoCents : null; if (x.vencimento < g[k].venc) g[k].venc = x.vencimento; });
  return Object.values(g).sort((a, b) => b.saldo - a.saldo);
}
function bankInvCard() {
  if (!(S.bankInv || []).length) return db && !SIMPLE ? '<p class="mut">Investimentos dos bancos: toque em “Atualizar bancos” (acima).</p>' : '';
  const rows = bankGroups(), tot = rows.reduce((s, x) => s + x.saldo, 0), com = rows.filter(x => aplicado(x));
  const lucro = (v, a) => `<div class="${v < a ? 'bad' : 'ok'}">${v < a ? 'perda −' : 'lucro +'}${fmt(Math.abs(v - a))} (${pct1((v - a) / a)})</div>`;
  return `<h2>Nos bancos</h2><div class="card"><div class="row"><div class="mut">Total aplicado</div><div style="text-align:right"><div class="big">${fmt(tot)}</div>${com.length ? lucro(com.reduce((s, x) => s + x.saldo, 0), com.reduce((s, x) => s + aplicado(x), 0)) : ''}</div></div>${rows.map(x => `<div class="item" data-act="bankapl" data-id="${esc(x.nome)}" role="button" tabindex="0" onkeydown="if(event.key==='Enter')this.click()"><div class="ico c3" aria-hidden="true">${esc(x.nome.charAt(0))}</div><div class="grow"><div>${esc(x.nome)}</div><div class="mut">${esc(x.tipo)} · ${x.n} aplicaç${x.n === 1 ? 'ão' : 'ões'}</div></div><div style="text-align:right"><div>${fmt(x.saldo)}</div>${aplicado(x) ? lucro(x.saldo, aplicado(x)) : '<div class="mut">ver lucro ›</div>'}</div></div>`).join('') || '<span class="mut">Nenhum saldo aplicado.</span>'}</div>`;
}
const aplicado = x => S.cfg?.apl?.[x.nome] || x.orig || 0;
function aplForm(nome) {
  const x = bankGroups().find(g => g.nome === nome); if (!x) return;
  form('Lucro: ' + esc(nome), [{ k: 'val', label: 'Quanto apliquei no total (R$)', value: moneyVal(aplicado(x)), mode: 'decimal', ph: '0,00', big: true },
    { p: `Vale hoje ${fmt(x.saldo)}. O lucro é a diferença. Se aplicar mais ou resgatar, atualize este valor. Vazio = apagar.` }],
    v => { const c = v.val.trim() ? parseBRL(v.val) : 0; if (!(c >= 0)) { alert('Informe um valor válido.'); return false; }
      if (c) (cfg().apl ||= {})[nome] = c; else delete cfg().apl?.[nome]; save(); });
}

// ---------- bloqueio por digital ----------
// shortcut: trava de tela local (WebAuthn com verificação do aparelho, sem conferir no servidor): protege contra quem pega o celular, não contra quem mexe no código. Upgrade: verificar a assinatura no servidor.
const LK = 'financas.lock', b64 = { e: u => btoa(String.fromCharCode(...u)), d: x => Uint8Array.from(atob(x), c => c.charCodeAt(0)) };
let locked = !!localStorage.getItem(LK), lockMsg = '', hiddenAt = 0;
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
async function verify() {
  await navigator.credentials.get({ publicKey: { challenge: rnd(32), allowCredentials: [{ type: 'public-key', id: b64.d(localStorage.getItem(LK)) }], userVerification: 'required', timeout: 60000 } });
}
async function lockEnable() {
  try {
    if (!window.PublicKeyCredential || !(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) return alert('Este aparelho não tem digital ou rosto configurado para o navegador.');
    const c = await navigator.credentials.create({ publicKey: { challenge: rnd(32), rp: { name: 'Finanças' }, user: { id: rnd(16), name: 'dono', displayName: 'Dono' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000 } });
    localStorage.setItem(LK, b64.e(new Uint8Array(c.rawId))); render();
  } catch { alert('Não consegui ativar a digital. Tente de novo.'); }
}
async function lockDisable() { try { await verify(); localStorage.removeItem(LK); render(); } catch { alert('Precisa confirmar a digital para desativar.'); } }
async function unlock() { try { await verify(); locked = false; lockMsg = ''; render(); bankSync(); return; } catch { lockMsg = 'Não deu. Toque para tentar de novo.'; } render(); }
document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); else if (user && localStorage.getItem(LK) && hiddenAt && Date.now() - hiddenAt > 30e3) { locked = true; render(); unlock(); } });
const FP = '<svg viewBox="0 0 512 512" aria-hidden="true"><path d="M107 50C154 25 204 13 256 13s102 12 149 37M38 186C87 117 167 75 256 75s171 43 219 113M76 420c-12-32-19-62-19-96 0-105 89-188 199-188s197 83 197 188c0 35-29 63-66 63s-67-28-67-63-29-63-65-63-66 28-66 63c0 82 62 152 141 175M198 493c-45-45-74-99-74-169 0-69 59-125 132-125s132 56 132 125M254 324c0 66 55 120 124 120 12 0 22-1 33-3"/></svg>';
function lockView() {
  const L = $('#lock'), on = locked && user && localStorage.getItem(LK) && !booting; L.hidden = !on;
  if (on) L.innerHTML = `<h1>Finanças</h1><p class="mut">${esc(lockMsg || 'Confirme com a digital ou o rosto.')}</p><button class="fp" data-act="unlock" aria-label="Desbloquear">${FP}</button><button class="sec" data-act="logout">Não consigo — entrar com a senha</button>`;
}
async function logout() { await flush(); if (dirty() && !confirm('Há alterações que não subiram para a nuvem. Sair mesmo assim e perdê-las?')) return;
      await leave(); }
const leave = async () => { await db.signOut(); user = null; S = DB.toUuids({ ...DB.empty(), price: null }); localStorage.removeItem(KEY); localStorage.removeItem(LK); locked = false; dirty(false); render(); };
const deleteAccount = () => form('Excluir minha conta', [{ p: 'Apaga a sua conta e todos os seus dados na nuvem e neste aparelho. Não dá para desfazer. Para confirmar, escreva EXCLUIR.' }, { k: 'ok', label: 'Confirmação', ph: 'EXCLUIR' }],
  v => { if (v.ok.trim().toUpperCase() !== 'EXCLUIR') { alert('Nada foi apagado. Para excluir, escreva EXCLUIR.'); return false; }
    clearTimeout(pushT); (async () => { try { await chain; await db.deleteAccount(); await leave(); } catch (e) { alert('Não consegui excluir a conta: ' + e.message); } })(); }, [], 'Excluir conta');
// ---------- esperto: avisos e relatório ----------
const MESL = m => Smart.mName(m);
function avisosCard() {
  const a = Smart.alerts(S, mon, today);
  return `<div class="card avisos"><div class="row"><div><div>Relatório de ${esc(MESL(mon))}</div><div class="mut">ganhos, gastos, comparativo e investimentos</div></div><button data-act="report">Gerar PDF</button></div>
    ${a.map(x => `<div class="aviso ${x.tone}"><i aria-hidden="true"></i><span>${esc(x.text)}</span></div>`).join('')}</div>`;
}
function reportData() {
  const t = planMon(mon), m = Calc.month(t), cmp = Smart.compare(S, mon), late = x => x.status === 'aberto' && (x.due || x.date) < today;
  const row = x => ({ date: x.date, due: x.due || '', desc: x.desc, cat: x.cat || '', pay: x.pay ? payTxt(x) : '', status: x.status, cents: x.cents, got: x.got || 0, fixo: !!x.fixedId, late: late(x) });
  const byDate = (a, b) => (a.due || a.date).localeCompare(b.due || b.date) || a.desc.localeCompare(b.desc);
  const pf = S.portfolios.map(p => { let pos; try { pos = Calc.position(p.ops); } catch { pos = { cost: 0, sats: 0 }; } return { name: p.name, sats: pos.sats, cost: pos.cost, value: prc() ? Calc.mark(pos, prc()).value : pos.cost }; });
  const cost = pf.reduce((a, x) => a + x.cost, 0), manual = others().map(x => ({ nome: x.name, tipo: tipoDe(x), saldo: x.value })), sat = pf.reduce((a, x) => a + x.sats, 0), mk = prc() ? Calc.mark({ sats: sat, cost }, prc()) : null, btcValue = mk ? mk.value : cost, banks = bankGroups(), bankTotal = banks.reduce((a, x) => a + x.saldo, 0);
  return { title: MESL(mon), monName: MESL(mon), prevName: MESL(Smart.prevMon(mon)), gen: today.split('-').reverse().join('/'),
    sum: { inTot: m.inTot, inPaid: m.inPaid, inOpen: m.inOpen, outTot: m.outTot, outPaid: m.outPaid, outOpen: m.outOpen, saveTot: m.saveTot, savePaid: m.savePaid, sobra: m.sobra, sobraReal: m.sobraReal },
    alerts: Smart.alerts(S, mon, today), cmp,
    ins: t.filter(x => x.type === 'in').sort(byDate).map(row), outs: t.filter(x => x.type === 'out' && !Calc.isSave(x)).sort(byDate).map(row), saves: t.filter(x => x.type === 'out' && Calc.isSave(x)).sort(byDate).map(row),
    inv: { total: btcValue + bankTotal + otherTotal(), btcValue, bankTotal: bankTotal + otherTotal(), price: prc(), pnl: mk ? mk.pnl : 0, pct: mk ? pct1(mk.pct) : '-', 
      carteiras: pf.map(x => ({ name: x.name, btc: btc(x.sats), cost: x.cost, value: x.value })), bancos: [...banks, ...manual].map(b => ({ nome: b.nome, tipo: b.tipo, saldo: b.saldo })),
      ops: S.portfolios.flatMap(p => p.ops.filter(o => o.date.startsWith(mon)).map(o => ({ date: o.date, pf: p.name, type: o.type, btc: btc(o.sats), cents: o.cents }))).sort((a, b) => a.date.localeCompare(b.date)) } };
}
function reportPdf() {
  const file = new File([Report.build(reportData())], `relatorio-${mon}.pdf`, { type: 'application/pdf' });
  if (navigator.canShare?.({ files: [file] })) { navigator.share({ files: [file], title: `Relatório ${MESL(mon)}` }).catch(() => {}); return; }   // celular: abre a folha de compartilhar (Arquivos, WhatsApp…)
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4);
}
const hhmm = iso => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const TEMA = 'financas.tema', escuro = () => document.documentElement.dataset.tema === 'escuro';
function setTema(t) { document.documentElement.dataset.tema = t; localStorage.setItem(TEMA, t); document.querySelector('meta[name="theme-color"]').content = t ? '#2a2b2f' : '#e7e6e3'; }
const temaBtn = () => `<button type="button" class="temab" data-act="tema" aria-label="${escuro() ? 'Deixar claro' : 'Deixar escuro'}"><svg viewBox="0 0 24 24" aria-hidden="true">${escuro() ? '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.5 1.5M16.9 16.9l1.5 1.5M5.6 18.4l1.5-1.5M16.9 7.1l1.5-1.5"/>' : '<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>'}</svg></button>`;
const bankBtn = () => (db && !SIMPLE ? `<div class="row"><span class="mut">${obMsg ? esc(obMsg) : S.bankAt ? 'Bancos consultados ' + hhmm(S.bankAt) : ''}</span><button class="sec" data-act="obsync">Atualizar bancos</button></div>` : '');
const V = {
  login() { const ico = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`, cad = ico('<rect x="5" y="10" width="14" height="10" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>');
    return `<div class="login">${temaBtn()}<div class="anel"><img src="icon-192.png" alt=""></div>
    <h1>Bem-vindo de volta</h1><p class="sub">Entre para ver as suas finanças</p>
    <form onsubmit="event.preventDefault()">
      <label class="campo"><span>E-mail</span>${ico('<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>')}<input id="lemail" type="email" autocomplete="username" value="${esc(login.email)}"></label>
      <label class="campo"><span>Senha</span>${cad}<input id="lpw" type="password" autocomplete="current-password"></label>
      <label class="mostrar"><input type="checkbox" onchange="lpw.type=this.checked?'text':'password'"> Mostrar a senha</label>
      <div class="msg" role="status">${esc(login.msg)}</div>
      <button class="ir" data-act="signin" aria-label="Entrar" title="Entrar">${ico('<path d="M5 12h14M13 6l6 6-6 6"/>')}</button>
    </form>
    <button type="button" class="link" data-act="signup">Criar conta</button>
    <p class="sub">Primeira vez? Preencha e-mail e uma senha com 10 ou mais caracteres e toque em Criar conta.</p></div>`; },
  inbox() { const p = Inbox.pending(S);
    return `<div class="row"><button class="sec" data-act="goto" data-id="more" aria-label="Voltar">‹ Mais</button></div><div class="row"><h1>Caixa de entrada</h1><div class="btns" style="margin:0">${p.length ? '<button data-act="organize">Organizar sozinho</button>' : ''}<button class="sec" data-act="csv">Importar CSV</button></div></div>${obMsg ? `<p class="mut" role="status">${esc(obMsg)}</p>` : ''}<input type="file" id="csv" accept=".csv,text/csv,.txt" hidden>
      ${p.map(inboxCard).join('') || '<div class="card empty">Nada para revisar.<div><button class="sec" data-act="csv">Importar extrato (CSV)</button></div></div>'}
      <p class="mut">Nada entra nos números antes de você aprovar. O que você exclui aqui não volta.</p>`; },
  home() {
    const pane = ({ resumo: resumoPane, gastos: gastosPane }[hp] || resumoPane)();
    return `<div class="top"><div class="avatar" aria-hidden="true">${esc((user?.email || 'F').charAt(0).toUpperCase())}</div>${temaBtn()}${monSel()}</div>${iaCard()}
      <div class="pills" role="tablist">${[['resumo', 'Resumo'], ['gastos', 'Gastos']].map(([k, l]) => `<button role="tab" aria-selected="${k === hp}" class="pill ${k === hp ? 'on' : ''}" data-act="hp" data-id="${k}">${l}</button>`).join('')}</div>${pane}`;
  },
  inv() { return `<h1>Investimentos</h1>${bankBtn()}${invPane()}`; },
  tx() { const t = inMon(mon).sort((a, b) => b.date.localeCompare(a.date) || a.desc.localeCompare(b.desc));
    return `<div class="row"><button class="sec" data-act="goto" data-id="more">‹ Mais</button></div><div class="row"><h1>Lançamentos</h1>${monSel()}</div><div class="card">${t.map(txRow).join('') || '<span class="mut">Sem lançamentos neste mês.</span>'}</div>`; },
  plan() {
    const gs = S.installments.map(g => { const p = S.tx.filter(x => x.group === g.id), rest = sum(p, x => x.status === 'aberto'); return `<div class="item row" data-act="inst" data-id="${g.id}"><div>${esc(g.desc)}<div class="mut">${g.n}x de ${fmt(Math.round(g.total / g.n))} · total ${fmt(g.total)}</div></div><div class="warn">${fmt(rest)} a pagar</div></div>`; }).join('');
    return `<div class="row"><button class="sec" data-act="goto" data-id="more">‹ Mais</button></div><h1>Fixos e parcelados</h1><div class="row"><h2>Gastos fixos (${S.fixed.length})</h2><button class="sec" data-act="genfixed">Gerar ${monLabel(mon)}</button></div>
      <div class="card"><p class="mut">Segure ≡ e arraste para pôr na ordem que quiser. Toque no nome para editar.</p>${fixSorted().map(f => `<div class="item" data-act="fixed" data-id="${f.id}"><div class="grow"><div>${esc(f.desc)}</div><div class="mut">dia ${f.day} · ${S.cfg?.pctx?.[f.id] ? pctTxt(S.cfg.pctx[f.id].p) + '% dos ganhos' : f.cents ? fmt(f.cents) : 'variável'}</div></div><button type="button" class="sec grip" data-act="grip" data-id="${f.id}" aria-label="Arrastar ${esc(f.desc)} (ou use as setas do teclado)">≡</button></div>`).join('') || '<span class="mut">Nenhum fixo.</span>'}
      <div class="btns"><button data-act="addfixed">+ Fixo</button></div></div>
      <h2>Compras parceladas</h2><div class="card">${gs || '<span class="mut">Nenhuma.</span>'}<div class="btns"><button data-act="addinst">+ Parcelada</button></div></div>`;
  },
  cards() { const aberto = n => S.tx.filter(t => t.card === n && t.status === 'aberto').reduce((a, t) => a + t.cents - (t.got || 0), 0);
    return `<div class="row"><h1>Cartões</h1><button class="sec" data-act="goto" data-id="more">‹ Mais</button></div><div class="card">${(S.cards || []).map(c => `<div class="item" data-act="card" data-id="${c.id}"><div class="ico c3" aria-hidden="true">${esc(c.name.charAt(0).toUpperCase())}</div><div class="grow"><div>${esc(c.name)}</div><div class="mut">melhor dia ${c.best} · vence dia ${c.due}</div></div><div style="text-align:right"><div>${fmt(aberto(c.name))}</div><div class="mut">em aberto</div></div></div>`).join('') || '<span class="mut">Nenhum cartão ainda.</span>'}<div class="btns"><button data-act="addcard">+ Cartão</button></div></div>
      <p class="mut">Ao lançar no cartão, o vencimento sai da fatura: compra no melhor dia ou depois cai na fatura seguinte.</p>`; },
  cats() { const n = {}; [...S.tx, ...S.fixed].forEach(x => x.cat && (n[x.cat] = (n[x.cat] || 0) + 1));
    return `<div class="row"><h1>Categorias</h1><button class="sec" data-act="goto" data-id="more">‹ Mais</button></div><div class="card">${catList().map(c => `<div class="item" data-act="cat" data-id="${esc(c)}"><div class="ico ${catCls(c)}" aria-hidden="true">${esc(c.charAt(0).toUpperCase())}</div><div class="grow">${esc(c)}</div><div class="mut">${n[c] || 0} lanç.</div></div>`).join('') || '<span class="mut">Nenhuma categoria ainda.</span>'}<div class="btns"><button data-act="addcat">+ Categoria</button></div></div>`; },
  limits() { const l = Smart.limits(S, mon);
    return `<div class="row"><h1>Limites de gasto</h1><button class="sec" data-act="goto" data-id="more">‹ Mais</button></div><div class="row"><span class="mut">Gasto em</span>${monSel()}</div><div class="card">${l.map(x => `<div class="item" data-act="limit" data-id="${esc(x.cat)}"><div class="grow"><div>${esc(x.cat || 'Total do mês')}</div><div class="mut ${x.pct >= 1 ? 'bad' : x.pct >= 0.8 ? 'warn' : ''}">${fmt(x.spent)} de ${fmt(x.lim)} · ${Math.floor(x.pct * 100)}%</div><div class="bar thin" aria-hidden="true"><i style="width:${Math.min(100, Math.round(x.pct * 100))}%"></i></div></div></div>`).join('') || '<span class="mut">Nenhum limite ainda.</span>'}<div class="btns"><button data-act="addlimit">+ Limite</button></div></div>`; },
  more() { return `<h1>Mais</h1><div class="card"><div class="btns" style="flex-direction:column"><button data-act="goto" data-id="cats">Categorias</button><button data-act="goto" data-id="limits">Limites de gasto</button><button data-act="goto" data-id="cards">Cartões</button><button data-act="goto" data-id="plan">Fixos e parcelados</button><button class="sec" data-act="goto" data-id="tx">Todos os lançamentos</button><button class="sec" data-act="goto" data-id="inbox">Importar extrato (CSV)</button>${db ? `<button class="sec" data-act="${localStorage.getItem(LK) ? 'lockoff' : 'lockon'}">${localStorage.getItem(LK) ? 'Desativar bloqueio por digital' : 'Ativar bloqueio por digital'}</button>` : ''}<button class="sec" data-act="export">Exportar backup</button>
    <button class="sec" data-act="import">Restaurar backup</button><button class="del" data-act="reset">Apagar tudo</button></div><p class="mut" style="margin-top:10px">${S.tx.length} lançamentos · ${db ? `conta ${esc(user?.email || '')} · ${esc(syncMsg)}` : 'dados só neste aparelho. Faça backup de vez em quando.'}</p>${db ? `<div class="btns"><button class="sec" data-act="logout">Sair</button>${SIMPLE ? '<button class="del" data-act="delacc">Excluir minha conta</button>' : ''}</div>` : ''}</div>
    <input type="file" id="file" accept=".json" hidden>`; },
};
const IC = { home: '<path d="M4 11l8-7 8 7v9H4z"/>', tx: '<path d="M7 4h10v16l-2-1.5L12 20l-3-1.5L7 20z"/><path d="M10 9h4M10 13h4"/>', plan: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M8 3v4M16 3v4M4 10h16"/>', inv: '<path d="M4 18l5-6 4 3 7-9"/><path d="M15 6h5v5"/>', inbox: '<path d="M4 13l2-7h12l2 7v6H4z"/><path d="M4 13h5l1 2h4l1-2h5"/>', more: '<circle cx="6" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="18" cy="12" r="1.2"/>' };
const TABS = [['home', 'Início'], ['inv', 'Investimentos'], ['more', 'Mais']];
function render() {
  if (booting || (db && !user)) { $('#tabs').innerHTML = ''; $('#view').innerHTML = booting ? '<p class="mut" role="status">Carregando…</p>' : V.login(); return; }
  $('#view').innerHTML = V[tab]() + (tab === 'home' ? '<button class="fab" data-act="new" aria-label="Novo lançamento">+</button>' : '')
    + (undo ? `<div class="toast" role="status"><span>${undo.label}</span><button class="sec" data-act="undo">Desfazer</button></div>` : '');
  lockView();
  wasOver = overNow().map(l => l.cat);
  const dt = ['inbox', 'cats', 'tx', 'plan', 'cards', 'limits'].includes(tab) ? 'more' : tab;
  $('#tabs').innerHTML = TABS.map(t => `<a href="#" data-tab="${t[0]}" class="${t[0] === dt ? 'on' : ''}" ${t[0] === dt ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${IC[t[0]]}</svg>${t[1]}</a>`).join('');
}

// ---------- eventos ----------
document.addEventListener('click', async e => {
  const tb = e.target.closest('[data-tab]'); if (tb) { e.preventDefault(); tab = tb.dataset.tab; return render(); }
  const el = e.target.closest('[data-act]'); if (!el) return; const d = el.dataset;
  if (d.act === 'tog') { e.stopPropagation(); const t = S.tx.find(x => x.id === d.id); t.status = t.status === 'pago' ? 'aberto' : 'pago'; delete t.got; save(); return render(); }
  const A = {
    signin: () => authGo(db.signIn), signup: () => authGo(db.signUp),
    delacc: deleteAccount, logout: logout, lockon: lockEnable, lockoff: lockDisable, unlock,
    iok: () => { Inbox.approve(S, d.id); save(); offerUndo(d.id, 'Aprovado'); render(); },
    iex: () => { Inbox.exclude(S, d.id); save(); offerUndo(d.id, 'Excluído (não volta)'); render(); },
    ied: () => inboxEdit(Inbox.get(S, d.id)), img: () => inboxMerge(Inbox.get(S, d.id)),
    undo: () => { if (undo.fn) undo.fn(); else [].concat(undo.id).forEach(i => Inbox.undo(S, i)); undo = null; save(); render(); },
    autocat: () => { const l = Inbox.categorize(S); if (!l.length) return alert('Nenhuma despesa sem categoria tem regra clara. As demais (PIX para pessoas, por exemplo) ficam para você escolher.');
      const by = {}; l.forEach(x => by[x.cat] = (by[x.cat] || 0) + 1);
      form('Categorizar sozinho', [{ p: `${l.length} despesas vão ganhar categoria:<br>${Object.entries(by).sort((a, b) => b[1] - a[1]).map(([c, n]) => `<b>${esc(c)}</b> ${n}`).join(' · ')}` }, { p: 'Só entram regras claras e o que você já categorizou antes. Dá para desfazer logo depois.' }],
        () => { Inbox.applyCats(S, l); save(); offerUndo(null, `${l.length} categorizadas`, 20000); undo.fn = () => l.forEach(x => { const t = S.tx.find(y => y.id === x.id); if (t) t.cat = ''; }); }, [], 'Categorizar'); }, csv: () => $('#csv').click(),
    new: () => txForm(), mic: listen, report: reportPdf, tx: () => { const t = S.tx.find(x => x.id === d.id); (t.status === 'aberto' && t.type === 'out' && Calc.isSave(t) ? gotForm : t.fixedId ? fixoForm : t.status === 'aberto' ? gotForm : txForm)(t); }, genfixed: genFixed, addfixed: () => fixedForm(), fixed: () => fixedForm(S.fixed.find(x => x.id === d.id)),
    organize: () => { const pl = Inbox.plan(S), n = pl.exclude.length + pl.approve.length;
      if (!n) return form('Organizar sozinho', [{ p: 'Nada para organizar sozinho. O resto precisa da sua decisão.' }], () => {}, [], 'OK');
      const por = {}; pl.exclude.forEach(x => por[x.why] = (por[x.why] || 0) + 1);
      form('Organizar sozinho?', [{ p: `<b>${pl.approve.length}</b> serão aprovados com a categoria do banco.` }, { p: `<b>${pl.exclude.length}</b> serão excluídos, porque só duplicariam: ${Object.entries(por).map(([k, v]) => v + ' ' + esc(k)).join('; ') || 'nenhum'}. Excluídos não voltam.` },
        { p: `<b>${pl.review.length}</b> ficam para você (PIX e o que não reconheço). Depois de organizar, você tem 20 segundos para desfazer.` }],
        () => { const ids = Inbox.apply(S, pl); save(); offerUndo(ids, `${n} organizados`, 20000); }, [], 'Organizar'); },
    goto: () => { tab = d.id; render(); scrollTo(0, 0); },
    cat: () => catForm(d.id),
    newin: () => txForm(null, { type: 'in', status: 'aberto', date: mon === today.slice(0, 7) ? today : mon + '-01' }),
    newout: () => txForm(null, { type: 'out', status: 'aberto', date: mon === today.slice(0, 7) ? today : mon + '-01' }),
    addcat: () => form('Nova categoria', [{ k: 'n', label: 'Nome' }], v => { const n = v.n.trim(); if (!n) return false; if (catList().includes(n)) { alert('Essa categoria já existe.'); return false; } (S.cats ||= []).push(n); save(); }),
    obsync: () => bankSync(true), tema: () => { setTema(escuro() ? '' : 'escuro'); render(); },
    hp: () => { hp = d.id; render(); }, catopen: () => { catOpen = catOpen === d.id ? null : d.id; render(); },
    ip: () => { ip = d.id; render(); },
    part: () => gotForm(S.tx.find(x => x.id === d.id)), newsave: () => saveForm(), inst: () => instEdit(S.installments.find(x => x.id === d.id)), editport: () => editPort(S.portfolios.find(x => x.id === d.id)), addcard: () => cardForm(), card: () => cardForm(S.cards.find(x => x.id === d.id)),
    invest: () => { if (!S.portfolios.length) return otherForm();
      form('Investir onde?', [{ k: 'p', label: 'Carteira', options: [...S.portfolios.map(p => [p.id, esc(p.name)]), ['', 'Outro (CDB, ações…)']], value: S.portfolios[0].id }], v => { const p = S.portfolios.find(x => x.id === v.p); setTimeout(() => (p ? opForm(p) : otherForm()), 0); }); },
    bankapl: () => aplForm(d.id), addother: () => otherForm(), other: () => otherForm(others().find(x => x.id === d.id)),
    kind: () => { kindSel = d.id; render(); }, addlimit: () => limitForm(), limit: () => limitForm(d.id),
    addinst: instForm, price: () => refreshPrice(), port: () => { openP = openP === d.id ? null : d.id; render(); }, addop: () => opForm(S.portfolios.find(x => x.id === d.id)),
    op: () => { const p = S.portfolios.find(x => x.id === d.p); opForm(p, p.ops.find(x => x.id === d.id)); },
    addport: () => form('Nova carteira', [{ k: 'n', label: 'Nome' }], v => { if (!v.n.trim()) return false; S.portfolios.push({ id: uid(), name: v.n.trim(), ops: [] }); save(); }),
    export: exportBackup,
    import: () => $('#file').click(),
    reset: () => form('Apagar tudo', [{ p: `Apaga lançamentos, gastos fixos, carteiras, cartões e categorias${db ? ', também na nuvem' : ''}. Não dá para desfazer. Para confirmar, escreva APAGAR.` }, { k: 'ok', label: 'Confirmação', ph: 'APAGAR' }],
      v => { if (v.ok.trim().toUpperCase() !== 'APAGAR') { alert('Nada foi apagado. Para apagar, escreva APAGAR.'); return false; } S = { tx: [], fixed: [], installments: [], portfolios: [], price: null, cfg: {}, ...(!db && { cats: [...CATS] }) }; db?.allowWipe(); save(); }, [], 'Apagar tudo'),
  };
  if (d.act !== 'mon') A[d.act]?.();
});
document.addEventListener('submit', e => { if (e.target.matches('form[data-ia]')) { e.preventDefault(); assistRun(e.target.querySelector('#ia').value); } });
document.addEventListener('change', e => {
  if (e.target.dataset.act === 'mon') { mon = e.target.value; render(); }
  if (e.target.id === 'csv') { const f = e.target.files[0]; if (f) importCsv(f); }
  if (e.target.id === 'file') { const f = e.target.files[0]; if (!f) return; f.text().then(t => { try { const j = JSON.parse(t); if (!Array.isArray(j.tx)) throw 0; S = DB.toUuids({ ...DB.empty(), price: null, ...j }); save(); render(); } catch { alert('Arquivo inválido.'); } }); }
});
if (typeof CONFIG !== 'undefined' && CONFIG.url) { sbc = supabase.createClient(CONFIG.url, CONFIG.anonKey); db = DB.create(sbc, { guard: !!CONFIG.simple }); booting = true; }
setTema(localStorage.getItem(TEMA) || '');
if (!db && !catList().length) S.cats = [...CATS];              // sem nuvem, as categorias de partida entram aqui
render();
if (db) db.session().then(s => s ? startSync(s) : (booting = false, render())).catch(() => { booting = false; render(); });
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
