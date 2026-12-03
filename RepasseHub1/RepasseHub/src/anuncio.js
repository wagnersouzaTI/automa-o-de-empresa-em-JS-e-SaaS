// Lê o texto de um anúncio: acha o preço, aplica a comissão, limpa contatos
// e tira as informações do carro (título, marca, ano, km, FIPE).

export function calcularComissao(preco, tabela) {
  for (const faixa of tabela) {
    if (faixa.ate == null || preco <= faixa.ate) return Number(faixa.valor) || 0;
  }
  return Number(tabela[tabela.length - 1]?.valor) || 0;
}

export function formatarReais(valor) {
  if (valor == null || Number.isNaN(valor)) return '—';
  return 'R$ ' + Math.round(valor).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

const RE_TELEFONE = /(?:\+?55\s?)?(?:\(?\d{2}\)?\s?)?9\s?\d{4}[-.\s]?\d{4}\b/g;
const RE_LINK = /https?:\/\/\S+|wa\.me\/\S+/gi;

// "R$ 45.900", "45.900,00", "45900", "45 mil", "45,5 mil", "45k"
const RE_VALOR = /(R\$\s*)?(?:(\d{1,3}(?:\.\d{3})+|\d{4,7})(?:,\d{2})?|(\d{1,4}(?:[.,]\d{1,3})?)\s*(mil|k)\b)/gi;

const PALAVRAS_PRECO = /(valor|pre[cç]o|repasse|por|venda|r\$)\W*$/i;
const PALAVRAS_NAO_PRECO = /(fipe|tabela|km|rodad|quil|ano|parcela|entrada|d[ée]bito|ipva)/i;

function valorDoMatch(m) {
  if (m[2]) return parseInt(m[2].replace(/\./g, ''), 10);
  return parseFloat(m[3].replace(',', '.')) * 1000;
}

function acharCandidatos(texto, cfg) {
  const candidatos = [];
  for (const m of texto.matchAll(RE_VALOR)) {
    const inicio = m.index;
    const fim = inicio + m[0].length;
    const valor = valorDoMatch(m);
    if (!(valor >= cfg.precoMin && valor <= cfg.precoMax)) continue;

    const antes = texto.slice(Math.max(0, inicio - 25), inicio).replace(/^[\s\S]*[\d\n]/, '');
    const depois = texto.slice(fim, fim + 8);
    if (/^\s*(km|quil)/i.test(depois)) continue;
    if (PALAVRAS_NAO_PRECO.test(antes.slice(-14))) continue;

    let pontos = 0;
    if (m[1]) pontos += 3;
    if (PALAVRAS_PRECO.test(antes)) pontos += 2;
    if (m[4]) pontos += 1;
    candidatos.push({ inicio, fim, valor, pontos });
  }
  return candidatos;
}

/**
 * Devolve o anúncio pronto, ou null se não achar preço.
 * O texto do post guarda o preço como {{PRECO}} para poder trocar depois.
 */
export function prepararAnuncio(textoOriginal, cfg) {
  if (!textoOriginal || !textoOriginal.trim()) return null;

  let texto = textoOriginal.replace(RE_LINK, '').replace(RE_TELEFONE, '');
  const proibidas = (cfg.removerLinhasCom || []).map((p) => p.toLowerCase()).filter(Boolean);
  texto = texto
    .split('\n')
    .filter((linha) => !proibidas.some((p) => linha.toLowerCase().includes(p)))
    .join('\n');

  const candidatos = acharCandidatos(texto, cfg);
  if (candidatos.length === 0) return null;

  const maiorPonto = Math.max(...candidatos.map((c) => c.pontos));
  const melhores = candidatos.filter((c) => c.pontos === maiorPonto);
  const escolhido = melhores[0];
  const duvida = new Set(melhores.map((c) => c.valor)).size > 1 || maiorPonto === 0;

  const base = limparEspacos(texto.slice(0, escolhido.inicio) + '{{PRECO}}' + texto.slice(escolhido.fim));
  const comissao = calcularComissao(escolhido.valor, cfg.comissao);

  return {
    base,
    preco_original: escolhido.valor,
    comissao,
    preco_final: escolhido.valor + comissao,
    duvida,
    ...extrairInfo(textoOriginal),
  };
}

export function montarTexto(carro, cfg, { codigo = true } = {}) {
  let texto = String(carro.base || '').replace('{{PRECO}}', formatarReais(carro.preco_final));
  if (codigo && cfg.mostrarCodigo && carro.id) texto += `\n\n🚗 #${carro.id}`;
  if (cfg.assinatura) texto += `\n\n${cfg.assinatura}`;
  return texto;
}

// Texto editado no painel -> volta a guardar o preço como {{PRECO}} se ele estiver lá
export function textoParaBase(textoEditado, precoFinal) {
  const preco = formatarReais(precoFinal);
  return textoEditado.includes(preco) ? textoEditado.replace(preco, '{{PRECO}}') : textoEditado;
}

function limparEspacos(t) {
  return t
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function chaveDuplicado(textoOriginal) {
  return textoOriginal
    .toLowerCase()
    .normalize('NFD')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 160);
}

// ---------------- informações do carro ----------------

const MARCAS = {
  Chevrolet: ['chevrolet', 'gm', 'onix', 'prisma', 'cruze', 'tracker', 's10', 'spin', 'cobalt', 'celta', 'corsa', 'montana', 'equinox', 'camaro', 'trailblazer', 'agile', 'classic', 'cobalt'],
  Volkswagen: ['volkswagen', 'vw', 'gol', 'voyage', 'polo', 'virtus', 't-cross', 'tcross', 'nivus', 'saveiro', 'fox', 'up', 'jetta', 'amarok', 'taos', 'golf', 'tiguan', 'crossfox', 'spacefox', 'fusca', 'kombi'],
  Fiat: ['fiat', 'uno', 'palio', 'siena', 'strada', 'toro', 'argo', 'cronos', 'mobi', 'pulse', 'fastback', 'fiorino', 'punto', 'doblo', 'grand siena', 'idea', 'weekend'],
  Ford: ['ford', 'ka', 'fiesta', 'focus', 'ecosport', 'ranger', 'fusion', 'territory', 'maverick', 'edge', 'bronco'],
  Toyota: ['toyota', 'corolla', 'hilux', 'sw4', 'etios', 'yaris', 'rav4', 'corolla cross', 'prius'],
  Honda: ['honda', 'civic', 'fit', 'city', 'hr-v', 'hrv', 'wr-v', 'wrv', 'cr-v', 'crv', 'accord'],
  Hyundai: ['hyundai', 'hb20', 'hb20s', 'creta', 'tucson', 'i30', 'ix35', 'santa fe', 'azera', 'elantra'],
  Renault: ['renault', 'kwid', 'sandero', 'logan', 'duster', 'captur', 'oroch', 'stepway', 'master', 'clio', 'fluence', 'kardian'],
  Nissan: ['nissan', 'kicks', 'versa', 'march', 'frontier', 'sentra', 'livina'],
  Jeep: ['jeep', 'renegade', 'compass', 'commander', 'wrangler'],
  Mitsubishi: ['mitsubishi', 'l200', 'pajero', 'outlander', 'asx', 'eclipse cross', 'triton'],
  Peugeot: ['peugeot', '208', '2008', '3008', '308', '207', '408'],
  'Citroën': ['citroen', 'citroën', 'c3', 'c4', 'aircross', 'c4 cactus', 'basalt'],
  BMW: ['bmw', 'x1', 'x3', 'x5', 'x6', '320i', '328i', '118i', '120i', 'x4'],
  'Mercedes-Benz': ['mercedes', 'mercedes-benz', 'benz', 'c180', 'c200', 'c300', 'gla', 'a200', 'glc', 'cla'],
  Audi: ['audi', 'a3', 'a4', 'a5', 'q3', 'q5', 'q7'],
  Kia: ['kia', 'sportage', 'cerato', 'picanto', 'sorento', 'soul', 'stonic'],
  'Caoa Chery': ['chery', 'caoa', 'tiggo', 'arrizo'],
  Volvo: ['volvo', 'xc40', 'xc60', 'xc90'],
  'Land Rover': ['land rover', 'evoque', 'discovery', 'range rover', 'defender'],
  BYD: ['byd', 'dolphin', 'song', 'seal', 'yuan'],
  RAM: ['ram', 'rampage'],
  Suzuki: ['suzuki', 'jimny', 'vitara'],
  GWM: ['gwm', 'haval', 'h6'],
};

const PALAVRA_MARCA = [];
for (const [marca, palavras] of Object.entries(MARCAS)) {
  for (const p of palavras) PALAVRA_MARCA.push({ marca, p, temDigito: /\d/.test(p) });
}
PALAVRA_MARCA.sort((a, b) => b.p.length - a.p.length); // "corolla cross" antes de "corolla"

function semAcento(t) {
  return t.normalize('NFD').replace(/[̀-ͯ]/g, '');
}

function acharMarca(titulo, comeco) {
  const tituloL = ` ${semAcento(titulo.toLowerCase())} `;
  const comecoL = ` ${semAcento(comeco.toLowerCase())} `;
  for (const { marca, p, temDigito } of PALAVRA_MARCA) {
    const re = new RegExp(`[^a-z0-9]${semAcento(p).replace(/[-]/g, '[- ]?')}[^a-z0-9]`);
    if (re.test(tituloL)) return marca;
    if (!temDigito && p.length > 2 && re.test(comecoL)) return marca;
  }
  return '';
}

export function extrairInfo(textoBruto) {
  const texto = textoBruto.replace(/[*_~`]/g, ' ');
  const linhas = texto.split('\n').map((l) => l.trim()).filter(Boolean);
  const limpa = (l) => l.replace(/[*_~`]/g, '').replace(/\p{Extended_Pictographic}/gu, '').replace(/\s+/g, ' ').trim();
  const primeira = linhas.map(limpa).find((l) => /[a-z]/i.test(l)) || '';
  const titulo = primeira.slice(0, 70);
  const comeco = linhas.slice(0, 4).map(limpa).join(' ');

  // Ano: 2019/2020, 19/20, ou 2019 sozinho
  let ano = '';
  const t = ` ${texto} `;
  let m = t.match(/\b(19[89]\d|20[0-4]\d)\s*\/\s*(19[89]\d|20[0-4]\d)\b/);
  if (m) ano = `${m[1]}/${m[2]}`;
  else if ((m = t.match(/(?:^|[^\d/.,])(\d{2})\s*\/\s*(\d{2})(?![\d/])/)) && Math.abs(+m[2] - +m[1]) <= 1 && +m[1] >= 0) {
    ano = `20${m[1]}/20${m[2]}`.replace(/20(9\d)/g, '19$1');
  } else if ((m = t.match(/(?:ano|modelo)\s*:?\s*(19[89]\d|20[0-4]\d)/i)) || (m = t.match(/(?:^|\s)(19[89]\d|20[0-4]\d)(?!\s*(?:km|mil|\.|,\d))(?:\s|$)/m))) {
    ano = m[1];
  }

  // Km
  let km = null;
  m = texto.match(/(\d{1,3}(?:\.\d{3})+|\d{1,7})\s*(mil)?\s*(?:km|quil)/i) ||
      texto.match(/km\s*(?:rodados?)?\s*:?\s*(\d{1,3}(?:\.\d{3})+|\d{1,7})\s*(mil)?/i);
  if (m) {
    km = parseInt(m[1].replace(/\./g, ''), 10) * (m[2] ? 1000 : 1);
    if (km > 2000000) km = null;
  }

  // FIPE
  let fipe = null;
  m = texto.match(/fipe\s*:?\s*(?:R\$\s*)?(\d{1,3}(?:\.\d{3})+|\d{4,7}|\d{1,4}(?:[.,]\d{1,3})?\s*(?:mil|k))/i);
  if (m) {
    const v = m[1];
    fipe = /mil|k/i.test(v)
      ? Math.round(parseFloat(v.replace(/\s*(mil|k)/i, '').replace(',', '.')) * 1000)
      : parseInt(v.replace(/\./g, ''), 10);
    if (!(fipe > 3000)) fipe = null;
  }

  return { titulo, marca: acharMarca(titulo, comeco), ano, km, fipe };
}
