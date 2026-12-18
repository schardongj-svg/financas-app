// Caixa de entrada de curadoria. Tudo que vem de fora entra aqui, nunca direto em S.tx.
// Item excluído grava a chave em S.exclusions e nunca mais volta. Mesma regra do schema.sql (inbox_items / exclusion_rules).
const Inbox = {
  norm: s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(),
  get: (S, id) => (S.inbox || []).find(x => x.id === id),
  pending: S => (S.inbox || []).filter(x => x.status === 'pendente').sort((a, b) => b.date.localeCompare(a.date)),

  // Chave estável de um lançamento vindo de fora; n separa compras idênticas no mesmo arquivo (dois cafés iguais no mesmo dia)
  key: (it, n = 1) => [it.date, it.type, it.cents, Inbox.norm(it.desc), n].join('|'),

  add(S, it) {
    S.inbox ||= []; S.exclusions ||= [];
    if (S.exclusions.includes(it.key)) return 'excluido';
    if (S.inbox.some(x => x.key === it.key) || S.tx.some(t => t.key === it.key)) return 'duplicado';
    S.inbox.push({ id: crypto.randomUUID(), status: 'pendente', ...it });
    return 'novo';
  },
  importRows(S, rows, source) {
    const seen = {}, r = { novo: 0, duplicado: 0, excluido: 0 };
    for (const w of rows) {
      const b = Inbox.key(w, ''); seen[b] = (seen[b] || 0) + 1;
      r[Inbox.add(S, { source, date: w.date, type: w.type, desc: w.desc, cents: w.cents, key: Inbox.key(w, seen[b]) })]++;
    }
    return r;
  },

  approve(S, id, f = {}) {
    const it = Inbox.get(S, id); if (!it || it.status !== 'pendente') throw new Error('Item não está pendente.');
    const t = { id: crypto.randomUUID(), date: f.date || it.date, type: f.type || it.type, desc: String(f.desc ?? it.desc).trim(),
      cents: f.cents ?? it.cents, status: 'pago', cat: f.cat ?? it.cat ?? '', src: it.source, key: it.key };
    if (!t.desc || !Number.isInteger(t.cents) || t.cents < 0) throw new Error('Informe descrição e valor.');
    S.tx.push(t); it.status = 'aprovado'; it.txId = t.id; return t;
  },
  // Lançamento parecido já existe: liga o item a ele em vez de criar outro
  merge(S, id, txId) {
    const it = Inbox.get(S, id), t = S.tx.find(x => x.id === txId);
    if (!it || it.status !== 'pendente' || !t || t.key) throw new Error('Não dá para mesclar.');
    t.key = it.key; it.status = 'mesclado'; it.txId = t.id;
  },
  candidates: (S, it) => S.tx.filter(t => !t.key && t.type === it.type && t.cents === it.cents && Math.abs(Date.parse(t.date) - Date.parse(it.date)) <= 7 * 864e5),
  exclude(S, id) {
    const it = Inbox.get(S, id); if (!it || it.status !== 'pendente') throw new Error('Item não está pendente.');
    it.status = 'excluido'; S.exclusions ||= []; if (!S.exclusions.includes(it.key)) S.exclusions.push(it.key);
  },
  // Apagar em Lançamentos um lançamento que veio de fora também vale como exclusão
  forget(S, t) {
    if (!t.key) return; S.exclusions ||= []; if (!S.exclusions.includes(t.key)) S.exclusions.push(t.key);
    const it = (S.inbox || []).find(x => x.key === t.key); if (it) it.status = 'excluido';
  },
  undo(S, id) {
    const it = Inbox.get(S, id); if (!it || it.status === 'pendente') return;
    if (it.status === 'aprovado') S.tx = S.tx.filter(t => t.id !== it.txId);
    else if (it.status === 'mesclado') delete (S.tx.find(t => t.id === it.txId) || {}).key;
    else if (it.status === 'excluido') S.exclusions = S.exclusions.filter(k => k !== it.key);
    it.status = 'pendente'; delete it.txId;
  },

  parseDate(s) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s), d = m ? `${m[3]}-${m[2]}-${m[1]}` : s;
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d ? d : null;
  },
  // CSV: data;descrição;valor (negativo = saída). Primeira linha pode ser cabeçalho.
  // shortcut: sem aspas com separador dentro e sem outros layouts; com vírgula como separador o valor precisa usar ponto decimal. Upgrade: OFX e PDF.
  parseCsv(text) {
    const C = typeof Calc !== 'undefined' ? Calc : require('./calc'), rows = []; let bad = 0;
    String(text).split(/\r?\n/).filter(l => l.trim()).forEach((line, i) => {
      const c = line.split(line.includes(';') ? ';' : ',').map(x => x.trim().replace(/^"|"$/g, '')), date = Inbox.parseDate(c[0]), v = C.parseBRL(c[2]);
      if (!date || !c[1] || isNaN(v) || v === 0) { if (i > 0) bad++; return; }
      rows.push({ date, type: v < 0 ? 'out' : 'in', desc: c[1], cents: Math.abs(v) });
    });
    return { rows, bad };
  },
};
if (typeof module !== 'undefined') module.exports = Inbox;
