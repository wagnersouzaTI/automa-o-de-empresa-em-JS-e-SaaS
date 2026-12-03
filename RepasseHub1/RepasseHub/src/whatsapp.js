// Conexão com o WhatsApp: lê os grupos marcados, monta os carros,
// manda a prévia no grupo de aprovação e publica no grupo de destino.
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  jidNormalizedUser,
  normalizeMessageContent,
} from 'baileys';
import qrcodeTerminal from 'qrcode-terminal';
import pino from 'pino';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';

import { Agrupador } from './agrupador.js';
import { prepararAnuncio, montarTexto, formatarReais, chaveDuplicado } from './anuncio.js';
import {
  PASTA_FOTOS, lerConfig, salvarGrupos, gruposParaLer, inserirCarro, pegarCarro, acharDuplicado,
  registrarOutroGrupo, atualizarCarro, listarCarros,
} from './db.js';
import { eventos, log } from './eventos.js';
import { clientesParaCarro } from './clientes.js';

const logger = pino({ level: 'silent' });
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
const aleatorio = (min, max) => min + Math.random() * (max - min);

let sock = null;
const estado = {
  conectado: false,
  numero: '',
  qr: null,           // matriz do QR Code para o painel
  destinoNome: '',
  aprovacaoNome: '',
  erro: '',
};
let grupoDestino = null;
let grupoAprovacao = null;
let meusIds = new Set();
let meuChat = null;
let gruposLer = new Set();
const nomesGrupos = new Map();
const autores = new Map();
const enviadasPeloBot = new Set();
let filaMensagens = Promise.resolve();
const filaPublicar = [];
let publicando = false;
let modoDemo = false;

export function ativarModoDemo() {
  modoDemo = true;
  estado.conectado = false;
  estado.erro = 'Modo demonstração: WhatsApp desligado, publicar só muda o status.';
}

export function statusWhatsApp() {
  return { ...estado, fila: filaPublicar.length, publicando };
}

function avisarStatus() {
  eventos.emit('status', statusWhatsApp());
}

// QR Code em forma de matriz (para desenhar no painel)
const require = createRequire(import.meta.url);
function qrParaMatriz(texto) {
  try {
    const QRCode = require('qrcode-terminal/vendor/QRCode');
    const QRErrorCorrectLevel = require('qrcode-terminal/vendor/QRCode/QRErrorCorrectLevel');
    const qr = new QRCode(-1, QRErrorCorrectLevel.L);
    qr.addData(texto);
    qr.make();
    return qr.modules.map((linha) => linha.map((v) => (v ? 1 : 0)));
  } catch {
    return null;
  }
}

// ======================= conexão =======================
export async function iniciarWhatsApp() {
  const { state, saveCreds } = await useMultiFileAuthState('auth');
  let version;
  try { ({ version } = await fetchLatestBaileysVersion()); } catch { /* usa a padrão */ }

  sock = makeWASocket({ auth: state, logger, version, markOnlineOnConnect: false });
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log('\nEscaneie no celular: WhatsApp > Aparelhos conectados > Conectar aparelho');
      console.log('(ou abra o painel no navegador e escaneie por lá)\n');
      qrcodeTerminal.generate(qr, { small: true });
      estado.qr = qrParaMatriz(qr);
      avisarStatus();
    }
    if (connection === 'open') {
      estado.conectado = true;
      estado.qr = null;
      estado.erro = '';
      estado.numero = (sock.user?.id || '').split(':')[0].split('@')[0];
      log('✅ Conectado ao WhatsApp');
      try { await prepararGrupos(); } catch (e) { log('Erro ao ler grupos:', e.message); }
      avisarStatus();
    }
    if (connection === 'close') {
      estado.conectado = false;
      const codigo = lastDisconnect?.error?.output?.statusCode;
      if (codigo === DisconnectReason.loggedOut) {
        estado.erro = 'WhatsApp desconectado. Apague a pasta "auth" e ligue o sistema de novo para escanear o QR.';
        log('❌ ' + estado.erro);
        avisarStatus();
        return;
      }
      log('Conexão caiu, reconectando em 5s...');
      avisarStatus();
      setTimeout(() => iniciarWhatsApp().catch((e) => log('Erro ao reconectar:', e.message)), 5000);
    }
  });

  sock.ev.on('messages.upsert', ({ messages, type }) => {
    if (type !== 'notify') return;
    for (const msg of messages) {
      filaMensagens = filaMensagens
        .then(() => tratarMensagem(msg))
        .catch((e) => log('Erro ao tratar mensagem:', e.message));
    }
  });

  // entrou/saiu de grupo ou mudou nome: atualiza a lista
  let timerGrupos;
  const recarregar = () => {
    clearTimeout(timerGrupos);
    timerGrupos = setTimeout(() => prepararGrupos().catch(() => {}), 5000);
  };
  sock.ev.on('groups.upsert', recarregar);
  sock.ev.on('groups.update', recarregar);
}

// ======================= grupos =======================
export async function prepararGrupos() {
  if (!sock?.user) return;
  const cfg = lerConfig();
  meusIds = new Set([sock.user?.id, sock.user?.lid].filter(Boolean).map(jidNormalizedUser));
  meuChat = jidNormalizedUser(sock.user.id);

  const grupos = Object.values(await sock.groupFetchAllParticipating());
  nomesGrupos.clear();
  grupos.forEach((g) => nomesGrupos.set(g.id, g.subject));

  writeFileSync(
    'grupos.txt',
    grupos.map((g) => `${g.subject}${g.isCommunity ? '  [COMUNIDADE]' : ''}\n   ${g.id}`).sort().join('\n\n'),
  );

  const nome = (g) => (g.subject || '').trim().toLowerCase();
  const achar = (lista, filtro) => {
    if (!filtro) return null;
    const f = String(filtro).toLowerCase();
    return lista.find((g) => g.id === filtro || nome(g) === f) || lista.find((g) => nome(g).includes(f));
  };

  const comunidade = achar(grupos.filter((g) => g.isCommunity), cfg.minhaComunidade);
  const meusGrupos = comunidade ? grupos.filter((g) => g.linkedParent === comunidade.id) : grupos;
  const naoComunidade = (l) => l.filter((g) => !g.isCommunity);

  const aprovacao = achar(naoComunidade(meusGrupos), cfg.grupoAprovacao) || achar(naoComunidade(grupos), cfg.grupoAprovacao);
  const destino = achar(naoComunidade(meusGrupos), cfg.grupoDestino) || achar(naoComunidade(grupos), cfg.grupoDestino);
  grupoAprovacao = aprovacao?.id || null;
  grupoDestino = destino?.id || null;
  estado.aprovacaoNome = aprovacao?.subject || '';
  estado.destinoNome = destino?.subject || '';

  const meus = new Set([grupoAprovacao, grupoDestino, comunidade?.id, ...(comunidade ? meusGrupos.map((g) => g.id) : [])].filter(Boolean));
  const iniciais = (cfg.gruposOrigemIniciais || []).map((s) => s.toLowerCase());

  salvarGrupos(grupos.map((g) => ({
    id: g.id,
    nome: g.subject || g.id,
    tipo: g.isCommunity ? 'comunidade' : meus.has(g.id) ? 'meu' : g.isCommunityAnnounce ? 'avisos' : 'grupo',
    lerInicial: !meus.has(g.id) && iniciais.some((f) => nome(g).includes(f) || g.id === f),
  })));
  recarregarGruposLidos();

  log(`📋 ${grupos.length} grupos | lendo ${gruposLer.size} | aprovação: ${estado.aprovacaoNome || 'seu chat'} | publicação: ${estado.destinoNome || '⚠️ não encontrado'}`);
  eventos.emit('grupos');
}

export function recarregarGruposLidos() {
  gruposLer = gruposParaLer();
  gruposLer.delete(grupoDestino);
  gruposLer.delete(grupoAprovacao);
}

// ======================= mensagens =======================
async function tratarMensagem(msg) {
  const jid = msg.key.remoteJid;
  if (!jid || enviadasPeloBot.has(msg.key.id)) return;

  const conteudo = normalizeMessageContent(msg.message);
  if (!conteudo) return;
  const texto =
    conteudo.conversation ||
    conteudo.extendedTextMessage?.text ||
    conteudo.imageMessage?.caption ||
    conteudo.videoMessage?.caption ||
    '';

  // Comandos no grupo de aprovação (ou no seu chat "Você")
  const ehChatAprovacao = grupoAprovacao
    ? jid === grupoAprovacao
    : msg.key.fromMe && meusIds.has(jidNormalizedUser(jid));
  if (ehChatAprovacao) {
    await tratarComando(texto.trim());
    return;
  }

  if (!gruposLer.has(jid)) return;

  let foto = null;
  if (conteudo.imageMessage) {
    const nomeArquivo = `${msg.key.id}.jpg`;
    try {
      const imagem = await downloadMediaMessage(msg, 'buffer', {}, { logger, reuploadRequest: sock.updateMediaMessage });
      writeFileSync(path.join(PASTA_FOTOS, nomeArquivo), imagem);
      foto = nomeArquivo;
    } catch (e) {
      log('Não consegui baixar uma foto:', e.message);
    }
  }
  if (!foto && !texto) return;

  const autor = msg.key.participant || 'desconhecido';
  const chave = `${jid}|${autor}`;
  autores.set(chave, { nome: msg.pushName || '', numero: numeroDoAutor(msg.key) });
  agrupador.adicionar(chave, jid, { foto, texto });
}

function numeroDoAutor(key) {
  const opcoes = [key.participantPn, key.participantAlt, key.participant].filter(Boolean);
  const comNumero = opcoes.find((j) => j.endsWith('@s.whatsapp.net'));
  if (!comNumero) return '';
  return comNumero.split('@')[0].split(':')[0];
}

const apagarFotos = (fotos) => fotos.forEach((f) => rmSync(path.join(PASTA_FOTOS, f), { force: true }));

const agrupador = new Agrupador({
  temPreco: (t) => !!prepararAnuncio(t, lerConfig()),
  aoFecharCarro: (buf) => {
    try { registrarCarro(buf); } catch (e) { log('Erro ao montar anúncio:', e.message); }
  },
  aoDescartarFotos: apagarFotos,
  maxFotos: 10,
});

// Também usado pelo modo demonstração
export function registrarCarro({ chave, grupo, textos, fotos }) {
  const cfg = lerConfig();
  const textoOriginal = textos.join('\n');
  const anuncio = prepararAnuncio(textoOriginal, cfg);
  if (!anuncio) return apagarFotos(fotos);
  if (cfg.exigirFoto && fotos.length === 0) return;

  const grupoNome = nomesGrupos.get(grupo) || grupo;
  const autor = autores.get(chave) || {};
  const chaveDup = chaveDuplicado(textoOriginal);

  // Mesmo carro em outro grupo: só anota de onde mais veio
  const dup = acharDuplicado(chaveDup);
  if (dup) {
    apagarFotos(fotos);
    registrarOutroGrupo(dup.id, { nome: grupoNome, autor: autor.nome || '', numero: autor.numero || '', em: Date.now() });
    log(`🔁 #${dup.id} também apareceu em ${grupoNome}`);
    eventos.emit('carro', pegarCarro(dup.id));
    return;
  }

  const id = inserirCarro({
    ...anuncio,
    grupo_id: grupo,
    grupo_nome: grupoNome,
    autor_nome: autor.nome,
    autor_numero: autor.numero,
    texto_original: textoOriginal,
    fotos: fotos.slice(0, cfg.maxFotos || 10),
    chave_dup: chaveDup,
  });
  apagarFotos(fotos.slice(cfg.maxFotos || 10));
  const carro = pegarCarro(id);
  log(`🚗 #${id} ${carro.titulo.slice(0, 40)} — ${formatarReais(carro.preco_original)} → ${formatarReais(carro.preco_final)} (${grupoNome})`);
  eventos.emit('carro', carro);

  if (cfg.previaNoGrupoAprovacao) mostrarPrevia(id).catch((e) => log('Erro ao mandar prévia:', e.message));

  // Clientes que procuram esse carro
  const clientes = clientesParaCarro(carro);
  if (clientes.length) {
    log(`🔔 #${id} combina com: ${clientes.map((c) => c.nome).join(', ')}`);
    eventos.emit('combinacao', { carro: pegarCarro(id), clientes });
    const linhas = clientes.map((c) => `• ${c.nome}${c.telefone ? ` (${c.telefone})` : ''}`).join('\n');
    enviarParaAprovacao(`🔔 *Carro #${id} combina com cliente!*\n${carro.titulo} — ${formatarReais(carro.preco_final)}\n${linhas}`).catch(() => {});
  }
  return id;
}

export function formatarNumero(n) {
  if (!n) return '';
  const m = String(n).match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : `+${n}`;
}

function origem(c) {
  const quem = [c.autor_nome, formatarNumero(c.autor_numero)].filter(Boolean).join(' • ');
  const outros = c.outros_grupos?.length ? `🔁 *Também em:* ${c.outros_grupos.map((o) => o.nome).join(', ')}\n` : '';
  return `📍 *Grupo:* ${c.grupo_nome || '?'}\n` + (quem ? `👤 *Postado por:* ${quem}\n` : '') + outros;
}

async function mostrarPrevia(id) {
  if (!sock || !estado.conectado) return;
  const c = pegarCarro(id);
  if (!c) return;
  const cfg = lerConfig();
  const aviso = c.duvida ? '\n⚠️ *Confira o preço, o anúncio tinha mais de um valor.*' : '';
  const fipe = c.fipe ? ` | FIPE ${formatarReais(c.fipe)}` : '';
  const resumo =
    `*#${id}* — ${c.fotos.length} foto${c.fotos.length === 1 ? '' : 's'}\n` +
    origem(c) +
    `💰 Original ${formatarReais(c.preco_original)} + comissão ${formatarReais(c.comissao)}${fipe}${aviso}\n` +
    `Para anunciar responda *ok ${id}*  •  Não anunciar: *nao ${id}*\n` +
    '━━━━━━━━━━━━\n' +
    montarTexto(c, cfg);
  const foto = c.fotos[0] && path.join(PASTA_FOTOS, c.fotos[0]);
  await enviarParaAprovacao(resumo, foto && existsSync(foto) ? foto : null);
}

// ======================= comandos no grupo adm =======================
async function tratarComando(texto) {
  const m = texto.match(/^(ok|sim|n[aã]o|preco|preço|lista|info|vendido)\s*#?(\d+)?\s*([\d.,]+)?\s*$/i);
  if (!m) return;
  const comando = m[1].toLowerCase();
  const id = m[2];

  if (comando === 'lista') {
    const { carros } = listarCarros({ status: 'novo', limite: 30 });
    if (!carros.length) return enviarParaAprovacao('Nenhum carro para decidir agora.');
    return enviarParaAprovacao(
      'Carros para decidir:\n' +
        carros.map((c) => `#${c.id} ${c.titulo.slice(0, 30)} — ${formatarReais(c.preco_final)} (${c.grupo_nome})`).join('\n'),
    );
  }

  const c = id && pegarCarro(id);
  if (!c) return enviarParaAprovacao(`Não achei o #${id ?? '?'}.`);

  if (comando === 'info') {
    const nomes = { novo: '⏳ para decidir', fila: '⏳ anunciando', publicado: '📢 anunciado', negociando: '🤝 negociando', reservado: '📌 reservado', vendido: '✅ vendido', descartado: '🚫 não anunciado' };
    return enviarParaAprovacao(
      `*#${id}* — ${nomes[c.status] || c.status}\n` + origem(c) +
        `💰 Original ${formatarReais(c.preco_original)} → ${formatarReais(c.preco_final)}\n` +
        '━━━━━━━━━━━━\n*Anúncio original:*\n' + (c.texto_original || '(sem texto)'),
    );
  }

  if (comando === 'ok' || comando === 'sim') {
    const r = aprovar(id, 'WhatsApp');
    if (r.erro) return enviarParaAprovacao(r.erro);
    return;
  }

  if (comando.startsWith('n')) {
    decidirDescarte(id, 'WhatsApp');
    return enviarParaAprovacao(`🚫 #${id} marcado como não anunciado.`);
  }

  const valor = parseInt((m[3] || '').replace(/[.,]/g, ''), 10);

  if (comando === 'vendido') {
    marcarVendido(id, valor || null, 'WhatsApp');
    return enviarParaAprovacao(`✅ #${id} marcado como vendido${valor ? ` por ${formatarReais(valor)}` : ''}.`);
  }

  // preco 3 52000
  if (!valor) return enviarParaAprovacao(`Use assim: *preco ${id} 52000*`);
  const atualizado = atualizarCarro(id, { preco_final: valor });
  eventos.emit('carro', atualizado);
  return mostrarPrevia(id);
}

// ======================= ações (usadas pelo painel e pelos comandos) =======================
export function aprovar(id, quem = '', { reanunciar = false } = {}) {
  const c = pegarCarro(id);
  if (!c) return { erro: `Não achei o #${id}.` };
  const permitido = reanunciar ? ['publicado'] : ['novo', 'descartado'];
  if (!permitido.includes(c.status)) return { erro: `#${id} já está como ${c.status}.` };
  if (modoDemo) {
    eventos.emit('carro', atualizarCarro(id, {
      status: 'publicado', erro: null, decidido_em: c.decidido_em || Date.now(), publicado_em: Date.now(),
      vezes_anunciado: (c.vezes_anunciado || 0) + 1, ...(reanunciar ? {} : { decidido_por: quem }),
    }));
    return { ok: true, posicao: 0 };
  }
  if (!sock || !estado.conectado) return { erro: 'WhatsApp não está conectado.' };
  if (!grupoDestino) return { erro: 'Grupo de publicação não encontrado. Confira em Configurações.' };

  const atualizado = atualizarCarro(id, {
    status: 'fila', erro: null, decidido_em: c.decidido_em || Date.now(), ...(reanunciar ? {} : { decidido_por: quem }),
  });
  eventos.emit('carro', atualizado);
  if (!filaPublicar.includes(Number(id))) filaPublicar.push(Number(id));
  processarFila();
  return { ok: true, posicao: filaPublicar.length };
}

export function decidirDescarte(id, quem = '') {
  const c = atualizarCarro(id, { status: 'descartado', decidido_em: Date.now(), decidido_por: quem });
  const i = filaPublicar.indexOf(Number(id));
  if (i >= 0) filaPublicar.splice(i, 1);
  eventos.emit('carro', c);
  return c;
}

export function marcarVendido(id, precoVenda, quem = '') {
  const c = atualizarCarro(id, { status: 'vendido', vendido_em: Date.now(), preco_venda: precoVenda || null, vendido_por: quem });
  eventos.emit('carro', c);
  return c;
}

async function processarFila() {
  if (publicando) return;
  publicando = true;
  avisarStatus();
  while (filaPublicar.length) {
    const id = filaPublicar.shift();
    const c = pegarCarro(id);
    if (!c || c.status !== 'fila') continue;
    const cfg = lerConfig();
    try {
      const fotos = c.fotos.map((f) => path.join(PASTA_FOTOS, f)).filter((f) => existsSync(f));
      const legenda = montarTexto(c, cfg);
      if (fotos.length) {
        for (let i = 0; i < fotos.length; i++) {
          await enviar(grupoDestino, { image: readFileSync(fotos[i]), caption: i === 0 ? legenda : undefined });
          await esperar(aleatorio(1500, 3500));
        }
      } else {
        await enviar(grupoDestino, { text: legenda });
      }
      eventos.emit('carro', atualizarCarro(id, { status: 'publicado', publicado_em: Date.now(), erro: null, vezes_anunciado: (c.vezes_anunciado || 0) + 1 }));
      log(`📢 #${id} publicado`);
      if (cfg.previaNoGrupoAprovacao) enviarParaAprovacao(`📢 #${id} anunciado!`).catch(() => {});
    } catch (e) {
      log(`Erro ao publicar #${id}:`, e.message);
      eventos.emit('carro', atualizarCarro(id, { status: c.vezes_anunciado ? 'publicado' : 'novo', erro: `Erro ao anunciar: ${e.message}` }));
    }
    avisarStatus();
    if (filaPublicar.length) {
      await esperar(aleatorio(cfg.intervaloMinSeg, Math.max(cfg.intervaloMinSeg, cfg.intervaloMaxSeg)) * 1000);
    }
  }
  publicando = false;
  avisarStatus();
}

// Carros que estavam "na fila" quando o sistema desligou voltam pra fila
export function retomarFila() {
  const { carros } = listarCarros({ status: 'fila', ordem: 'antigos', limite: 500 });
  for (const c of carros) if (!filaPublicar.includes(c.id)) filaPublicar.push(c.id);
  if (filaPublicar.length && estado.conectado) processarFila();
}
eventos.on('status', () => {
  if (estado.conectado && filaPublicar.length && !publicando) processarFila();
});

// ======================= envio =======================
async function enviar(jid, conteudo) {
  const enviada = await sock.sendMessage(jid, conteudo);
  if (enviada?.key?.id) enviadasPeloBot.add(enviada.key.id);
  return enviada;
}

function enviarParaAprovacao(texto, foto) {
  const destino = grupoAprovacao || meuChat;
  if (!destino || !sock) return Promise.resolve();
  return enviar(destino, foto ? { image: readFileSync(foto), caption: texto } : { text: texto });
}

// Para o modo demonstração
export function _definirNomeGrupo(id, nome) {
  nomesGrupos.set(id, nome);
}
export function _definirAutor(chave, autor) {
  autores.set(chave, autor);
}
