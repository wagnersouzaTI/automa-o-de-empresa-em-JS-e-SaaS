// Banco de dados local (SQLite embutido no Node, sem instalar nada).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { PADRAO } from '../config.js';

export const PASTA_DADOS = process.env.PASTA_DADOS || 'dados';
export const PASTA_FOTOS = path.join(PASTA_DADOS, 'fotos');
mkdirSync(PASTA_FOTOS, { recursive: true });

export const db = new DatabaseSync(path.join(PASTA_DADOS, 'repasses.db'));
db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS config (
    chave TEXT PRIMARY KEY,
    valor TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS grupos (
    id TEXT PRIMARY KEY,
    nome TEXT,
    ler INTEGER NOT NULL DEFAULT 0,
    tipo TEXT NOT NULL DEFAULT 'grupo',     -- grupo | avisos | comunidade | meu
    atualizado_em INTEGER
  );

  CREATE TABLE IF NOT EXISTS carros (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    status TEXT NOT NULL DEFAULT 'novo',    -- novo | fila | publicado | negociando | reservado | vendido | descartado
    grupo_id TEXT,
    grupo_nome TEXT,
    autor_nome TEXT,
    autor_numero TEXT,
    texto_original TEXT,
    base TEXT,                              -- texto do post com {{PRECO}}
    titulo TEXT,
    marca TEXT,
    ano TEXT,
    km INTEGER,
    fipe INTEGER,
    preco_original INTEGER,
    comissao INTEGER,
    preco_final INTEGER,
    preco_venda INTEGER,
    duvida INTEGER DEFAULT 0,
    fotos TEXT DEFAULT '[]',                -- caminhos relativos dentro de dados/fotos
    chave_dup TEXT,
    outros_grupos TEXT DEFAULT '[]',        -- [{nome, autor, em}]
    favorito INTEGER DEFAULT 0,
    notas TEXT DEFAULT '',
    erro TEXT,
    criado_em INTEGER,
    decidido_em INTEGER,
    publicado_em INTEGER,
    vendido_em INTEGER,
    fotos_apagadas INTEGER DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_carros_status ON carros(status, criado_em);
  CREATE INDEX IF NOT EXISTS idx_carros_grupo ON carros(grupo_id);
  CREATE INDEX IF NOT EXISTS idx_carros_dup ON carros(chave_dup);

  CREATE TABLE IF NOT EXISTS clientes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    telefone TEXT DEFAULT '',
    modelos TEXT DEFAULT '',        -- palavras separadas por vírgula: "creta, hb20"
    marca TEXT DEFAULT '',
    preco_min INTEGER,
    preco_max INTEGER,
    ano_min INTEGER,
    km_max INTEGER,
    notas TEXT DEFAULT '',
    ativo INTEGER DEFAULT 1,
    criado_em INTEGER
  );

  CREATE TABLE IF NOT EXISTS combinacoes (
    cliente_id INTEGER NOT NULL,
    carro_id INTEGER NOT NULL,
    criado_em INTEGER,
    avisado INTEGER DEFAULT 0,
    PRIMARY KEY (cliente_id, carro_id)
  );

  CREATE TABLE IF NOT EXISTS despesas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    carro_id INTEGER NOT NULL,
    descricao TEXT NOT NULL,
    valor INTEGER NOT NULL,
    criado_em INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_despesas_carro ON despesas(carro_id);

  CREATE TABLE IF NOT EXISTS sessoes (
    token TEXT PRIMARY KEY,
    usuario TEXT,
    criado_em INTEGER
  );
`);

// Colunas novas em bancos já existentes
function garantirColuna(tabela, coluna, tipo) {
  const existe = db.prepare(`PRAGMA table_info(${tabela})`).all().some((c) => c.name === coluna);
  if (!existe) db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`);
}
garantirColuna('carros', 'reservado_para', "TEXT DEFAULT ''");
garantirColuna('carros', 'decidido_por', "TEXT DEFAULT ''");
garantirColuna('carros', 'vendido_por', "TEXT DEFAULT ''");
garantirColuna('carros', 'vezes_anunciado', 'INTEGER DEFAULT 0');

// Situações em que o carro está "no ar" (anunciado)
export const ANUNCIADOS = ['fila', 'publicado', 'negociando', 'reservado'];
const SQL_ANUNCIADO = "('fila','publicado','negociando','reservado')";
const SQL_JA_ANUNCIOU = "('fila','publicado','negociando','reservado','vendido')";

// ---------- configurações ----------
export function lerConfig() {
  const cfg = structuredClone(PADRAO);
  for (const { chave, valor } of db.prepare('SELECT chave, valor FROM config').all()) {
    try { cfg[chave] = JSON.parse(valor); } catch { /* ignora valor quebrado */ }
  }
  return cfg;
}

export function salvarConfig(parcial) {
  const st = db.prepare('INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor');
  for (const [chave, valor] of Object.entries(parcial)) {
    if (!(chave in PADRAO)) continue;
    st.run(chave, JSON.stringify(valor));
  }
  return lerConfig();
}

// ---------- grupos ----------
export function salvarGrupos(lista) {
  // lista: [{ id, nome, tipo, lerInicial }]
  const existe = db.prepare('SELECT id FROM grupos WHERE id = ?');
  const inserir = db.prepare('INSERT INTO grupos (id, nome, ler, tipo, atualizado_em) VALUES (?, ?, ?, ?, ?)');
  const atualizar = db.prepare('UPDATE grupos SET nome = ?, tipo = ?, atualizado_em = ? WHERE id = ?');
  const agora = Date.now();
  db.exec('BEGIN');
  try {
    for (const g of lista) {
      if (existe.get(g.id)) atualizar.run(g.nome, g.tipo, agora, g.id);
      else inserir.run(g.id, g.nome, g.lerInicial ? 1 : 0, g.tipo, agora);
    }
    // grupos meus nunca são lidos
    db.prepare("UPDATE grupos SET ler = 0 WHERE tipo IN ('meu', 'comunidade')").run();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function gruposParaLer() {
  return new Set(db.prepare('SELECT id FROM grupos WHERE ler = 1').all().map((g) => g.id));
}

export function listarGrupos() {
  const desde = Date.now() - 30 * 86400000;
  return db.prepare(`
    SELECT g.id, g.nome, g.ler, g.tipo,
      COUNT(c.id) AS recebidos,
      SUM(CASE WHEN c.status IN ${SQL_JA_ANUNCIOU} THEN 1 ELSE 0 END) AS publicados,
      SUM(CASE WHEN c.status = 'vendido' THEN 1 ELSE 0 END) AS vendidos,
      SUM(CASE WHEN c.status = 'descartado' THEN 1 ELSE 0 END) AS descartados,
      MAX(c.criado_em) AS ultimo_carro
    FROM grupos g
    LEFT JOIN carros c ON c.grupo_id = g.id AND c.criado_em >= ?
    WHERE g.tipo NOT IN ('comunidade')
    GROUP BY g.id
    ORDER BY g.ler DESC, recebidos DESC, g.nome COLLATE NOCASE
  `).all(desde);
}

export function marcarGrupos(ids, ler) {
  const st = db.prepare("UPDATE grupos SET ler = ? WHERE id = ? AND tipo NOT IN ('meu','comunidade')");
  db.exec('BEGIN');
  for (const id of ids) st.run(ler ? 1 : 0, id);
  db.exec('COMMIT');
}

// ---------- carros ----------
const CAMPOS_JSON = ['fotos', 'outros_grupos'];

export function linhaParaCarro(l) {
  if (!l) return null;
  const c = { ...l };
  for (const k of CAMPOS_JSON) {
    try { c[k] = JSON.parse(c[k] || '[]'); } catch { c[k] = []; }
  }
  c.duvida = !!c.duvida;
  c.favorito = !!c.favorito;
  return c;
}

export function inserirCarro(c) {
  const r = db.prepare(`
    INSERT INTO carros (status, grupo_id, grupo_nome, autor_nome, autor_numero, texto_original, base,
      titulo, marca, ano, km, fipe, preco_original, comissao, preco_final, duvida, fotos, chave_dup, criado_em)
    VALUES ('novo', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    c.grupo_id, c.grupo_nome, c.autor_nome || '', c.autor_numero || '', c.texto_original, c.base,
    c.titulo || '', c.marca || '', c.ano || '', c.km ?? null, c.fipe ?? null,
    c.preco_original, c.comissao, c.preco_final, c.duvida ? 1 : 0,
    JSON.stringify(c.fotos || []), c.chave_dup, c.criado_em || Date.now(),
  );
  return Number(r.lastInsertRowid);
}

export function pegarCarro(id) {
  return linhaParaCarro(db.prepare('SELECT * FROM carros WHERE id = ?').get(Number(id)));
}

// Mesmo anúncio já visto nos últimos 7 dias?
export function acharDuplicado(chave) {
  return linhaParaCarro(db.prepare(
    'SELECT * FROM carros WHERE chave_dup = ? AND criado_em >= ? ORDER BY id DESC LIMIT 1',
  ).get(chave, Date.now() - 7 * 86400000));
}

export function registrarOutroGrupo(id, info) {
  const c = pegarCarro(id);
  if (!c) return;
  if (c.grupo_nome === info.nome || c.outros_grupos.some((o) => o.nome === info.nome)) return;
  c.outros_grupos.push(info);
  db.prepare('UPDATE carros SET outros_grupos = ? WHERE id = ?').run(JSON.stringify(c.outros_grupos), c.id);
}

const EDITAVEIS = ['status', 'base', 'preco_final', 'preco_venda', 'notas', 'favorito', 'erro',
  'decidido_em', 'publicado_em', 'vendido_em', 'fotos', 'fotos_apagadas', 'reservado_para', 'decidido_por',
  'vendido_por', 'vezes_anunciado'];

export function atualizarCarro(id, campos) {
  const sets = [];
  const vals = [];
  for (const [k, v] of Object.entries(campos)) {
    if (!EDITAVEIS.includes(k)) continue;
    sets.push(`${k} = ?`);
    if (CAMPOS_JSON.includes(k)) vals.push(JSON.stringify(v));
    else if (typeof v === 'boolean') vals.push(v ? 1 : 0);
    else vals.push(v ?? null);
  }
  if (!sets.length) return pegarCarro(id);
  vals.push(Number(id));
  db.prepare(`UPDATE carros SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
  return pegarCarro(id);
}

export function listarCarros({ status, grupo, q, min, max, marca, favorito, parados, desde, ordem = 'recentes', limite = 60, offset = 0 } = {}) {
  const where = [];
  const vals = [];
  if (status && status !== 'todos') {
    const lista = String(status).split(',');
    where.push(`status IN (${lista.map(() => '?').join(',')})`);
    vals.push(...lista);
  }
  if (grupo) { where.push('grupo_id = ?'); vals.push(grupo); }
  if (marca) { where.push('marca = ?'); vals.push(marca); }
  if (favorito) where.push('favorito = 1');
  if (parados) {
    where.push("status = 'publicado' AND publicado_em < ?");
    vals.push(Date.now() - (lerConfig().diasParaReanunciar || 7) * 86400000);
  }
  if (desde) { where.push('criado_em >= ?'); vals.push(Number(desde)); }
  if (min) { where.push('preco_final >= ?'); vals.push(Number(min)); }
  if (max) { where.push('preco_final <= ?'); vals.push(Number(max)); }
  if (q) {
    where.push('(texto_original LIKE ? OR titulo LIKE ? OR grupo_nome LIKE ? OR autor_nome LIKE ? OR CAST(id AS TEXT) = ?)');
    const like = `%${q}%`;
    vals.push(like, like, like, like, String(q).replace('#', ''));
  }
  const ordens = {
    recentes: 'criado_em DESC',
    antigos: 'criado_em ASC',
    menor_preco: 'preco_final ASC',
    maior_preco: 'preco_final DESC',
    fipe: 'CASE WHEN fipe > 0 THEN (fipe - preco_original) * 1.0 / fipe ELSE -1 END DESC',
    parados: 'publicado_em ASC',
  };
  const sqlWhere = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) n FROM carros ${sqlWhere}`).get(...vals).n;
  const linhas = db.prepare(
    `SELECT * FROM carros ${sqlWhere} ORDER BY ${ordens[ordem] || ordens.recentes} LIMIT ? OFFSET ?`,
  ).all(...vals, Math.min(Number(limite) || 60, 500), Number(offset) || 0);
  return { total, carros: linhas.map(linhaParaCarro) };
}

export function contagens() {
  const r = { novo: 0, fila: 0, publicado: 0, negociando: 0, reservado: 0, vendido: 0, descartado: 0 };
  for (const l of db.prepare('SELECT status, COUNT(*) n FROM carros GROUP BY status').all()) r[l.status] = l.n;
  r.anunciados = r.fila + r.publicado + r.negociando + r.reservado;
  r.parados = db.prepare("SELECT COUNT(*) n FROM carros WHERE status = 'publicado' AND publicado_em < ?")
    .get(Date.now() - (lerConfig().diasParaReanunciar || 7) * 86400000).n;
  r.clientes = db.prepare('SELECT COUNT(*) n FROM clientes WHERE ativo = 1').get().n;
  return r;
}

export function marcasUsadas() {
  return db.prepare("SELECT marca, COUNT(*) n FROM carros WHERE marca != '' GROUP BY marca ORDER BY n DESC").all();
}

// ---------- estatísticas ----------
export function estatisticas(dias = 30) {
  const DIA = 86400000;
  const hoje0 = new Date(); hoje0.setHours(0, 0, 0, 0);
  const desde = hoje0.getTime() - (dias - 1) * DIA;

  const kpi = db.prepare(`
    SELECT
      COUNT(*) AS recebidos,
      SUM(CASE WHEN status IN ${SQL_JA_ANUNCIOU} THEN 1 ELSE 0 END) AS publicados,
      SUM(CASE WHEN status = 'vendido' THEN 1 ELSE 0 END) AS vendidos,
      SUM(CASE WHEN status = 'descartado' THEN 1 ELSE 0 END) AS descartados,
      SUM(CASE WHEN status IN ${SQL_ANUNCIADO} THEN preco_final - preco_original ELSE 0 END) AS comissao_aberta,
      SUM(CASE WHEN status = 'vendido' THEN COALESCE(preco_venda, preco_final) - preco_original - COALESCE((SELECT SUM(valor) FROM despesas d WHERE d.carro_id = carros.id), 0) ELSE 0 END) AS lucro_vendidos,
      AVG(CASE WHEN fipe > 0 THEN (fipe - preco_original) * 100.0 / fipe END) AS media_abaixo_fipe,
      AVG(CASE WHEN decidido_em IS NOT NULL THEN (decidido_em - criado_em) / 60000.0 END) AS minutos_para_decidir
    FROM carros WHERE criado_em >= ?
  `).get(desde);
  kpi.pendentes = db.prepare("SELECT COUNT(*) n FROM carros WHERE status = 'novo'").get().n;
  kpi.grupos_lidos = db.prepare('SELECT COUNT(*) n FROM grupos WHERE ler = 1').get().n;

  // por dia
  const porDiaBruto = db.prepare(`
    SELECT CAST((criado_em - ?) / ${DIA} AS INTEGER) AS d,
      COUNT(*) AS recebidos,
      SUM(CASE WHEN status IN ${SQL_JA_ANUNCIOU} THEN 1 ELSE 0 END) AS publicados,
      SUM(CASE WHEN status = 'descartado' THEN 1 ELSE 0 END) AS descartados
    FROM carros WHERE criado_em >= ? GROUP BY d
  `).all(desde, desde);
  const porDia = [];
  for (let i = 0; i < dias; i++) {
    const dia = new Date(desde + i * DIA);
    const l = porDiaBruto.find((x) => x.d === i) || {};
    porDia.push({
      dia: `${String(dia.getDate()).padStart(2, '0')}/${String(dia.getMonth() + 1).padStart(2, '0')}`,
      recebidos: l.recebidos || 0, publicados: l.publicados || 0, descartados: l.descartados || 0,
    });
  }

  const topGrupos = db.prepare(`
    SELECT grupo_nome AS nome, grupo_id AS id, COUNT(*) AS recebidos,
      SUM(CASE WHEN status IN ${SQL_JA_ANUNCIOU} THEN 1 ELSE 0 END) AS publicados,
      SUM(CASE WHEN status = 'vendido' THEN 1 ELSE 0 END) AS vendidos
    FROM carros WHERE criado_em >= ? GROUP BY grupo_id ORDER BY recebidos DESC LIMIT 10
  `).all(desde);

  const faixas = db.prepare(`
    SELECT
      SUM(CASE WHEN preco_original <= 30000 THEN 1 ELSE 0 END) AS ate30,
      SUM(CASE WHEN preco_original > 30000 AND preco_original <= 60000 THEN 1 ELSE 0 END) AS de30a60,
      SUM(CASE WHEN preco_original > 60000 AND preco_original <= 100000 THEN 1 ELSE 0 END) AS de60a100,
      SUM(CASE WHEN preco_original > 100000 THEN 1 ELSE 0 END) AS acima100
    FROM carros WHERE criado_em >= ?
  `).get(desde);

  const marcas = db.prepare(`
    SELECT marca, COUNT(*) AS n FROM carros WHERE criado_em >= ? AND marca != ''
    GROUP BY marca ORDER BY n DESC LIMIT 8
  `).all(desde);

  return { dias, kpi, porDia, topGrupos, faixas, marcas };
}

// ======================= clientes interessados =======================
export function listarClientes() {
  return db.prepare(`
    SELECT c.*, (SELECT COUNT(*) FROM combinacoes m JOIN carros k ON k.id = m.carro_id
      WHERE m.cliente_id = c.id AND k.status IN ('novo','publicado','negociando')) AS combinando
    FROM clientes c ORDER BY c.ativo DESC, c.criado_em DESC
  `).all();
}
export function pegarCliente(id) {
  return db.prepare('SELECT * FROM clientes WHERE id = ?').get(Number(id));
}
const CAMPOS_CLIENTE = ['nome', 'telefone', 'modelos', 'marca', 'preco_min', 'preco_max', 'ano_min', 'km_max', 'notas', 'ativo'];
function limparCliente(d) {
  const c = {};
  for (const k of CAMPOS_CLIENTE) {
    if (d[k] === undefined) continue;
    if (['preco_min', 'preco_max', 'ano_min', 'km_max'].includes(k)) c[k] = Number(String(d[k]).replace(/\D/g, '')) || null;
    else if (k === 'ativo') c[k] = d[k] ? 1 : 0;
    else c[k] = String(d[k] ?? '').trim();
  }
  return c;
}
export function salvarCliente(dados, id) {
  const c = limparCliente(dados);
  if (id) {
    const ks = Object.keys(c);
    if (ks.length) db.prepare(`UPDATE clientes SET ${ks.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...ks.map((k) => c[k]), Number(id));
    return pegarCliente(id);
  }
  if (!c.nome) throw new Error('Coloque o nome do cliente');
  const ks = Object.keys(c);
  const r = db.prepare(`INSERT INTO clientes (${ks.join(', ')}, criado_em) VALUES (${ks.map(() => '?').join(', ')}, ?)`).run(...ks.map((k) => c[k]), Date.now());
  return pegarCliente(Number(r.lastInsertRowid));
}
export function apagarCliente(id) {
  db.prepare('DELETE FROM combinacoes WHERE cliente_id = ?').run(Number(id));
  db.prepare('DELETE FROM clientes WHERE id = ?').run(Number(id));
}
export function registrarCombinacao(clienteId, carroId) {
  const r = db.prepare('INSERT OR IGNORE INTO combinacoes (cliente_id, carro_id, criado_em) VALUES (?, ?, ?)').run(clienteId, carroId, Date.now());
  return r.changes > 0;
}
export function limparCombinacoesDoCliente(id) {
  db.prepare('DELETE FROM combinacoes WHERE cliente_id = ?').run(Number(id));
}
export function clientesDoCarro(carroId) {
  return db.prepare(`SELECT c.* FROM combinacoes m JOIN clientes c ON c.id = m.cliente_id WHERE m.carro_id = ? AND c.ativo = 1 ORDER BY c.nome`).all(Number(carroId));
}
export function carrosDoCliente(clienteId) {
  return db.prepare(`SELECT k.* FROM combinacoes m JOIN carros k ON k.id = m.carro_id
    WHERE m.cliente_id = ? AND k.status NOT IN ('descartado') ORDER BY k.criado_em DESC LIMIT 100`).all(Number(clienteId)).map(linhaParaCarro);
}
export function contarClientesPorCarro(ids) {
  if (!ids.length) return {};
  const r = {};
  for (const l of db.prepare(`SELECT m.carro_id, COUNT(*) n FROM combinacoes m JOIN clientes c ON c.id = m.cliente_id
    WHERE c.ativo = 1 AND m.carro_id IN (${ids.map(() => '?').join(',')}) GROUP BY m.carro_id`).all(...ids)) r[l.carro_id] = l.n;
  return r;
}

// ======================= gastos (financeiro) =======================
export function listarDespesas(carroId) {
  return db.prepare('SELECT * FROM despesas WHERE carro_id = ? ORDER BY id').all(Number(carroId));
}
export function adicionarDespesa(carroId, descricao, valor) {
  if (!descricao || !(valor > 0)) throw new Error('Coloque a descrição e o valor do gasto');
  db.prepare('INSERT INTO despesas (carro_id, descricao, valor, criado_em) VALUES (?, ?, ?, ?)').run(Number(carroId), String(descricao).trim(), Math.round(valor), Date.now());
}
export function apagarDespesa(id) {
  const d = db.prepare('SELECT carro_id FROM despesas WHERE id = ?').get(Number(id));
  db.prepare('DELETE FROM despesas WHERE id = ?').run(Number(id));
  return d?.carro_id;
}
export function totalDespesas(ids) {
  if (!ids.length) return {};
  const r = {};
  for (const l of db.prepare(`SELECT carro_id, SUM(valor) t FROM despesas WHERE carro_id IN (${ids.map(() => '?').join(',')}) GROUP BY carro_id`).all(...ids)) r[l.carro_id] = l.t;
  return r;
}

export function resumoDinheiro(mes) {
  // mes = "2026-11"
  const [a, m] = String(mes || '').split('-').map(Number);
  const hoje = new Date();
  const ano = a || hoje.getFullYear();
  const mesN = m || hoje.getMonth() + 1;
  const ini = new Date(ano, mesN - 1, 1).getTime();
  const fim = new Date(ano, mesN, 1).getTime();
  const vendidos = db.prepare(`SELECT * FROM carros WHERE status = 'vendido' AND vendido_em >= ? AND vendido_em < ? ORDER BY vendido_em DESC`)
    .all(ini, fim).map(linhaParaCarro);
  const gastos = totalDespesas(vendidos.map((c) => c.id));
  let vendas = 0, pago = 0, totalGastos = 0;
  for (const c of vendidos) {
    c.valor_venda = c.preco_venda || c.preco_final;
    c.gastos = gastos[c.id] || 0;
    c.lucro = c.valor_venda - c.preco_original - c.gastos;
    vendas += c.valor_venda; pago += c.preco_original; totalGastos += c.gastos;
  }
  const aReceber = db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(preco_final - preco_original), 0) v FROM carros WHERE status IN ${SQL_ANUNCIADO}`).get();
  const meses = db.prepare(`SELECT DISTINCT strftime('%Y-%m', vendido_em / 1000, 'unixepoch', 'localtime') m FROM carros WHERE status = 'vendido' AND vendido_em IS NOT NULL ORDER BY m DESC`).all().map((l) => l.m);
  const atual = `${ano}-${String(mesN).padStart(2, '0')}`;
  if (!meses.includes(atual)) meses.unshift(atual);
  return { mes: atual, meses, vendas, pago, gastos: totalGastos, lucro: vendas - pago - totalGastos, quantidade: vendidos.length, aReceber, carros: vendidos };
}

// ======================= sessões (login) =======================
export function criarSessao(token, usuario) {
  db.prepare('INSERT INTO sessoes (token, usuario, criado_em) VALUES (?, ?, ?)').run(token, usuario, Date.now());
}
export function pegarSessao(token) {
  return token ? db.prepare('SELECT * FROM sessoes WHERE token = ?').get(token) : null;
}
export function apagarSessao(token) {
  db.prepare('DELETE FROM sessoes WHERE token = ?').run(token);
}
export function apagarSessoesDe(usuario) {
  db.prepare('DELETE FROM sessoes WHERE usuario = ?').run(usuario);
}
