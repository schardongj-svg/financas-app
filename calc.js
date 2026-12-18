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
};
if (typeof module !== 'undefined') module.exports = Calc;
