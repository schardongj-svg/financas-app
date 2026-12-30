// Núcleo financeiro. Dinheiro em centavos inteiros, BTC em satoshis inteiros (nunca float).
const Calc = {
  // Custo médio: venda reduz a quantidade e o custo pelo preço médio, sem alterar o médio.
  position(ops) {
    let sats = 0, cost = 0, realized = 0;
    const sorted = [...ops].sort((a, b) => a.date.localeCompare(b.date) || (a.type === 'buy' ? -1 : 1));
    for (const o of sorted) {
      const fee = o.feeCents || 0;
      if (o.type === 'buy') { sats += o.sats; cost += o.cents + fee; }
      else {
        if (o.sats > sats) throw new Error('Venda maior que o saldo em ' + o.date);
        const out = Math.round(cost * o.sats / sats);
        realized += o.cents - fee - out; cost -= out; sats -= o.sats;
      }
    }
    return { sats, cost, realized, avgCents: sats ? Math.round(cost * 1e8 / sats) : 0 };
  },
  // Valor atual e resultado não realizado, dado o preço do BTC em centavos de R$.
  mark(pos, priceCents) {
    const value = Math.round(pos.sats * priceCents / 1e8);
    return { value, pnl: value - pos.cost, pct: pos.cost ? (value - pos.cost) / pos.cost : 0 };
  },
  // Divide em n parcelas; o resto dos centavos vai para as primeiras.
  installments(totalCents, n, firstDate) {
    const base = Math.floor(totalCents / n), rest = totalCents - base * n;
    const [y, m, d] = firstDate.split('-').map(Number);
    return Array.from({ length: n }, (_, i) => {
      const t = m - 1 + i, yy = y + Math.floor(t / 12), mm = t % 12;
      const last = new Date(yy, mm + 1, 0).getDate();
      return { k: i + 1, cents: base + (i < rest ? 1 : 0),
        date: `${yy}-${String(mm + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}` };
    });
  },
  // Quantidade estimada de sats para R$ pago a uma cotação (R$/BTC em centavos).
  estimateSats: (cents, priceCents) => Math.round(cents * 1e8 / priceCents),
  // Aceita "1.234,56", "1234,5", "1234.56", "-R$ 12,50"; devolve centavos inteiros ou NaN
  parseBRL(s) {
    s = String(s ?? '').replace(/R\$|\s/g, ''); if (!s) return NaN;
    s = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : (/\.\d{3}(\.|$)/.test(s) ? s.replace(/\./g, '') : s);
    return Math.round(parseFloat(s) * 100);
  },
  // Série diária para o gráfico: valor do BTC (sats do dia x fechamento do dia) e aportado líquido (compras+taxa-vendas).
  // prices = [{ date, close }] em centavos por BTC, ordenado. Sem histórico anterior ao dia, usa o primeiro fechamento disponível.
  series(ops, prices, from) {
    const o = [...ops].sort((a, b) => a.date.localeCompare(b.date)); if (!o.length || !prices.length) return [];
    const start = from && from > o[0].date ? from : o[0].date; let i = 0, sats = 0, inv = 0; const out = [];
    for (const p of prices) {
      while (i < o.length && o[i].date <= p.date) { const x = o[i++], k = x.type === 'buy' ? 1 : -1; sats += k * x.sats; inv += k * x.cents + (x.type === 'buy' ? (x.feeCents || 0) : 0); }
      if (p.date >= start) out.push({ date: p.date, value: Math.round(sats * p.close / 1e8), invested: inv, sats });
    }
    return out;
  },
  // Saldo dos investimentos por banco em um dia (a última busca do dia vale). Banco que falhou numa busca não entra e mantém o valor anterior.
  // Busca sem o nome do banco ('Banco') não soma com busca com nome: seria o mesmo dinheiro duas vezes, então substitui.
  bankMerge: (a, b) => (a && ('Banco' in a) === ('Banco' in b) ? { ...a, ...b } : { ...b }),
  bankSnap(hist, inv, date) {
    const b = {}; for (const x of inv || []) b[x.banco || 'Banco'] = (b[x.banco || 'Banco'] || 0) + x.saldoCents;
    if (!Object.keys(b).length) return hist || [];
    const old = (hist || []).find(h => h.date === date);
    return [...(hist || []).filter(h => h.date !== date), { date, b: this.bankMerge(old?.b, b) }].sort((a, z) => a.date.localeCompare(z.date));
  },
  // Patrimônio total dia a dia: BTC (série diária) + lançados à mão + bancos (só a partir da primeira busca guardada).
  // `min` corta o começo quando o histórico de preço é mais curto que as compras; o último ponto é o total da tela.
  patrimony({ btc = [], items = [], banks = [], today, from, min, total }) {
    let d = [btc[0]?.date, ...items.map(x => x.date), banks[0]?.date].filter(x => x && x <= today).sort()[0];
    if (!d) return [];
    if (min && d < min) d = min;
    const pts = items.map(x => ({ date: x.date, p: [{ date: x.date, value: x.cents }, ...(x.hist || []).filter(h => h.date >= x.date)].sort((a, b) => a.date.localeCompare(b.date)) }));
    const out = []; let bank = null, i = 0, j = 0, b = 0;
    for (; d <= today; d = new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10)) {
      while (i < btc.length && btc[i].date <= d) b = btc[i++].value;
      while (j < banks.length && banks[j].date <= d) bank = this.bankMerge(bank, banks[j++].b);
      let v = b + Object.values(bank || {}).reduce((s, x) => s + x, 0);
      for (const x of pts) if (x.date <= d) v += x.p.filter(p => p.date <= d).pop().value;
      if (!from || d >= from) out.push({ date: d, value: v });
    }
    if (out.length && total !== undefined) out[out.length - 1].value = total;
    return out;
  },
  // Patrimônio dos investimentos lançados à mão: em cada data, o último valor informado de cada um e o total aplicado.
  wealth(items, today) {
    const points = x => [{ date: x.date, value: x.cents }, ...(x.hist || []).filter(h => h.date >= x.date)];
    const dates = [...new Set([...items.flatMap(x => points(x).map(p => p.date)), ...(items.length ? [today] : [])])].sort();
    return dates.map(date => items.filter(x => x.date <= date).reduce((r, x) => {
      r.value += points(x).filter(p => p.date <= date).sort((a, b) => a.date.localeCompare(b.date)).pop().value; r.invested += x.cents; return r; }, { date, value: 0, invested: 0 }));
  },
  // Gastos (type 'out') por dia da semana (seg a dom) da semana de `today` e total da semana anterior. Datas ISO, sem fuso.
  // Visão do mês como na planilha. Só o que você lançou (o banco fica de fora); "Guardar"/Investimento não é gasto.
  // Vencimento da fatura de uma compra no cartão. best = melhor dia de compra (1º dia depois do fechamento), due = dia do vencimento.
  // Compra no melhor dia ou depois cai na fatura seguinte; se o vencimento é antes do melhor dia, ele cai no mês seguinte ao fechamento.
  cardDue(date, best, due) {
    let y = +date.slice(0, 4), m = +date.slice(5, 7); if (+date.slice(8) >= best) m++; if (due < best) m++;
    y += Math.floor((m - 1) / 12); m = (m - 1) % 12 + 1;
    return `${y}-${String(m).padStart(2, '0')}-${String(Math.min(due, new Date(Date.UTC(y, m, 0)).getUTCDate())).padStart(2, '0')}`;
  },
  // Parcelas de um grupo: deixa `faltam` em aberto, de `cents` cada, mês a mês. As pagas ficam como estão; a numeração é refeita.
  reparcel(tx, g, cents, faltam, novoId) {
    const rows = tx.filter(t => t.group === g).sort((a, b) => a.date.localeCompare(b.date)), pagas = rows.filter(t => t.status === 'pago'), abertas = rows.filter(t => t.status !== 'pago');
    const prox = d => this.installments(2, 2, d)[1].date, ult = rows[rows.length - 1], nome = ult.desc.replace(/ \(\d+\/\d+\)$/, '').replace(/ \(quitação\)$/, '');
    const n = pagas.length + faltam, out = []; let ant = pagas[pagas.length - 1];
    for (let i = 0; i < faltam; i++) {
      let r = abertas[i];
      if (!r) { const b = out[i - 1] || ant; r = { ...b, id: novoId(), date: prox(b.date), status: 'aberto' }; if (b.due) r.due = prox(b.due); delete r.got; }
      out.push({ ...r, cents, desc: `${nome} (${pagas.length + i + 1}/${n})` });
    }
    return [...tx.filter(t => t.group !== g), ...pagas.map((t, i) => ({ ...t, desc: `${nome} (${i + 1}/${n})` })), ...out];
  },
  // Quitar: some o que falta e, se informado o valor pago, entra uma linha paga com ele.
  payoff(tx, g, cents, date, novoId) {
    const rows = tx.filter(t => t.group === g), aberta = rows.find(t => t.status !== 'pago');
    if (!aberta) return tx;
    const nome = aberta.desc.replace(/ \(\d+\/\d+\)$/, ''), resto = tx.filter(t => t.group !== g || t.status === 'pago');
    if (cents > 0) { const q = { ...aberta, id: novoId(), date, desc: `${nome} (quitação)`, cents, status: 'pago' }; delete q.due; delete q.got; resto.push(q); }
    return resto;
  },
  isSave: t => /^guardar/i.test(t.desc || '') || t.cat === 'Investimento',
  month(tx) {
    const r = { inTot: 0, inPaid: 0, inOpen: 0, outTot: 0, outPaid: 0, outOpen: 0, saveTot: 0, savePaid: 0, saveOpen: 0 };
    for (const t of tx) {
      if (t.src === 'openfinance') continue;
      const k = t.type === 'in' ? 'in' : Calc.isSave(t) ? 'save' : 'out';
      const got = t.status === 'pago' ? t.cents : Math.min(t.got || 0, t.cents);                 // aberto pode ter uma parte já recebida/paga
      r[k + 'Tot'] += t.cents; r[k + 'Paid'] += got; r[k + 'Open'] += t.cents - got;
    }
    r.sobra = r.inTot - r.outTot - r.saveTot;            // previsto: ganhos - gastos - guardar
    r.sobraReal = r.inPaid - r.outPaid - r.savePaid;     // só o que já aconteceu
    return r;
  },
  week(tx, today) {
    const d = new Date(today + 'T00:00:00Z'), mon = new Date(d - ((d.getUTCDay() + 6) % 7) * 864e5), iso = n => new Date(mon.getTime() + n * 864e5).toISOString().slice(0, 10);
    const days = Array.from({ length: 7 }, (_, i) => tx.filter(t => t.type === 'out' && t.date === iso(i)).reduce((s, t) => s + t.cents, 0));
    const prev = tx.filter(t => t.type === 'out' && t.date >= iso(-7) && t.date < iso(0)).reduce((s, t) => s + t.cents, 0);
    return { days, total: days.reduce((a, b) => a + b, 0), prev, todayIdx: (d.getUTCDay() + 6) % 7 };
  },
};
if (typeof module !== 'undefined') module.exports = Calc;
