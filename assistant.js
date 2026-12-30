// Assistente de lançamentos. parse(): modo simples, sem IA, só regras (serve de reserva). fromAI(): normaliza a resposta da função lancar-ia.
// Tudo que entra aqui é texto do usuário ou resposta de modelo: nada é confiado, e o app sempre mostra para confirmar antes de gravar.
const Assist = (() => {
  const R = typeof Inbox !== 'undefined' ? Inbox : require('./inbox');
  const PAYS = ['cartao', 'boleto', 'pix', 'debito', 'dinheiro'];
  const isDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const money = s => { s = s.replace(/\s/g, ''); if (s.includes(',')) return Math.round(parseFloat(s.replace(/\./g, '').replace(',', '.')) * 100); if (/^\d{1,3}(\.\d{3})+$/.test(s)) return parseInt(s.replace(/\./g, ''), 10) * 100; return Math.round(parseFloat(s) * 100); };
  const STOP = new Set('gastei gasto paguei pago pagar comprei compra foi fui de do da dos das no na nos nas em com um uma o a os as para pra reais real conto contos pila recebi ganhei entrou caiu cartao credito debito boleto pix dinheiro final vence venceu dia hoje ontem anteontem ja so que por ao aos vou receber previsto'.split(' '));

  const nn = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(), reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Cartão citado pelo nome ("no nubank", "cartão c6 bank"): nome inteiro, ou a 1ª palavra se ela não se repetir entre os cartões
  function matchCard(text, names) {
    const l = nn(text), has = w => new RegExp('(^|[^a-z0-9])' + reEsc(w) + '($|[^a-z0-9])').test(l), first = names.map(n => nn(n).trim().split(/\s+/)[0]);
    for (const n of names) if (has(nn(n).trim())) return { name: n, re: nn(n).trim() };
    for (const [i, n] of names.entries()) if (first[i].length >= 2 && first.filter(f => f === first[i]).length === 1 && has(first[i])) return { name: n, re: first[i] };
    return null;
  }
  // Data sem ano: vale o ano mais perto de hoje (15/01 dito em dezembro é o janeiro que vem).
  const near = (today, m, d) => { const y = +today.slice(0, 4), gap = i => Math.abs(Date.parse(i) - Date.parse(today)); return [y - 1, y, y + 1].map(a => ymd(a, m, d)).filter(isDate).sort((a, b) => gap(a) - gap(b))[0]; };
  // Conta a pagar ou receber num dia que já passou é do mês seguinte.
  const nextMonth = (today, d) => { const [y, m] = today.split('-').map(Number), ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1; return ymd(ny, nm, Math.min(d, new Date(Date.UTC(ny, nm, 0)).getUTCDate())); };
  function one(text, today, S, cards, cats) {
    const orig = ' ' + text + ' ', low = orig.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    let o = orig, l = low; const cut = (re, f) => { const m = re.exec(l); if (!m) return null; const sp = ' '.repeat(m[0].length); l = l.slice(0, m.index) + sp + l.slice(m.index + m[0].length); o = o.slice(0, m.index) + sp + o.slice(m.index + m[0].length); return f ? f(m) : m; };
    const it = { type: 'out', desc: '', cents: 0, cat: '', date: today, pay: '', card: '', n: 1, status: 'pago', due: '' };
    const [ty, tm, td] = today.split('-').map(Number);
    cut(/\b(?:final|cartao)\s*(?:de\s*)?(\d{4})\b/, m => { it.card = m[1]; it.pay = 'cartao'; });
    cut(/\b(?:em\s*)?(\d{1,2})\s*(?:x|vezes|parcelas?)\b/, m => { if (+m[1] > 1 && +m[1] <= 120) it.n = +m[1]; });
    cut(/\bvenc\w*\s*(?:dia\s*|em\s*)?(\d{1,2})(?:\/(\d{1,2}))?/, m => { const day = +m[1], mm = m[2] ? +m[2] : tm; if (day < 1 || day > 31 || mm < 1 || mm > 12) return; let d = m[2] ? near(today, mm, day) : ymd(ty, tm, day); if (!m[2] && d < today && !/venceu|vencid/.test(m[0])) d = nextMonth(today, day); if (isDate(d)) it.due = d; });
    cut(/\b(\d{1,2})\/(\d{1,2})\b/, m => { const d = near(today, +m[2], +m[1]); if (d) it.date = d; });
    const mc = matchCard(l, cards || []); if (mc) { cut(new RegExp('\\b' + reEsc(mc.re) + '\\b')); it.card = mc.name; it.pay = 'cartao'; }
    cut(/\banteontem\b/, () => { it.date = addDays(today, -2); }); cut(/\bontem\b/, () => { it.date = addDays(today, -1); }); cut(/\bhoje\b/);
    let dia = 0; cut(/\bdia\s*(\d{1,2})\b/, m => { dia = +m[1]; const d = ymd(ty, tm, +m[1]); if (isDate(d)) it.date = d; });
    // valor: o que vier com R$ ou "reais" ganha; senão o primeiro número
    const re = /(r\$\s*)?(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(\s*(?:reais|real|conto|contos|pila|pilas))?/g; let best = null, m;
    while ((m = re.exec(l))) { const sure = !!(m[1] || m[3]); if (!best || (sure && !best.sure)) best = { m, sure }; if (sure) break; }
    if (!best) return null;
    it.cents = money(best.m[2]); if (!(it.cents > 0)) return null;
    const sp = ' '.repeat(best.m[0].length); o = o.slice(0, best.m.index) + sp + o.slice(best.m.index + best.m[0].length); l = l.slice(0, best.m.index) + sp + l.slice(best.m.index + best.m[0].length);
    if (/\b(recebi|ganhei|entrou|caiu|recebimento|comissao|salario|a receber|vou receber)\b/.test(l)) it.type = 'in';
    it.pay ||= /\b(cartao|credito)\b/.test(l) ? 'cartao' : /\bdebito\b/.test(l) ? 'debito' : /\bboleto\b/.test(l) ? 'boleto' : /\bpix\b/.test(l) ? 'pix' : /\b(dinheiro|especie)\b/.test(l) ? 'dinheiro' : '';
    if (it.type === 'out') it.status = /\b(paguei|pago|gastei|comprei|passei)\b/.test(l) ? 'pago' : (it.due || /\b(boleto|vence|a pagar)\b/.test(l) ? 'aberto' : 'pago');
    else it.status = /\b(vou receber|a receber|previst)/.test(l) ? 'aberto' : 'pago';
    if (dia && it.status === 'aberto' && it.date < today && isDate(it.date)) it.date = nextMonth(today, dia);
    const words = o.split(/\s+/).filter(Boolean).filter(w => !STOP.has(w.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9$]/g, '')));
    it.desc = words.join(' ').replace(/[.,;:!?]+$/g, '').trim(); it.desc = it.desc ? it.desc.charAt(0).toUpperCase() + it.desc.slice(1) : (it.type === 'in' ? 'Receita' : 'Gasto');
    it.cat = R.guess(S, it.desc, cats) || R.kw(text, cats);
    return it;
  }
  // Ditado: "45 reais e 90 centavos" é um valor só, e "2 mil" / "mil e 500" viram número
  const spoken = t => t.replace(/(\d+)\s*(?:reais|real)\s*e\s*(\d{1,2})\s*centavos?/gi, (_, r, c) => `${r},${c.padStart(2, '0')} reais`)
    .replace(/(?:(\d{1,3})\s+|\b(?<!\d\s))mil\b(?:\s+e\s+(\d{1,3})(?![\d.,x]))?/gi, (_, m, r) => String((+m || 1) * 1000 + (+r || 0)));
  // Separa vários lançamentos numa frase só ("mercado 80 e uber 20"): só divide onde cada pedaço tem número
  function split(text) {
    const out = []; let buf = '';
    for (const p of String(text).split(/;|\n|\s+e\s+/)) { if (!/\d/.test(p)) { buf += (buf ? ' e ' : '') + p; continue; } out.push(buf ? buf + ' e ' + p : p); buf = ''; }
    if (buf && out.length) out[out.length - 1] += ' e ' + buf;
    return out;
  }
  const parse = (text, ctx) => split(spoken(String(text).slice(0, 600))).map(t => one(t, ctx.today, ctx.S, ctx.cards, ctx.cats)).filter(Boolean);
  // Resposta do modelo (não confiável): valida cada campo; o que não passa vira vazio ou descarta o item.
  function fromAI(itens, ctx) {
    if (!Array.isArray(itens)) return [];
    return itens.slice(0, 10).map(x => {
      const cents = Math.round(Number(x?.valor_reais) * 100); if (!(cents > 0) || cents > 1e10) return null;
      const type = x.tipo === 'in' ? 'in' : 'out', cat = typeof x.categoria === 'string' ? x.categoria.trim().slice(0, 40) : '';
      const n = Math.round(+x.parcelas) || 1, status = x.pago === false ? 'aberto' : 'pago';
      return { type, desc: String(x.descricao || (type === 'in' ? 'Receita' : 'Gasto')).trim().slice(0, 100), cents, cat, date: isDate(x.data) ? x.data : ctx.today,
        pay: PAYS.includes(x.forma_pagamento) ? x.forma_pagamento : '', card: /^\d{4}$/.test(String(x.final_cartao || '')) ? String(x.final_cartao) : '', n: n > 1 && n <= 120 ? n : 1, status, due: isDate(x.vence) ? x.vence : '' };
    }).filter(Boolean);
  }
  return { parse, fromAI, split, matchCard };
})();
if (typeof module !== 'undefined') module.exports = Assist;
