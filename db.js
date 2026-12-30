// Camada de dados Supabase. S (app.js) continua sendo o estado em memória e o cache offline (localStorage);
// aqui ficam o login, a carga, o envio das diferenças e a migração única dos dados locais.
// Conflito: última gravação vence, linha a linha (um usuário, poucos aparelhos). Sem Realtime.
const DB = (() => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const uuid = () => crypto.randomUUID();
  const COLLS = ['tx', 'fixed', 'installments', 'portfolios', 'inbox']; // ops ficam dentro de portfolios
  const empty = () => ({ tx: [], fixed: [], installments: [], portfolios: [], inbox: [], cards: [], exclusions: [] });

  // ids curtos da fase 1 viram uuid, com as referências reescritas. Idempotente.
  function toUuids(S) {
    const m = new Map(), id = x => (UUID.test(x) ? x : m.get(x) || (m.set(x, uuid()), m.get(x)));
    const o = JSON.parse(JSON.stringify(S));
    o.fixed.forEach(f => f.id = id(f.id)); (o.cards || []).forEach(c => c.id = id(c.id)); o.installments.forEach(g => g.id = id(g.id));
    o.tx.forEach(t => { t.id = id(t.id); if (t.fixedId) t.fixedId = id(t.fixedId); if (t.group) t.group = id(t.group); });
    o.portfolios.forEach(p => { p.id = id(p.id); p.ops.forEach(x => x.id = id(x.id)); });
    (o.inbox || []).forEach(i => { i.id = id(i.id); if (i.txId) i.txId = id(i.txId); });
    return o;
  }

  function mapper(userId, catId) {
    const c = n => (n ? catId(n) : null);
    return {
      tx: t => ({ id: t.id, user_id: userId, date: t.date, type: t.type, description: t.desc, cents: t.cents, status: t.status, category_id: c(t.cat), src: t.src || 'manual', fixed_id: t.fixedId || null, group_id: t.group || null, receipt_path: t.receipt || null, external_id: t.key || null, pay_method: t.pay || null, card_name: t.card || null, due_date: t.due || null, paid_cents: t.got || null }),
      fixed: f => ({ id: f.id, user_id: userId, description: f.desc, cents: f.cents ?? null, day: f.day || 1, category_id: c(f.cat) }),
      cards: c => ({ id: c.id, user_id: userId, name: c.name, best_day: c.best, due_day: c.due }),
      installments: g => ({ id: g.id, user_id: userId, description: g.desc, total_cents: g.total, n: g.n }),
      portfolios: p => ({ id: p.id, user_id: userId, name: p.name }),
      ops: (o, pid) => ({ id: o.id, user_id: userId, portfolio_id: pid, date: o.date, type: o.type, sats: o.sats, cents: o.cents, fee_cents: o.feeCents || 0, estimated: !!o.estimated, note: o.note || null, txid: o.txid || null }),
      inbox: i => ({ id: i.id, user_id: userId, source: i.source, status: i.status, dedupe_key: i.key, date: i.date, type: i.type, description: i.desc, cents: i.cents, category_id: c(i.cat), confidence: i.confidence ?? null, raw: i.raw || {}, receipt_path: i.receipt || null, transaction_id: i.txId || null }),
    };
  }
  const T = { cards: 'cards', tx: 'transactions', fixed: 'fixed_expenses', installments: 'installment_groups', portfolios: 'portfolios', ops: 'portfolio_ops', inbox: 'inbox_items' };

  function fromRows(R, catName) {
    const n = id => (id ? catName(id) : '');
    const S = empty();
    S.tx = R.tx.map(r => ({ id: r.id, date: r.date, type: r.type, desc: r.description, cents: +r.cents, status: r.status, cat: n(r.category_id), src: r.src, ...(r.fixed_id && { fixedId: r.fixed_id }), ...(r.group_id && { group: r.group_id }), ...(r.receipt_path && { receipt: r.receipt_path }), ...(r.external_id && { key: r.external_id }), ...(r.pay_method && { pay: r.pay_method }), ...(r.card_name && { card: r.card_name }), ...(r.due_date && { due: r.due_date }), ...(r.paid_cents && { got: +r.paid_cents }) }));
    S.cats = (R.cats || []).map(c => c.name).sort((a, b) => a.localeCompare(b));
    S.cards = R.cards.map(r => ({ id: r.id, name: r.name, best: r.best_day, due: r.due_day })).sort((a, b) => a.name.localeCompare(b.name));
    S.fixed = R.fixed.map(r => ({ id: r.id, desc: r.description, cents: r.cents == null ? null : +r.cents, day: r.day, cat: n(r.category_id) }));
    S.installments = R.installments.map(r => ({ id: r.id, desc: r.description, total: +r.total_cents, n: r.n }));
    S.portfolios = R.portfolios.map(p => ({ id: p.id, name: p.name, ops: R.ops.filter(o => o.portfolio_id === p.id).map(o => ({ id: o.id, date: o.date, type: o.type, sats: +o.sats, cents: +o.cents, feeCents: +o.fee_cents, estimated: o.estimated, note: o.note || '', ...(o.txid && { txid: o.txid }) })) }));
    S.inbox = R.inbox.map(r => ({ id: r.id, source: r.source, status: r.status, key: r.dedupe_key, date: r.date, type: r.type, desc: r.description, cents: +r.cents, cat: n(r.category_id), ...(r.confidence != null && { confidence: +r.confidence }), raw: r.raw, ...(r.receipt_path && { receipt: r.receipt_path }), ...(r.transaction_id && { txId: r.transaction_id }) }));
    S.exclusions = R.exclusions.map(r => r.dedupe_key);
    return S;
  }

  // Linhas por tabela a partir de S (ordem de criação respeita as chaves estrangeiras)
  function rowsOf(S, userId, catId) {
    const m = mapper(userId, catId);
    return { cards: (S.cards || []).map(m.cards), installments: S.installments.map(m.installments), fixed: S.fixed.map(m.fixed), tx: S.tx.map(m.tx), portfolios: S.portfolios.map(m.portfolios),
      ops: S.portfolios.flatMap(p => p.ops.map(o => m.ops(o, p.id))), inbox: (S.inbox || []).map(m.inbox) };
  }
  const ORDER = ['cards', 'installments', 'fixed', 'portfolios', 'tx', 'ops', 'inbox'];

  function create(sb, opt = {}) {
    let wipeOk = false;                                                 // com opt.guard, apagar quase tudo só depois de allowWipe()
    let userId = null, cats = new Map(), synced = null, catSynced = new Set(); // synced: linhas já enviadas, por tabela { id: json }
    const q = async p => { const { data, error } = await p; if (error) throw new Error(error.message); return data; };
    const selectAll = async t => { const out = []; for (let a = 0; ; a += 1000) { const d = await q(sb.from(t).select('*').range(a, a + 999)); out.push(...d); if (d.length < 1000) return out; } };

    async function ensureCats(S) {
      const names = wantedCats(S);
      const novos = [...names].filter(n => !cats.has(n)).map(n => ({ id: uuid(), user_id: userId, name: n }));
      if (novos.length) { await q(sb.from('categories').upsert(novos, { onConflict: 'user_id,name' })); novos.forEach(c => cats.set(c.name, c.id)); }
    }
    const catId = n => cats.get(n);
    const wantedCats = S => new Set([...(S.cats || []), ...S.tx, ...S.fixed, ...(S.inbox || [])].map(x => (typeof x === 'string' ? x : x.cat)).filter(Boolean));

    return {
      async session() { const { data } = await sb.auth.getSession(); userId = data.session?.user.id || null; return data.session; },
      // Login por e-mail e senha: não depende de modelo de e-mail (o plano gratuito do Supabase não deixa editar).
      async signIn(email, password) { const { data, error } = await sb.auth.signInWithPassword({ email, password }); if (error) throw new Error(error.message); userId = data.session.user.id; return data.session; },
      async signUp(email, password) {
        const { data, error } = await sb.auth.signUp({ email, password }); if (error) throw new Error(error.message);
        if (!data.session) throw new Error('Conta criada, mas o projeto pede confirmação por e-mail. Desligue "Confirm email" no Supabase.');
        userId = data.session.user.id; return data.session;
      },
      signOut: async () => { await sb.auth.signOut(); userId = null; synced = null; },

      // Esquece o "já enviado": o próximo envio só grava, não apaga nada. Para dados locais que podem estar atrasados.
      // shortcut: exclusões feitas offline voltam; upgrade: fila de exclusões se isso incomodar.
      forceAll: () => { synced = null; catSynced = new Set(); },
      allowWipe: () => { wipeOk = true; },
      async deleteAccount() { await q(sb.rpc('delete_me')); synced = null; },

      // Carrega tudo do servidor e devolve no formato de S. Zera o "já enviado" para o que veio de lá.
      async load() {
        const [cr, ...rest] = await Promise.all(['categories', ...ORDER.map(k => T[k]), 'exclusion_rules'].map(selectAll));
        cats = new Map(cr.map(c => [c.name, c.id])); const byId = new Map(cr.map(c => [c.id, c.name]));
        const R = Object.fromEntries(ORDER.map((k, i) => [k, rest[i]])); R.exclusions = rest[ORDER.length]; R.cats = cr; catSynced = new Set(cr.map(c => c.name));
        const S = fromRows(R, id => byId.get(id) || '');
        // Limites, % e investimentos manuais (tabela prefs, migração 0006). Sem a tabela, ficam só no aparelho e o resto sincroniza.
        const p = await sb.from('prefs').select('data').range(0, 0);
        if (!p.error && p.data[0]) S.cfg = p.data[0].data;
        synced = snapshot(S); return S;
      },
      isEmptyRemote: async () => (await q(sb.from('transactions').select('id').range(0, 0))).length === 0 && (await q(sb.from('portfolios').select('id').range(0, 0))).length === 0,

      // Envia só o que mudou desde a última carga/envio. Falhou no meio: nada é marcado como enviado e a próxima tentativa refaz (upsert é idempotente).
      async push(S) {
        if (!userId) throw new Error('Sem sessão.');
        await ensureCats(S);
        const cur = snapshot(S), prev = synced || {}, rows = rowsOf(S, userId, catId);
        const antes = Object.keys(prev.tx || {}), somem = antes.filter(id => !(id in cur.tx)).length;
        if (opt.guard && !wipeOk && somem > 30 && somem > antes.length / 2) throw new Error('Proteção: ' + somem + ' lançamentos seriam apagados da nuvem de uma vez. Nada foi apagado.');
        for (const k of ORDER) {
          const ch = rows[k].filter(r => (prev[k] || {})[r.id] !== JSON.stringify(r));
          if (ch.length) await q(sb.from(T[k]).upsert(ch, { onConflict: 'id' }));
        }
        for (const k of [...ORDER].reverse()) {
          const gone = Object.keys(prev[k] || {}).filter(id => !(id in cur[k]));
          for (let a = 0; a < gone.length; a += 50) await q(sb.from(T[k]).delete().in('id', gone.slice(a, a + 50))); // em lotes: os ids vão na URL
        }
        const want = wantedCats(S), goneC = [...catSynced].filter(n => !want.has(n)); // categoria removida: só depois de as linhas já apontarem para outra (on delete set null)
        for (let a = 0; a < goneC.length; a += 50) await q(sb.from('categories').delete().in('name', goneC.slice(a, a + 50)));
        goneC.forEach(n => cats.delete(n)); catSynced = new Set(want);
        const pe = new Set(prev.exclusions || []), ce = new Set(cur.exclusions);
        const addE = [...ce].filter(k => !pe.has(k)).map(k => ({ user_id: userId, dedupe_key: k }));
        if (addE.length) await q(sb.from('exclusion_rules').upsert(addE, { onConflict: 'user_id,dedupe_key', ignoreDuplicates: true }));
        for (const k of [...pe].filter(k => !ce.has(k))) await q(sb.from('exclusion_rules').delete().eq('dedupe_key', k));
        if (cur.cfg !== prev.cfg && (S.cfg || prev.cfg)) {
          const { error } = await sb.from('prefs').upsert([{ user_id: userId, data: S.cfg || {} }], { onConflict: 'user_id' });
          if (error) cur.cfg = prev.cfg;                                  // tenta de novo no próximo envio
        }
        synced = cur; wipeOk = false;
      },
    };
    function snapshot(S) {
      const rows = rowsOf(S, userId, n => cats.get(n)), o = {};
      for (const k of ORDER) o[k] = Object.fromEntries(rows[k].map(r => [r.id, JSON.stringify(r)]));
      o.exclusions = [...(S.exclusions || [])]; o.cfg = S.cfg && JSON.stringify(S.cfg); return o;
    }
  }
  return { create, toUuids, uuid, empty, rowsOf, fromRows, UUID };
})();
if (typeof module !== 'undefined') module.exports = DB;
