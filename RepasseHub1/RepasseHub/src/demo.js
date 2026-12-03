// Gera dados de exemplo para ver o painel funcionando sem WhatsApp (npm run demo).
import { writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { db, PASTA_FOTOS, salvarGrupos, inserirCarro, atualizarCarro, lerConfig, registrarOutroGrupo, salvarCliente, adicionarDespesa } from './db.js';
import { carrosParaCliente } from './clientes.js';
import { prepararAnuncio, chaveDuplicado } from './anuncio.js';

const GRUPOS = [
  'Paulo Repasses 15', 'Paulo Repasses 16', 'Repasse SP Zona Leste', 'Repasses ABC Paulista', 'Feirão de Repasse Guarulhos',
  'Repasse Direto Lojistas', 'Repasse Premium SP', 'Carros de Repasse Osasco', 'Repasse Interior SP', 'Repasse Campinas e Região',
  'Atacado de Veículos SP', 'Repasse Seminovos 24h', 'Repasse Zona Sul', 'Lojistas Unidos Repasse', 'Repasse Baixa Km',
  'Repasse Utilitários e Pick-ups', 'Repasse Motos e Carros', 'Repasse Santo André', 'Repasse Mogi das Cruzes', 'Repasse Grande SP',
  'Repasse Leilão e Financeira', 'Repasse Importados', 'Repasse Popular até 40 mil', 'Repasse Sorocaba', 'Repasse Litoral',
];

const CARROS = [
  ['Onix 1.0 LT', 'Chevrolet', 55000, 72000], ['Onix Plus 1.0 Turbo Premier', 'Chevrolet', 78000, 98000],
  ['Tracker 1.0 Turbo LT', 'Chevrolet', 95000, 118000], ['S10 2.8 LTZ 4x4 Diesel', 'Chevrolet', 145000, 190000],
  ['Gol 1.0 MPI', 'Volkswagen', 38000, 52000], ['Polo 1.0 TSI Highline', 'Volkswagen', 72000, 92000],
  ['T-Cross 1.0 TSI Comfortline', 'Volkswagen', 98000, 125000], ['Saveiro 1.6 Robust CD', 'Volkswagen', 62000, 82000],
  ['Strada 1.3 Freedom CD', 'Fiat', 78000, 96000], ['Argo 1.0 Drive', 'Fiat', 55000, 70000], ['Mobi 1.0 Like', 'Fiat', 42000, 55000],
  ['Toro 2.0 Diesel Volcano 4x4', 'Fiat', 120000, 155000], ['HB20 1.0 Comfort', 'Hyundai', 52000, 68000],
  ['Creta 1.6 Action', 'Hyundai', 85000, 105000], ['Corolla 2.0 XEi', 'Toyota', 98000, 128000],
  ['Hilux SW4 2.8 SRX Diesel', 'Toyota', 260000, 320000], ['Civic 2.0 EXL', 'Honda', 95000, 125000],
  ['HR-V 1.8 EXL', 'Honda', 92000, 118000], ['Kwid 1.0 Zen', 'Renault', 40000, 52000], ['Sandero 1.0 Life', 'Renault', 45000, 58000],
  ['Compass 2.0 Longitude Flex', 'Jeep', 110000, 140000], ['Renegade 1.8 Sport', 'Jeep', 72000, 92000],
  ['Kicks 1.6 SV CVT', 'Nissan', 82000, 102000], ['Ka 1.0 SE', 'Ford', 39000, 52000], ['Ranger 3.2 XLT 4x4', 'Ford', 145000, 180000],
  ['BMW X1 2.0 Sdrive20i M Sport', 'BMW', 230000, 275000], ['208 1.0 Like', 'Peugeot', 58000, 74000], ['Celta 1.0 Life', 'Chevrolet', 18000, 26000],
  ['Uno 1.0 Way', 'Fiat', 24000, 34000], ['Palio 1.0 Fire', 'Fiat', 21000, 29000],
];
const CORES = ['Branco', 'Prata', 'Preto', 'Cinza', 'Vermelho', 'Azul'];
const CORES_SVG = { Branco: '#e8e8e8', Prata: '#b8bec6', Preto: '#2a2d33', Cinza: '#7a8089', Vermelho: '#c0392b', Azul: '#2e5aa8' };
const EXTRAS = ['Pneus novos', 'Revisado', 'Único dono', 'Laudo cautelar aprovado', 'IPVA 2026 pago', 'Chave reserva e manual', 'Multimídia', 'Câmera de ré', 'Sem detalhes', 'Precisa de polimento'];
const NOMES = ['Paulo', 'Marcos Auto', 'Rafa Veículos', 'Jô Repasse', 'Edu Multimarcas', 'Carlão', 'Fernanda Car', 'Thiago Lojista', 'Beto Seminovos', 'Ana Paula'];

let semente = 42;
const rnd = () => ((semente = (semente * 16807) % 2147483647) / 2147483647);
const escolher = (l) => l[Math.floor(rnd() * l.length)];

function fotoSvg(nome, cor, titulo, n) {
  const c = CORES_SVG[cor] || '#888';
  const fundo = ['#dfe7ef', '#e9e4dc', '#dde8e1', '#e6e1ea'][n % 4];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480">
  <rect width="640" height="480" fill="${fundo}"/><rect y="330" width="640" height="150" fill="#9aa3ad"/>
  <g transform="translate(${70 + (n % 3) * 10},150)">
    <path d="M40 170 L60 110 Q80 60 150 55 L330 50 Q390 50 430 100 L470 120 Q510 128 515 165 L515 190 L30 190 Z" fill="${c}" stroke="#1d1f23" stroke-width="4"/>
    <path d="M150 70 L320 66 Q360 66 395 110 L120 112 Q130 75 150 70Z" fill="#9fc3e6" stroke="#1d1f23" stroke-width="3"/>
    <circle cx="120" cy="190" r="42" fill="#1d1f23"/><circle cx="120" cy="190" r="18" fill="#c8ccd2"/>
    <circle cx="420" cy="190" r="42" fill="#1d1f23"/><circle cx="420" cy="190" r="18" fill="#c8ccd2"/>
  </g>
  <text x="320" y="60" font-family="Arial" font-size="28" text-anchor="middle" fill="#333">${titulo.replace(/&/g, 'e')}</text>
  <text x="320" y="455" font-family="Arial" font-size="18" text-anchor="middle" fill="#fff">foto ${n + 1} (exemplo)</text>
</svg>`;
  writeFileSync(path.join(PASTA_FOTOS, nome), svg);
}

export function criarDemo() {
  if (db.prepare('SELECT COUNT(*) n FROM carros').get().n > 0) return;
  const cfg = lerConfig();

  const grupos = GRUPOS.map((nome, i) => ({ id: `demo${i}@g.us`, nome, tipo: 'grupo', lerInicial: i < 18 }));
  grupos.push({ id: 'meu-adm@g.us', nome: 'adm', tipo: 'meu' }, { id: 'meu-general@g.us', nome: 'General', tipo: 'meu' });
  salvarGrupos(grupos);

  const agora = Date.now();
  const DIA = 86400000;
  for (let i = 0; i < 260; i++) {
    const g = grupos[Math.floor(Math.pow(rnd(), 1.6) * 18)];
    const [modelo, , precoMin, precoMax] = escolher(CARROS);
    const anoBase = 2012 + Math.floor(rnd() * 13);
    const preco = Math.round((precoMin + rnd() * (precoMax - precoMin)) * (0.8 + (anoBase - 2012) * 0.02) / 100) * 100;
    const fipe = Math.round(preco * (1.08 + rnd() * 0.18) / 1000) * 1000;
    const km = Math.round((2025 - anoBase) * (8000 + rnd() * 9000) / 1000) * 1000;
    const cor = escolher(CORES);
    const extras = [escolher(EXTRAS), escolher(EXTRAS)].filter((v, k, a) => a.indexOf(v) === k);
    const texto = `*${modelo}*\n${anoBase}/${anoBase + 1}\n${cor}\n${km.toLocaleString('pt-BR')} km\n\n${extras.join('\n')}\n\nFIPE: ${fipe.toLocaleString('pt-BR')}\n*REPASSE R$ ${preco.toLocaleString('pt-BR')}*\nChama no pv 11 9${Math.floor(1000 + rnd() * 8999)}-${Math.floor(1000 + rnd() * 8999)}`;
    const anuncio = prepararAnuncio(texto, cfg);
    if (!anuncio) continue;

    const diasAtras = Math.floor(Math.pow(rnd(), 1.3) * 30);
    const criado = agora - diasAtras * DIA - Math.floor(rnd() * 10 * 3600000);
    const nFotos = 1 + Math.floor(rnd() * 4);
    const fotos = [];
    for (let n = 0; n < nFotos; n++) {
      const nome = `demo-${i}-${n}.svg`;
      if (!existsSync(path.join(PASTA_FOTOS, nome))) fotoSvg(nome, cor, modelo, n);
      fotos.push(nome);
    }
    const autor = escolher(NOMES);
    const id = inserirCarro({
      ...anuncio, grupo_id: g.id, grupo_nome: g.nome, autor_nome: autor,
      autor_numero: `55119${Math.floor(10000000 + rnd() * 89999999)}`,
      texto_original: texto, fotos, chave_dup: chaveDuplicado(texto) + i, criado_em: criado,
    });

    // decisões
    const r = rnd();
    const decidido = criado + Math.floor((5 + rnd() * 120) * 60000);
    if (diasAtras === 0 && r < 0.55) continue; // novos de hoje
    const quem = rnd() < 0.6 ? 'Pai' : 'Mãe';
    if (r < 0.42) {
      const sub = rnd();
      const status = sub < 0.12 ? 'negociando' : sub < 0.2 ? 'reservado' : 'publicado';
      atualizarCarro(id, {
        status, decidido_em: decidido, publicado_em: decidido + 120000, decidido_por: quem, vezes_anunciado: 1,
        reservado_para: status === 'reservado' ? escolher(['Sr. Antônio', 'Juliana', 'Roberto (sinal R$ 2.000)']) : '',
      });
    } else if (r < 0.55) {
      atualizarCarro(id, {
        status: 'vendido', decidido_em: decidido, publicado_em: decidido + 120000, decidido_por: quem, vendido_por: quem, vezes_anunciado: 1,
        vendido_em: Math.min(agora, decidido + rnd() * 5 * DIA), preco_venda: anuncio.preco_final - (rnd() < 0.4 ? 500 : 0),
      });
      adicionarDespesa(id, 'Vistoria cautelar', 250);
      if (rnd() < 0.6) adicionarDespesa(id, 'Transferência', 180 + Math.round(rnd() * 200));
      if (rnd() < 0.5) adicionarDespesa(id, 'Lavagem', 60);
    } else if (r < 0.92) atualizarCarro(id, { status: 'descartado', decidido_em: decidido, decidido_por: quem });
    if (rnd() < 0.12) {
      const outro = escolher(grupos.slice(0, 18));
      registrarOutroGrupo(id, { nome: outro.nome, autor: escolher(NOMES), numero: '', em: criado + 600000 });
    }
    if (rnd() < 0.06) atualizarCarro(id, { favorito: true });
  }

  const clientes = [
    { nome: 'João da Padaria', telefone: '5511988887777', modelos: 'creta, hr-v, kicks, t-cross', preco_max: 110000, ano_min: 2018, notas: 'Quer SUV automático' },
    { nome: 'Dona Cida', telefone: '5511977776666', modelos: 'onix, hb20, argo', preco_max: 65000, notas: 'Carro pra filha, primeiro carro' },
    { nome: 'Marcos (Uber)', telefone: '5511966665555', modelos: 'corolla, civic', preco_max: 130000, ano_min: 2017, km_max: 120000 },
    { nome: 'Seu Zé', telefone: '5511955554444', modelos: 'strada, saveiro, toro', preco_max: 100000, notas: 'Picape pra trabalho' },
    { nome: 'Fernanda', telefone: '', marca: 'Jeep', preco_max: 150000 },
  ];
  for (const c of clientes) carrosParaCliente(salvarCliente(c).id);
}
