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

  // ---- Organizar sozinho: só regras claras; o que for incerto (PIX, categoria desconhecida) fica para o usuário ----
  // Categorias do banco (Pluggy) -> nome em português. 'Transfer - PIX' fica de fora de propósito: PIX pode ser qualquer coisa.
  CAT: { 'Groceries': 'Mercado', 'Services': 'Serviços', 'Shopping': 'Compras', 'Gas stations': 'Combustível', 'Digital services': 'Assinaturas', 'Parking': 'Estacionamento',
    'Telecommunications': 'Telefone e internet', 'Clothing': 'Roupas', 'Pharmacy': 'Farmácia', 'Eating out': 'Restaurantes', 'Bookstore': 'Livros', 'Food delivery': 'Delivery',
    'Tolls and in vehicle payment': 'Pedágio', 'Lottery': 'Loteria', 'Wellness': 'Bem-estar', 'Taxes': 'Impostos', 'Office supplies': 'Escritório', 'Electricity': 'Energia',
    'Housing': 'Moradia', 'Proceeds interests and dividends': 'Rendimentos' },
  // Isto não é gasto nem ganho de verdade: some em dobro se entrar (fatura já tem cada compra, transferência própria, CDB)
  SKIP: { 'Credit card payment': 'pagamento de fatura (as compras do cartão já entram)', 'Same person transfer': 'transferência entre contas suas', 'Fixed income': 'aplicação ou resgate de CDB' },
  // Palavras que dizem a categoria. A chave lista nomes possíveis: vale o primeiro que existir nas categorias do usuário.
  // Palavra inteira; as de 5+ letras também valem como começo ("supermercado"). Ganha a palavra mais longa ("mercado livre" antes de "mercado").
  KW: {
    'Saúde': 'interblu unimed consulta dentista medico medica exame hospital clinica lente oculos psicologo psicologa terapia fisioterapia vacina laboratorio',
    'Farmácia|Saúde': 'farmacia drogaria remedio remedios anticoncepcional vitamina panvel drogasil',
    'Moradia|Casa': 'aluguel condominio iptu gas diarista faxina movel moveis conserto encanador eletricista samae casan',
    'Energia|Moradia|Casa': 'luz energia celesc copel',
    'Telefone e internet|Assinaturas': 'internet vivo claro tim celular telefone recarga',
    'Assinaturas': 'spotify apple netflix youtube disney prime icloud hbo globoplay deezer chatgpt claude assinatura mensalidade',
    'Bem-estar|Saúde': 'academia pilates crossfit natacao massagem salao cabelo barbeiro barbearia manicure unha estetica perfume cosmetico',
    'Mercado|Alimentação': 'mercado supermercado sams cesta feira acougue hortifruti atacadao atacado fort angeloni bistek giassi komprao monster redbull energetico refrigerante coca pepsi guarana suco chocolate bala doce salgado salgadinho biscoito bolacha conveniencia',
    'Alimentação|Mercado': 'comida padaria pao marmita leite carne fruta',
    'Restaurantes|Alimentação': 'restaurante lanche lanchonete pizza pizzaria almoco jantar cafe sorvete hamburguer burger sushi churrasco churrascaria cerveja bar mcdonalds acai pastel',
    'Delivery|Restaurantes|Alimentação': 'ifood delivery rappi tele entrega',
    'Combustível|Carro': 'combustivel gasolina etanol diesel posto abastecimento abasteci',
    'Carro': 'carro oficina mecanico pneu ipva licenciamento lavacao revisao oleo seguro detran multa',
    'Estacionamento|Carro': 'estacionamento',
    'Pedágio|Carro': 'pedagio sem parar',
    'Transporte|Carro': 'uber taxi onibus metro 99',
    'Roupas|Compras': 'roupa roupas camisa camiseta calca vestido tenis sapato sandalia renner riachuelo',
    'Compras': 'mercadolivre mercado livre aliexpress amazon shopee magalu shein havan',
    'Presentes': 'presente aniversario lembrancinha',
    'Impostos': 'inss darf imposto taxa das mei tributo',
    'Serviços': 'contabilidade contador cartorio advogado servico',
    'Seguros|Carro': 'seguro',
    'Loteria': 'loteria mega sena aposta',
    'Investimento': 'guardar poupanca cdb reserva investimento aporte tesouro bitcoin btc',
    'Livros|Outros': 'livro livros curso faculdade escola material',
    'Outros': 'violao instrumento encordoamento corda brinquedo pet racao veterinario',
  },
  kw(desc, cats) {
    const n = Inbox.norm(desc), tk = n.split(' ');
    let best = '', len = 0;
    for (const [names, ws] of Object.entries(Inbox.KW)) {
      const cat = cats?.length ? names.split('|').find(c => cats.includes(c)) : names.split('|')[0]; if (!cat) continue;
      for (const w of ws.split(' ')) if (w.length > len && tk.some(t => t === w || (w.length >= 5 && t.startsWith(w)))) { best = cat; len = w.length; }
      for (const f of ['mercado livre', 'sem parar', 'mega sena']) if (ws.includes(f) && ` ${n} `.includes(` ${f} `) && f.length > len) { best = cat; len = f.length; }
    }
    return best;
  },
  // Palpite, do mais certo para o menos: 1) a categoria dita na frase; 2) o que você já usou com o mesmo nome; 3) as palavras acima; 4) uma palavra que você sempre pôs na mesma categoria.
  guess(S, desc, cats = []) {
    const base = s => Inbox.norm(String(s ?? '').replace(/\(\d+\/\d+\)/, '')), n = base(desc); if (!n) return '';
    const dita = cats.find(c => ` ${n} `.includes(` categoria ${Inbox.norm(c)} `)); if (dita) return dita;
    const hist = (S?.tx || []).filter(t => t.cat && (!cats.length || cats.includes(t.cat)));
    for (let i = hist.length - 1; i >= 0; i--) if (base(hist[i].desc) === n) return hist[i].cat;
    const k = Inbox.kw(n, cats); if (k) return k;
    const fraco = new Set(['para', 'parcela', 'conta', 'pagamento', 'compra', 'mensal', 'gasto', 'gastos', 'loja']);
    for (const w of n.split(' ').filter(w => w.length >= 4 && !fraco.has(w))) {
      const c = new Set(hist.filter(t => base(t.desc).split(' ').includes(w)).map(t => t.cat)); if (c.size === 1) return [...c][0];
    }
    return '';
  },
  learned(S) { const l = {}; S.tx.forEach(t => { if (t.cat) l[Inbox.norm(t.desc).split(' ').slice(0, 3).join(' ')] = t.cat; }); return l; },
  suggest: (learn, desc, bankCat) => learn[Inbox.norm(desc).split(' ').slice(0, 3).join(' ')] || Inbox.kw(desc) || Inbox.CAT[bankCat] || '',
  // Despesas sem categoria -> [{id, cat}] só onde há regra ou algo já aprendido; aplicar não apaga nada
  categorize(S) { const l = Inbox.learned(S); return S.tx.filter(t => !t.cat && t.type === 'out').map(t => ({ id: t.id, cat: Inbox.suggest(l, t.desc) })).filter(x => x.cat); },
  applyCats(S, list) { list.forEach(x => { const t = S.tx.find(y => y.id === x.id); if (t && !t.cat) t.cat = x.cat; }); },
  plan(S) {
    const pend = Inbox.pending(S), out = { exclude: [], approve: [], review: [] }, skip = new Set();
    const learn = Inbox.learned(S);
    pend.forEach(a => { const why = Inbox.SKIP[a.raw?.category]; if (why) { out.exclude.push({ id: a.id, why }); skip.add(a.id); } });
    pend.forEach(a => {                                // transferência entre contas: mesma quantia, sentidos opostos, até 3 dias, contas diferentes
      if (a.type !== 'out' || skip.has(a.id)) return;
      const b = pend.find(x => x.type === 'in' && !skip.has(x.id) && x.cents === a.cents && Math.abs(Date.parse(x.date) - Date.parse(a.date)) <= 3 * 864e5 && x.raw?.accountId && a.raw?.accountId && x.raw.accountId !== a.raw.accountId);
      if (b) { skip.add(a.id); skip.add(b.id); out.exclude.push({ id: a.id, why: 'transferência entre contas suas' }, { id: b.id, why: 'transferência entre contas suas' }); }
    });
    pend.filter(a => !skip.has(a.id)).forEach(a => {
      const cat = Inbox.suggest(learn, a.desc, a.raw?.category);
      (cat ? out.approve.push({ id: a.id, cat }) : out.review.push(a.id));
    });
    return out;
  },
  apply(S, plan) {
    plan.exclude.forEach(x => Inbox.exclude(S, x.id)); plan.approve.forEach(x => Inbox.approve(S, x.id, { cat: x.cat }));
    return [...plan.exclude, ...plan.approve].map(x => x.id);
  },

  parseDate(s) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s), d = m ? `${m[3]}-${m[2]}-${m[1]}` : s;
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d ? d : null;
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
