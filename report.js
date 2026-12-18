// Relatório mensal em PDF, feito à mão (A4, fonte Helvetica, texto e retângulos; sem biblioteca).
// build(d) recebe só dados prontos (centavos inteiros e textos) e devolve os bytes do PDF.
const Report = (() => {
  const W = 595, H = 842, M = 40, CW = W - 2 * M;
  const WID = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
  const tw = (s, size, bold) => { let w = 0; for (const c of String(s)) { const b = c.normalize('NFD')[0].charCodeAt(0); w += b >= 32 && b <= 126 ? WID[b - 32] : 556; } return w * size / 1000 * (bold ? 1.06 : 1); };
  const L = s => String(s ?? '').replace(/[–—]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[•·]/g, '-').replace(/→/g, '>').replace(/[\r\n\t]+/g, ' ').replace(/[^\x20-\xff]/g, '?');
  const esc = s => L(s).replace(/([\\()])/g, '\\$1');
  const fit = (s, w, size, bold) => { s = L(s); if (tw(s, size, bold) <= w) return s; while (s.length > 1 && tw(s + '...', size, bold) > w) s = s.slice(0, -1); return s + '...'; };
  const brl = c => (c < 0 ? '-' : '') + 'R$ ' + (Math.abs(c) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dm = d => (d ? d.slice(8) + '/' + d.slice(5, 7) : '');
  const pct = (a, b) => (b > 0 ? Math.round(a / b * 100) + '%' : '-');
  const INK = [.1, .12, .16], MUT = [.45, .48, .53], LINE = [.86, .88, .9], TEAL = [.1, .62, .56], RED = [.8, .22, .22], AMB = [.75, .5, .05], GRN = [.1, .55, .3], NAVY = [.06, .09, .14];

  function doc() {
    const pages = []; let ops, y;
    const np = () => { ops = []; pages.push(ops); y = M; };
    np();
    const c3 = c => c.map(n => n.toFixed(3)).join(' '), Y = v => (H - v).toFixed(2);
    return {
      pages, get y() { return y; }, set y(v) { y = v; },
      need(h) { if (y + h > H - M - 14) { np(); return true; } return false; },
      text(x, s, size = 9, o = {}) { const w = tw(s, size, o.bold), xx = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x;
        ops.push(`BT /${o.bold ? 'F2' : 'F1'} ${size} Tf ${c3(o.color || INK)} rg ${xx.toFixed(2)} ${Y(y + size)} Td (${esc(s)}) Tj ET`); },
      rect(x, w, h, col, yy = y) { ops.push(`${c3(col)} rg ${x.toFixed(2)} ${Y(yy + h)} ${w.toFixed(2)} ${h.toFixed(2)} re f`); },
      footers() { pages.forEach((p, i) => { p.push(`BT /F1 8 Tf ${c3(MUT)} rg ${M} ${Y(H - 26)} Td (${esc('Finanças · relatório mensal')}) Tj ET`);
        const t = `pág. ${i + 1} de ${pages.length}`; p.push(`BT /F1 8 Tf ${c3(MUT)} rg ${(W - M - tw(t, 8)).toFixed(2)} ${Y(H - 26)} Td (${esc(t)}) Tj ET`); }); },
    };
  }
  const sec = (D, t) => { D.need(60); D.y += 14; D.text(M, t, 12, { bold: true }); D.y += 17; D.rect(M, CW, 0.7, TEAL); D.y += 6; };
  // tabela: cols [{x (relativo), w, align, h (título)}], rows = arrays de textos (ou {cells, color, bold})
  function table(D, cols, rows, o = {}) {
    const head = () => { D.rect(M, CW, 15, [.94, .95, .96]); cols.forEach(c => D.text(c.align === 'right' ? M + c.x + c.w : M + c.x + 3, c.h, 8, { bold: true, color: MUT, align: c.align })); D.y += 15; };
    D.need(40); if (!o.noHead) head();
    rows.forEach((r, i) => { const cells = r.cells || r; if (D.need(15)) head();
      if (i % 2) D.rect(M, CW, 14, [.975, .98, .985]);
      cells.forEach((v, k) => { const c = cols[k]; if (v == null) return; D.text(c.align === 'right' ? M + c.x + c.w : M + c.x + 3, fit(v, c.w - 6, 8.5, r.bold), 8.5, { align: c.align, bold: r.bold, color: (r.colors && r.colors[k]) || r.color }); });
      if (r.bar) D.rect(M + r.bar.x, Math.max(1, r.bar.w * r.bar.f), 6, r.bar.col, D.y + 4);
      D.y += 14; });
    if (!rows.length) { D.text(M + 3, o.empty || 'Nada neste mês.', 8.5, { color: MUT }); D.y += 14; }
  }
  const statusTxt = (x, inc) => x.status === 'pago' ? (inc ? 'recebido' : 'pago') : x.got ? `parcial (${brl(x.got)})` : 'em aberto';

  function build(d) {
    const D = doc(), s = d.sum;
    // capa
    D.rect(0, W, 74, NAVY, 0); D.y = 20; D.text(M, 'Relatório mensal', 20, { bold: true, color: [1, 1, 1] }); D.y = 47; D.text(M, `${d.title}  ·  gerado em ${d.gen}`, 10, { color: [.7, .85, .85] }); D.y = 96;
    // indicadores
    const K = [['Ganhos', brl(s.inTot), `recebido ${brl(s.inPaid)}`, GRN], ['Despesas', brl(s.outTot), `pago ${brl(s.outPaid)}`, INK], ['Investido (Guardar)', brl(s.saveTot), `guardado ${brl(s.savePaid)}`, TEAL], ['Sobra prevista', brl(s.sobra), `até agora ${brl(s.sobraReal)}`, s.sobra < 0 ? RED : GRN]], bw = (CW - 24) / 4;
    K.forEach((k, i) => { const x = M + i * (bw + 8); D.rect(x, bw, 58, [.955, .965, .975], 96); D.rect(x, 3, 58, k[3], 96); D.y = 100; D.text(x + 10, k[0], 8, { color: MUT }); D.y = 116; D.text(x + 10, fit(k[1], bw - 14, 12, true), 12, { bold: true, color: k[3] }); D.y = 136; D.text(x + 10, fit(k[2], bw - 14, 7.5), 7.5, { color: MUT }); });
    D.y = 170;
    // barras: ganhos x despesas x investido, e progresso de pagamento
    const mx = Math.max(s.inTot, s.outTot + s.saveTot, 1), bar = (lab, v, col) => { D.text(M, lab, 8.5, { color: MUT }); D.rect(M + 110, Math.max(2, (CW - 190) * v / mx), 9, col, D.y + 1); D.text(M + CW, brl(v), 8.5, { align: 'right', bold: true }); D.y += 16; };
    bar('Ganhos', s.inTot, GRN); bar('Despesas', s.outTot, [.35, .4, .5]); bar('Investido (Guardar)', s.saveTot, TEAL);
    D.y += 2; D.text(M, `Despesas pagas: ${pct(s.outPaid, s.outTot)} do total`, 8.5, { color: MUT }); D.y += 14; D.rect(M, CW, 6, LINE); D.rect(M, CW * (s.outTot ? s.outPaid / s.outTot : 0), 6, TEAL); D.y += 10;
    if (d.alerts.length) { sec(D, 'Avisos do mês'); d.alerts.forEach(a => { D.need(16); D.rect(M, 4, 4, a.tone === 'bad' ? RED : AMB, D.y + 3); D.text(M + 12, fit(a.text, CW - 14, 9), 9); D.y += 15; }); }
    // ganhos
    sec(D, `Ganhos (${d.ins.length})`);
    table(D, [{ x: 0, w: 46, h: 'Data' }, { x: 46, w: 214, h: 'Descrição' }, { x: 260, w: 90, h: 'Situação' }, { x: 350, w: 85, h: 'Categoria' }, { x: 435, w: 80, h: 'Valor', align: 'right' }],
      [...d.ins.map(x => [dm(x.date), x.desc, statusTxt(x, true), x.cat, brl(x.cents)]), { cells: [null, 'Total', null, null, brl(s.inTot)], bold: true }], { empty: 'Nenhum ganho lançado.' });
    // despesas por categoria
    sec(D, 'Despesas por categoria');
    const cats = d.cmp.cats.filter(c => c.cur > 0 || c.prev > 0), tot = d.cmp.outCur;
    table(D, [{ x: 0, w: 150, h: 'Categoria' }, { x: 150, w: 70, h: 'Valor', align: 'right' }, { x: 220, w: 44, h: '% do mês', align: 'right' }, { x: 264, w: 150, h: '' }, { x: 414, w: 100, h: d.cmp.hasPrev ? 'Mês anterior' : '', align: 'right' }],
      cats.map(c => ({ cells: [c.cat, brl(c.cur), pct(c.cur, tot), null, d.cmp.hasPrev ? brl(c.prev) : ''], bar: { x: 270, w: 138, f: tot ? c.cur / tot : 0, col: TEAL } })), { empty: 'Sem despesas.' });
    // despesas detalhadas
    sec(D, `Todas as despesas (${d.outs.length})`);
    const cols = [{ x: 0, w: 40, h: 'Data' }, { x: 40, w: 188, h: 'Descrição' }, { x: 228, w: 82, h: 'Categoria' }, { x: 310, w: 62, h: 'Pagamento' }, { x: 372, w: 66, h: 'Situação' }, { x: 438, w: 77, h: 'Valor', align: 'right' }];
    const rowsOf = a => a.map(x => ({ cells: [dm(x.due || x.date), x.desc, x.cat || '-', x.pay, statusTxt(x), brl(x.cents)], colors: x.status === 'aberto' && x.late ? { 4: RED } : null }));
    const fx = d.outs.filter(x => x.fixo), ot = d.outs.filter(x => !x.fixo);
    if (fx.length) { D.need(30); D.text(M, 'Fixos do mês', 9, { bold: true, color: MUT }); D.y += 13; table(D, cols, rowsOf(fx)); }
    if (ot.length || !fx.length) { D.need(30); D.y += 4; if (fx.length) { D.text(M, 'Outras despesas', 9, { bold: true, color: MUT }); D.y += 13; } table(D, cols, rowsOf(ot), { empty: 'Sem despesas.' }); }
    D.y += 4; table(D, cols, [{ cells: [null, 'Total das despesas', null, null, null, brl(s.outTot)], bold: true }], { noHead: true });
    // comparativo
    sec(D, `Comparativo com ${d.cmp.hasPrev || d.cmp.inPrev ? d.prevName : 'o mês anterior'}`);
    const dl = (a, b) => (b ? (a >= b ? '+' : '-') + Math.abs(Math.round((a / b - 1) * 100)) + '%' : '-');
    table(D, [{ x: 0, w: 170, h: '' }, { x: 170, w: 115, h: d.monName, align: 'right' }, { x: 285, w: 115, h: d.prevName, align: 'right' }, { x: 400, w: 115, h: 'Variação', align: 'right' }],
      [['Ganhos', brl(d.cmp.inCur), brl(d.cmp.inPrev), dl(d.cmp.inCur, d.cmp.inPrev)], ['Despesas (sem investimento)', brl(d.cmp.outCur), brl(d.cmp.outPrev), dl(d.cmp.outCur, d.cmp.outPrev)]]);
    if (d.cmp.hasPrev) { D.y += 6; D.need(30); D.text(M, `Gastos que não existiam em ${d.prevName}`, 9, { bold: true, color: MUT }); D.y += 13;
      table(D, [{ x: 0, w: 230, h: 'Descrição' }, { x: 230, w: 160, h: 'Categoria' }, { x: 390, w: 125, h: 'Valor', align: 'right' }], d.cmp.novos.map(n => [n.desc, n.cat || '-', brl(n.cents)]), { empty: 'Nenhum: todos os gastos já existiam no mês anterior.' }); }
    else { D.y += 4; D.text(M, 'Não há despesas lançadas no mês anterior para comparar.', 8.5, { color: MUT }); D.y += 14; }
    // investimentos
    const v = d.inv; sec(D, 'Investimentos');
    table(D, [{ x: 0, w: 215, h: 'Resumo' }, { x: 215, w: 150, h: '', align: 'right' }, { x: 365, w: 150, h: '', align: 'right' }],
      [['Patrimônio investido (BTC + bancos)', brl(v.total), ''], ['BTC (valor atual)', brl(v.btcValue), v.price ? `cotação ${brl(v.price)}` : 'sem cotação'], ['Aplicado nos bancos (leitura)', brl(v.bankTotal), ''],
        ['Resultado do BTC sobre o custo', `${v.pnl < 0 ? '-' : '+'}${brl(Math.abs(v.pnl))}`, `${v.pct}`], ['Saldo conta Santander', v.santander == null ? 'não disponível' : brl(v.santander), '']]);
    if (v.carteiras.length) { D.y += 6; D.need(30); D.text(M, 'Carteiras de BTC', 9, { bold: true, color: MUT }); D.y += 13;
      table(D, [{ x: 0, w: 170, h: 'Carteira' }, { x: 170, w: 100, h: 'BTC', align: 'right' }, { x: 270, w: 80, h: 'Custo', align: 'right' }, { x: 350, w: 85, h: 'Valor atual', align: 'right' }, { x: 435, w: 80, h: 'Resultado', align: 'right' }],
        v.carteiras.map(c => [c.name, c.btc, brl(c.cost), brl(c.value), `${c.value - c.cost < 0 ? '-' : '+'}${brl(Math.abs(c.value - c.cost))}`])); }
    if (v.bancos.length) { D.y += 6; D.need(30); D.text(M, 'Investimentos nos bancos', 9, { bold: true, color: MUT }); D.y += 13;
      table(D, [{ x: 0, w: 300, h: 'Aplicação' }, { x: 300, w: 110, h: 'Tipo' }, { x: 410, w: 105, h: 'Saldo', align: 'right' }], v.bancos.map(b => [b.nome, b.tipo, brl(b.saldo)])); }
    D.y += 6; D.need(30); D.text(M, 'Aportes do mês', 9, { bold: true, color: MUT }); D.y += 13;
    table(D, [{ x: 0, w: 46, h: 'Data' }, { x: 46, w: 244, h: 'Descrição' }, { x: 290, w: 120, h: 'Origem' }, { x: 410, w: 105, h: 'Valor', align: 'right' }],
      [...d.saves.map(x => [dm(x.date), x.desc, 'Guardar', brl(x.cents)]), ...v.ops.map(o => [dm(o.date), `${o.type === 'buy' ? 'Compra' : 'Venda'} de ${o.btc} BTC`, o.pf, brl(o.cents)])], { empty: 'Nenhum aporte neste mês.' });
    D.y += 14; D.need(30); D.text(M, 'Valores a partir dos lançamentos do app. Guardar e compras de BTC são investimento e não entram nas despesas.', 7.5, { color: MUT });
    D.footers();
    return pdf(D.pages);
  }

  function pdf(pages) {
    const objs = ['', '<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + 2 * i} 0 R`).join(' ')}] /Count ${pages.length} >>`,
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
    pages.forEach((ops, i) => { const data = ops.join('\n'); objs[5 + 2 * i] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + 2 * i} 0 R >>`; objs[6 + 2 * i] = `<< /Length ${data.length} >>\nstream\n${data}\nendstream`; });
    let out = '%PDF-1.4\n', offs = [];
    for (let i = 1; i < objs.length; i++) { offs[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
    const xr = out.length; out += `xref\n0 ${objs.length}\n0000000000 65535 f \n` + offs.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xr}\n%%EOF\n`;
    return Uint8Array.from(out, c => c.charCodeAt(0));
  }
  return { build, brl, tw, fit };
})();
if (typeof module !== 'undefined') module.exports = Report;
