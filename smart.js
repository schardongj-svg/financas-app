// Avisos do mês e comparativo com o mês anterior. Funções puras: recebem o estado S e devolvem dados.
const Smart = (() => {
  const C = typeof Calc !== 'undefined' ? Calc : require('./calc');
  const MES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const mName = m => MES[+m.slice(5, 7) - 1] + '/' + m.slice(0, 4);
  const prevMon = m => (+m.slice(5, 7) === 1 ? `${+m.slice(0, 4) - 1}-12` : `${m.slice(0, 4)}-${String(+m.slice(5, 7) - 1).padStart(2, '0')}`);
  const brl = c => (c < 0 ? '-' : '') + 'R$ ' + (Math.abs(c) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const norm = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\(\d+\/\d+\)/g, '').replace(/[^a-z]+/g, ' ').trim();
  const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const real = t => t.src !== 'openfinance';
  const outs = (S, m) => S.tx.filter(t => t.type === 'out' && real(t) && t.date.startsWith(m) && !C.isSave(t));
  const sum = a => a.reduce((s, t) => s + t.cents, 0);
  const by = a => a.reduce((o, t) => { const k = t.cat || 'Sem categoria'; o[k] = (o[k] || 0) + t.cents; return o; }, {});

  // Mês contra o anterior: categorias lado a lado e gastos "novos" (descrição que não existia no mês anterior; parcela seguinte não conta como nova)
  function compare(S, m) {
    const p = prevMon(m), cur = outs(S, m), prv = outs(S, p), cc = by(cur), pc = by(prv), seen = new Set(prv.map(t => norm(t.desc)));
    const cats = [...new Set([...Object.keys(cc), ...Object.keys(pc)])].map(cat => ({ cat, cur: cc[cat] || 0, prev: pc[cat] || 0 })).sort((a, b) => b.cur - a.cur || b.prev - a.prev);
    const nv = {}; cur.filter(t => !seen.has(norm(t.desc))).forEach(t => { const k = norm(t.desc) || '?'; (nv[k] ||= { desc: t.desc.replace(/\s*\(\d+\/\d+\)\s*$/, ''), cat: t.cat || '', cents: 0 }).cents += t.cents; });
    const inM = x => S.tx.filter(t => t.type === 'in' && real(t) && t.date.startsWith(x));
    return { prev: p, hasPrev: prv.length > 0, cats, novos: Object.values(nv).sort((a, b) => b.cents - a.cents), outCur: sum(cur), outPrev: sum(prv), inCur: sum(inM(m)), inPrev: sum(inM(p)) };
  }

  // Limites de gasto por mês (S.cfg.lim em centavos; chave '' = total do mês). pct 1 = no limite.
  function limits(S, m) {
    const o = outs(S, m), c = by(o);
    return Object.entries(S.cfg?.lim || {}).map(([cat, lim]) => { const spent = cat ? c[cat] || 0 : sum(o); return { cat, lim, spent, pct: spent / lim }; }).sort((a, b) => b.pct - a.pct);
  }
  const limitText = l => { const n = l.cat || 'Total do mês';
    return l.spent > l.lim ? `${n}: passou do limite em ${brl(l.spent - l.lim)} (${brl(l.spent)} de ${brl(l.lim)})` : `${n}: ${Math.floor(l.pct * 100)}% do limite (resta ${brl(l.lim - l.spent)})`; };

  // Avisos curtos, os mais importantes primeiro (no máx. 6). tone: bad = vermelho, warn = amarelo
  function alerts(S, m, today) {
    const out = [], cmp = compare(S, m), s = n => (n === 1 ? '' : 's');
    const open = S.tx.filter(t => t.type === 'out' && t.status === 'aberto' && real(t) && !C.isSave(t)), rest = t => t.cents - (t.got || 0), dueOf = t => t.due || t.date;
    const late = open.filter(t => dueOf(t) < today);
    if (late.length) out.push({ tone: 'bad', text: `${late.length} conta${s(late.length)} vencida${s(late.length)}: ${brl(late.reduce((a, t) => a + rest(t), 0))}` });
    open.filter(t => dueOf(t) >= today && dueOf(t) <= addDays(today, 3)).sort((a, b) => dueOf(a).localeCompare(dueOf(b))).slice(0, 2)
      .forEach(t => out.push({ tone: 'warn', text: `Vence ${dueOf(t).slice(8)}/${dueOf(t).slice(5, 7)}: ${t.desc} (${brl(rest(t))})` }));
    const mm = C.month(S.tx.filter(t => real(t) && t.date.startsWith(m)));
    if (mm.inTot > 0 && mm.outTot > 0 && mm.sobra < 0) out.push({ tone: 'bad', text: `Mês no vermelho: as despesas passam dos ganhos em ${brl(-mm.sobra)}` });
    limits(S, m).filter(l => l.pct >= 0.8).forEach(l => out.push({ tone: l.pct >= 1 ? 'bad' : 'warn', text: limitText(l) }));
    if (cmp.hasPrev) {
      const pn = mName(cmp.prev), big = cmp.novos.filter(n => n.cents >= 1000);
      big.slice(0, 3).forEach(n => out.push({ tone: 'warn', text: `Gasto novo: ${n.desc} (${brl(n.cents)}). Não teve em ${pn}` }));
      if (big.length > 3) out.push({ tone: 'warn', text: `+ ${big.length - 3} gastos novos (${brl(big.slice(3).reduce((a, n) => a + n.cents, 0))}) que não teve em ${pn}` });
      cmp.cats.filter(c => c.prev > 0 && c.cur >= c.prev * 1.3 && c.cur - c.prev >= 5000).slice(0, 2)
        .forEach(c => out.push({ tone: 'warn', text: `${c.cat} subiu ${Math.round((c.cur / c.prev - 1) * 100)}% (${brl(c.prev)} → ${brl(c.cur)})` }));
      outs(S, m).filter(t => t.fixedId).forEach(t => { const q = outs(S, cmp.prev).find(x => x.fixedId === t.fixedId);
        if (q && q.cents > 0 && Math.abs(t.cents - q.cents) >= 1000 && Math.abs(t.cents - q.cents) >= q.cents * 0.1) out.push({ tone: 'warn', text: `${t.desc} veio ${brl(t.cents)}, em ${pn} foi ${brl(q.cents)}` }); });
    }
    return out.slice(0, 6);
  }
  return { compare, alerts, limits, limitText, mName, prevMon, brl };
})();
if (typeof module !== 'undefined') module.exports = Smart;
