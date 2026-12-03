// Servidor do painel web (sem dependências: só o http do Node).
import http from 'node:http';
import { existsSync, statSync, createReadStream, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  db, PASTA_FOTOS, lerConfig, salvarConfig, listarGrupos, marcarGrupos, listarCarros, pegarCarro,
  atualizarCarro, contagens, marcasUsadas, estatisticas, listarClientes, pegarCliente, salvarCliente, apagarCliente,
  clientesDoCarro, carrosDoCliente, contarClientesPorCarro, listarDespesas, adicionarDespesa, apagarDespesa,
  totalDespesas, resumoDinheiro, criarSessao, pegarSessao, apagarSessao, apagarSessoesDe,
} from './db.js';
import { montarTexto, textoParaBase, calcularComissao } from './anuncio.js';
import {
  statusWhatsApp, aprovar, decidirDescarte, marcarVendido, prepararGrupos, recarregarGruposLidos, formatarNumero,
} from './whatsapp.js';
import { carrosParaCliente } from './clientes.js';
import { PERGUNTAS_PRONTAS, responder } from './perguntas.js';
import { eventos, log } from './eventos.js';

const PASTA_PUBLICA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.ico': 'image/x-icon',
  '.json': 'application/json',
};
const DIA = 86400000;

// ---------------- dados extras para o painel ----------------
function paraPainel(c, cfg = lerConfig(), extras = {}) {
  if (!c) return null;
  const dias = cfg.diasParaReanunciar || 7;
  const gastos = extras.gastos ?? 0;
  return {
    ...c,
    texto_post: montarTexto(c, cfg),
    texto_editavel: montarTexto(c, { ...cfg, assinatura: '', mostrarCodigo: false }),
    abaixo_fipe: c.fipe > 0 ? Math.round(((c.fipe - c.preco_original) / c.fipe) * 1000) / 10 : null,
    autor_numero_formatado: formatarNumero(c.autor_numero),
    parado: c.status === 'publicado' && c.publicado_em && c.publicado_em < Date.now() - dias * DIA,
    dias_anunciado: c.publicado_em ? Math.floor((Date.now() - c.publicado_em) / DIA) : null,
    qtd_clientes: extras.qtdClientes ?? 0,
    total_gastos: gastos,
    lucro: c.status === 'vendido' ? (c.preco_venda || c.preco_final) - c.preco_original - gastos : null,
  };
}

function listaParaPainel(lista) {
  const cfg = lerConfig();
  const ids = lista.map((c) => c.id);
  const qtd = contarClientesPorCarro(ids);
  const gastos = totalDespesas(ids);
  return lista.map((c) => paraPainel(c, cfg, { qtdClientes: qtd[c.id] || 0, gastos: gastos[c.id] || 0 }));
}

function detalhe(id) {
  const c = pegarCarro(id);
  if (!c) return null;
  const clientes = clientesDoCarro(id);
  const despesas = listarDespesas(id);
  const total = despesas.reduce((s, d) => s + d.valor, 0);
  return { ...paraPainel(c, lerConfig(), { qtdClientes: clientes.length, gastos: total }), clientes, despesas };
}

// ---------------- utilidades http ----------------
function json(res, status, dados, cabecalhos = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cabecalhos });
  res.end(JSON.stringify(dados));
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    let corpo = '';
    req.on('data', (p) => { corpo += p; if (corpo.length > 2e6) req.destroy(); });
    req.on('end', () => { try { resolve(corpo ? JSON.parse(corpo) : {}); } catch { reject(new Error('JSON inválido')); } });
  });
}

function arquivo(res, caminho, cache = false) {
  if (!existsSync(caminho) || !statSync(caminho).isFile()) { res.writeHead(404); return res.end('Não encontrado'); }
  res.writeHead(200, {
    'Content-Type': TIPOS[path.extname(caminho).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': cache ? 'private, max-age=604800' : 'no-cache',
  });
  createReadStream(caminho).pipe(res);
}

// ---------------- login ----------------
const hashSenha = (senha, sal) => crypto.scryptSync(String(senha), sal, 32).toString('hex');
const lerCookie = (req, nome) => (req.headers.cookie || '').split(';').map((s) => s.trim().split('=')).find(([k]) => k === nome)?.[1];
const tentativas = new Map();

function precisaLogin() {
  return (lerConfig().usuarios || []).length > 0;
}
function sessaoDe(req) {
  if (!precisaLogin()) return { usuario: '' };
  return pegarSessao(lerCookie(req, 'rh_sessao'));
}
function cookieSessao(token, lembrar) {
  return `rh_sessao=${token}; Path=/; HttpOnly; SameSite=Lax${lembrar ? `; Max-Age=${365 * 24 * 3600}` : ''}`;
}

// ---------------- ações nos carros ----------------
function executarAcao(id, acao, dados = {}, quem = '') {
  const c = pegarCarro(id);
  if (!c) return { erro: `Carro #${id} não encontrado` };
  const mudar = (campos) => { eventos.emit('carro', atualizarCarro(id, campos)); return { ok: true }; };
  switch (acao) {
    case 'publicar': return aprovar(id, quem);
    case 'reanunciar': return aprovar(id, quem, { reanunciar: true });
    case 'descartar': decidirDescarte(id, quem); return { ok: true };
    case 'vendido': marcarVendido(id, Number(dados.preco_venda) || null, quem); return { ok: true };
    case 'negociando':
      if (!['publicado', 'reservado'].includes(c.status)) return { erro: 'Só dá pra negociar carro anunciado.' };
      return mudar({ status: 'negociando', reservado_para: '' });
    case 'reservado':
      if (!['publicado', 'negociando'].includes(c.status)) return { erro: 'Só dá pra reservar carro anunciado.' };
      return mudar({ status: 'reservado', reservado_para: String(dados.para || '').trim() });
    case 'voltar_anunciado':
      return mudar({ status: 'publicado', reservado_para: '', vendido_em: null, preco_venda: null, vendido_por: '' });
    case 'reabrir':
      return mudar({ status: 'novo', decidido_em: null, decidido_por: '', erro: null, vendido_em: null, preco_venda: null, vendido_por: '', reservado_para: '' });
    case 'favorito':
      return mudar({ favorito: !c.favorito });
    default: return { erro: 'Ação desconhecida' };
  }
}

// ---------------- rotas ----------------
async function rotaApi(req, res, url) {
  const p = url.pathname;
  const q = Object.fromEntries(url.searchParams);
  const metodo = req.method;
  let m;

  // ---- login (liberado) ----
  if (p === '/api/eu' && metodo === 'GET') {
    const usuarios = (lerConfig().usuarios || []).map((u) => u.nome);
    const s = sessaoDe(req);
    return json(res, 200, { precisaLogin: usuarios.length > 0, logado: !!s, usuario: s?.usuario || '', usuarios });
  }
  if (p === '/api/login' && metodo === 'POST') {
    const ip = req.socket.remoteAddress;
    const t = tentativas.get(ip) || { n: 0, desde: Date.now() };
    if (Date.now() - t.desde > 10 * 60000) { t.n = 0; t.desde = Date.now(); }
    if (t.n >= 10) return json(res, 429, { erro: 'Muitas tentativas. Espere 10 minutos.' });
    const { nome, senha, lembrar } = await lerCorpo(req);
    const u = (lerConfig().usuarios || []).find((x) => x.nome === nome);
    if (!u || hashSenha(senha || '', u.sal) !== u.hash) {
      t.n++; tentativas.set(ip, t);
      return json(res, 401, { erro: 'Senha errada. Tente de novo.' });
    }
    tentativas.delete(ip);
    const token = crypto.randomBytes(24).toString('hex');
    criarSessao(token, u.nome);
    return json(res, 200, { ok: true, usuario: u.nome }, { 'Set-Cookie': cookieSessao(token, lembrar !== false) });
  }
  if (p === '/api/sair' && metodo === 'POST') {
    const token = lerCookie(req, 'rh_sessao');
    if (token) apagarSessao(token);
    return json(res, 200, { ok: true }, { 'Set-Cookie': 'rh_sessao=; Path=/; Max-Age=0' });
  }

  // ---- daqui pra baixo precisa estar logado (se tiver senha) ----
  const sessao = sessaoDe(req);
  if (!sessao) return json(res, 401, { erro: 'Faça login', login: true });
  const quem = sessao.usuario || '';

  if (p === '/api/status' && metodo === 'GET') {
    return json(res, 200, { whatsapp: statusWhatsApp(), contagens: contagens(), marcas: marcasUsadas(), usuario: quem });
  }

  // ---- carros ----
  if (p === '/api/carros' && metodo === 'GET') {
    const r = listarCarros(q);
    return json(res, 200, { total: r.total, carros: listaParaPainel(r.carros) });
  }
  if ((m = p.match(/^\/api\/carros\/(\d+)$/))) {
    const id = Number(m[1]);
    if (metodo === 'GET') {
      const c = detalhe(id);
      return c ? json(res, 200, c) : json(res, 404, { erro: 'Não encontrado' });
    }
    if (metodo === 'PATCH') {
      const dados = await lerCorpo(req);
      const c = pegarCarro(id);
      if (!c) return json(res, 404, { erro: 'Não encontrado' });
      const campos = {};
      if (typeof dados.texto === 'string') campos.base = textoParaBase(dados.texto.trim(), c.preco_final);
      if (dados.preco_final != null) campos.preco_final = Math.round(Number(dados.preco_final)) || c.preco_final;
      if (typeof dados.notas === 'string') campos.notas = dados.notas;
      if (typeof dados.reservado_para === 'string') campos.reservado_para = dados.reservado_para;
      if (dados.preco_venda !== undefined) campos.preco_venda = dados.preco_venda ? Number(dados.preco_venda) : null;
      eventos.emit('carro', atualizarCarro(id, campos));
      return json(res, 200, detalhe(id));
    }
  }
  if ((m = p.match(/^\/api\/carros\/(\d+)\/acao$/)) && metodo === 'POST') {
    const dados = await lerCorpo(req);
    const r = executarAcao(Number(m[1]), dados.acao, dados, quem);
    return json(res, r.erro ? 400 : 200, { ...r, carro: detalhe(Number(m[1])) });
  }
  if (p === '/api/carros/acao-em-massa' && metodo === 'POST') {
    const { ids = [], acao } = await lerCorpo(req);
    return json(res, 200, { resultados: ids.map((id) => ({ id, ...executarAcao(Number(id), acao, {}, quem) })) });
  }

  // ---- gastos ----
  if ((m = p.match(/^\/api\/carros\/(\d+)\/gastos$/)) && metodo === 'POST') {
    const { descricao, valor } = await lerCorpo(req);
    try { adicionarDespesa(Number(m[1]), descricao, Number(valor)); } catch (e) { return json(res, 400, { erro: e.message }); }
    eventos.emit('carro', pegarCarro(Number(m[1])));
    return json(res, 200, detalhe(Number(m[1])));
  }
  if ((m = p.match(/^\/api\/gastos\/(\d+)$/)) && metodo === 'DELETE') {
    const carroId = apagarDespesa(Number(m[1]));
    return json(res, 200, carroId ? detalhe(carroId) : { ok: true });
  }
  if (p === '/api/dinheiro' && metodo === 'GET') {
    const r = resumoDinheiro(q.mes);
    r.carros = r.carros.map((c) => ({ ...paraPainel(c, lerConfig(), { gastos: c.gastos }), valor_venda: c.valor_venda }));
    return json(res, 200, r);
  }

  // ---- clientes ----
  if (p === '/api/clientes') {
    if (metodo === 'GET') return json(res, 200, listarClientes());
    if (metodo === 'POST') {
      try {
        const c = salvarCliente(await lerCorpo(req));
        const n = carrosParaCliente(c.id);
        eventos.emit('clientes');
        return json(res, 200, { cliente: c, combinando: n });
      } catch (e) { return json(res, 400, { erro: e.message }); }
    }
  }
  if ((m = p.match(/^\/api\/clientes\/(\d+)$/))) {
    const id = Number(m[1]);
    if (!pegarCliente(id)) return json(res, 404, { erro: 'Cliente não encontrado' });
    if (metodo === 'GET') return json(res, 200, { cliente: pegarCliente(id), carros: listaParaPainel(carrosDoCliente(id)) });
    if (metodo === 'PUT') {
      const c = salvarCliente(await lerCorpo(req), id);
      const n = carrosParaCliente(id);
      eventos.emit('clientes');
      return json(res, 200, { cliente: c, combinando: n });
    }
    if (metodo === 'DELETE') { apagarCliente(id); eventos.emit('clientes'); return json(res, 200, { ok: true }); }
  }

  // ---- perguntas ----
  if (p === '/api/perguntas' && metodo === 'GET') return json(res, 200, PERGUNTAS_PRONTAS);
  if (p === '/api/perguntar' && metodo === 'POST') {
    const r = responder(await lerCorpo(req));
    if (r.carros) r.carros = listaParaPainel(r.carros);
    return json(res, 200, r);
  }

  // ---- grupos ----
  if (p === '/api/grupos' && metodo === 'GET') return json(res, 200, listarGrupos());
  if (p === '/api/grupos/todos' && metodo === 'GET') {
    return json(res, 200, db.prepare('SELECT id, nome, tipo FROM grupos ORDER BY nome COLLATE NOCASE').all());
  }
  if (p === '/api/grupos/ler' && metodo === 'POST') {
    const { ids = [], ler } = await lerCorpo(req);
    marcarGrupos(ids, !!ler);
    recarregarGruposLidos();
    eventos.emit('grupos');
    return json(res, 200, { ok: true });
  }
  if (p === '/api/grupos/recarregar' && metodo === 'POST') {
    await prepararGrupos();
    return json(res, 200, { ok: true });
  }

  // ---- configurações ----
  if (p === '/api/config') {
    const semSenhas = (cfg) => ({ ...cfg, usuarios: (cfg.usuarios || []).map((u) => u.nome) });
    if (metodo === 'GET') return json(res, 200, semSenhas(lerConfig()));
    if (metodo === 'PUT') {
      const { recalcularNovos, usuarios: _ignorar, ...resto } = await lerCorpo(req);
      const cfg = salvarConfig(resto);
      if (recalcularNovos) {
        const { carros } = listarCarros({ status: 'novo', limite: 500 });
        for (const c of carros) {
          const comissao = calcularComissao(c.preco_original, cfg.comissao);
          db.prepare('UPDATE carros SET comissao = ?, preco_final = ? WHERE id = ?').run(comissao, c.preco_original + comissao, c.id);
        }
        eventos.emit('recarregar');
      }
      prepararGrupos().catch(() => {});
      return json(res, 200, semSenhas(cfg));
    }
  }
  if (p === '/api/usuarios' && metodo === 'POST') {
    const { acao, nome, senha } = await lerCorpo(req);
    const nomeLimpo = String(nome || '').trim().slice(0, 30);
    let usuarios = [...(lerConfig().usuarios || [])];
    const cab = {};
    if (acao === 'adicionar' || acao === 'senha') {
      if (!nomeLimpo) return json(res, 400, { erro: 'Coloque um nome' });
      if (String(senha || '').length < 4) return json(res, 400, { erro: 'A senha precisa ter pelo menos 4 caracteres' });
      const sal = crypto.randomBytes(16).toString('hex');
      const novo = { nome: nomeLimpo, sal, hash: hashSenha(senha, sal) };
      const i = usuarios.findIndex((u) => u.nome === nomeLimpo);
      if (acao === 'adicionar' && i >= 0) return json(res, 400, { erro: 'Já existe alguém com esse nome' });
      if (i >= 0) usuarios[i] = novo; else usuarios.push(novo);
      // primeira pessoa cadastrada já fica logada
      if (!quem && usuarios.length === 1) {
        const token = crypto.randomBytes(24).toString('hex');
        criarSessao(token, nomeLimpo);
        cab['Set-Cookie'] = cookieSessao(token, true);
      }
    } else if (acao === 'remover') {
      usuarios = usuarios.filter((u) => u.nome !== nomeLimpo);
      apagarSessoesDe(nomeLimpo);
    } else return json(res, 400, { erro: 'Ação desconhecida' });
    salvarConfig({ usuarios });
    return json(res, 200, { ok: true, usuarios: usuarios.map((u) => u.nome) }, cab);
  }

  if (p === '/api/stats' && metodo === 'GET') return json(res, 200, estatisticas(Math.min(Number(q.dias) || 30, 365)));

  // ---- tempo real ----
  if (p === '/api/eventos' && metodo === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write('retry: 3000\n\n');
    const mandar = (tipo) => (dados) => res.write(`event: ${tipo}\ndata: ${JSON.stringify(dados ?? {})}\n\n`);
    const ouvintes = {
      carro: (c) => c && mandar('carro')({ carro: listaParaPainel([c])[0], contagens: contagens() }),
      status: mandar('status'),
      grupos: mandar('grupos'),
      clientes: mandar('clientes'),
      recarregar: mandar('recarregar'),
      combinacao: ({ carro, clientes }) => mandar('combinacao')({ carro: listaParaPainel([carro])[0], clientes: clientes.map((c) => ({ id: c.id, nome: c.nome })) }),
    };
    for (const [t, f] of Object.entries(ouvintes)) eventos.on(t, f);
    const pulso = setInterval(() => res.write(': pulso\n\n'), 25000);
    req.on('close', () => {
      clearInterval(pulso);
      for (const [t, f] of Object.entries(ouvintes)) eventos.off(t, f);
    });
    return;
  }

  return json(res, 404, { erro: 'Rota não encontrada' });
}

export function iniciarServidor(porta) {
  const servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local');
    try {
      if (url.pathname.startsWith('/api/')) return await rotaApi(req, res, url);
      if (url.pathname.startsWith('/fotos/')) {
        if (!sessaoDe(req)) { res.writeHead(401); return res.end(); }
        const nome = decodeURIComponent(url.pathname.slice(7));
        if (!/^[\w.-]+$/.test(nome)) { res.writeHead(400); return res.end(); }
        return arquivo(res, path.join(PASTA_FOTOS, nome), true);
      }
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const caminho = path.normalize(path.join(PASTA_PUBLICA, rel));
      if (!caminho.startsWith(path.normalize(PASTA_PUBLICA))) { res.writeHead(400); return res.end(); }
      return arquivo(res, existsSync(caminho) ? caminho : path.join(PASTA_PUBLICA, 'index.html'));
    } catch (e) {
      log('Erro no painel:', e.message);
      if (!res.headersSent) json(res, 500, { erro: e.message });
    }
  });

  servidor.listen(porta, () => {
    const ips = Object.values(os.networkInterfaces()).flat()
      .filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
    console.log('\n==============================================');
    console.log(`  Painel: http://localhost:${porta}`);
    for (const ip of ips) console.log(`  No celular (mesmo Wi-Fi): http://${ip}:${porta}`);
    console.log('==============================================\n');
  });
  servidor.on('error', (e) => {
    if (e.code === 'EADDRINUSE') log(`❌ A porta ${porta} já está em uso. O sistema já está aberto em outra janela?`);
    else log('Erro no servidor:', e.message);
    process.exit(1);
  });
  return servidor;
}

// Limpeza de fotos antigas (economiza espaço no PC)
export function limparFotosAntigas() {
  const cfg = lerConfig();
  const alvos = db.prepare(`
    SELECT id, fotos FROM carros WHERE fotos_apagadas = 0 AND (
      (status = 'descartado' AND COALESCE(decidido_em, criado_em) < ?) OR
      (status = 'novo' AND criado_em < ?)
    )
  `).all(Date.now() - cfg.apagarFotosDescartadosDias * DIA, Date.now() - cfg.apagarFotosNovosDias * DIA);
  for (const a of alvos) {
    let fotos = [];
    try { fotos = JSON.parse(a.fotos); } catch { /* nada */ }
    fotos.slice(1).forEach((f) => rmSync(path.join(PASTA_FOTOS, f), { force: true }));
    db.prepare('UPDATE carros SET fotos = ?, fotos_apagadas = 1 WHERE id = ?').run(JSON.stringify(fotos.slice(0, 1)), a.id);
  }
  if (alvos.length) log(`🧹 Fotos antigas apagadas de ${alvos.length} carros`);
}
