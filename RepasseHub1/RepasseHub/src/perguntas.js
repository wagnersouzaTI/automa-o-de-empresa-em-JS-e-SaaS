// "Perguntar": respostas prontas a partir dos dados (sem IA paga).
import { db, linhaParaCarro, lerConfig, resumoDinheiro, listarClientes } from './db.js';
import { formatarReais } from './anuncio.js';

const DIA = 86400000;
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const inicioDoDia = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

const carros = (sql, ...v) => db.prepare(sql).all(...v).map(linhaParaCarro);

export const PERGUNTAS_PRONTAS = [
  { id: 'hoje', texto: 'Quais carros chegaram hoje?' },
  { id: 'baratos', texto: 'Quais carros estão bem abaixo da FIPE?' },
  { id: 'parados', texto: 'Quais carros anunciados estão parados?' },
  { id: 'grupos', texto: 'Qual grupo me deu mais vendas?' },
  { id: 'mes', texto: 'Quanto ganhamos este mês?' },
  { id: 'clientes', texto: 'Tem carro pros meus clientes?' },
];

export function responder({ id, texto }) {
  switch (id) {
    case 'hoje': {
      const l = carros('SELECT * FROM carros WHERE criado_em >= ? ORDER BY criado_em DESC LIMIT 60', inicioDoDia());
      return { resposta: l.length ? `Hoje chegaram ${l.length} carros. Estes são os mais recentes:` : 'Ainda não chegou nenhum carro hoje.', carros: l.slice(0, 30) };
    }
    case 'baratos': {
      const l = carros(`SELECT * FROM carros WHERE status IN ('novo','publicado','negociando') AND fipe > 0
        AND (fipe - preco_original) * 1.0 / fipe >= 0.15 AND criado_em >= ? ORDER BY (fipe - preco_original) * 1.0 / fipe DESC LIMIT 30`, Date.now() - 15 * DIA);
      return { resposta: l.length ? `Achei ${l.length} carros dos últimos 15 dias com o repasse pelo menos 15% abaixo da FIPE:` : 'Nenhum carro dos últimos 15 dias está 15% ou mais abaixo da FIPE.', carros: l };
    }
    case 'parados': {
      const dias = lerConfig().diasParaReanunciar || 7;
      const l = carros("SELECT * FROM carros WHERE status = 'publicado' AND publicado_em < ? ORDER BY publicado_em ASC LIMIT 60", Date.now() - dias * DIA);
      return { resposta: l.length ? `${l.length} carros estão anunciados há mais de ${dias} dias sem vender. Vale anunciar de novo:` : `Nenhum carro está parado há mais de ${dias} dias. 👍`, carros: l, acao: l.length ? 'parados' : null };
    }
    case 'grupos': {
      const l = db.prepare(`SELECT grupo_nome nome, COUNT(*) vendidos FROM carros WHERE status = 'vendido' AND vendido_em >= ?
        GROUP BY grupo_id ORDER BY vendidos DESC LIMIT 5`).all(Date.now() - 90 * DIA);
      if (!l.length) return { resposta: 'Ainda não tem vendas registradas nos últimos 90 dias.' };
      return { resposta: `Nos últimos 90 dias, os grupos que mais deram vendas foram:\n${l.map((g, i) => `${i + 1}º ${g.nome} — ${g.vendidos} venda${g.vendidos > 1 ? 's' : ''}`).join('\n')}` };
    }
    case 'mes': {
      const r = resumoDinheiro();
      if (!r.quantidade) return { resposta: `Ainda não tem venda registrada este mês.\nComissão a receber dos carros anunciados: ${formatarReais(r.aReceber.v)}.` };
      return { resposta: `Este mês vocês venderam ${r.quantidade} carro${r.quantidade > 1 ? 's' : ''}.\nVendas: ${formatarReais(r.vendas)}\nGastos: ${formatarReais(r.gastos)}\nLucro: ${formatarReais(r.lucro)}\n\nAinda a receber dos anunciados: ${formatarReais(r.aReceber.v)}.`, link: '#/dinheiro' };
    }
    case 'clientes': {
      const l = listarClientes().filter((c) => c.ativo && c.combinando > 0);
      if (!l.length) return { resposta: 'Nenhum cliente tem carro combinando agora. Os avisos aparecem sozinhos quando chegar.', link: '#/clientes' };
      return { resposta: `Tem carro combinando para:\n${l.map((c) => `• ${c.nome} — ${c.combinando} carro${c.combinando > 1 ? 's' : ''}`).join('\n')}\n\nAbra a tela Clientes para ver e mandar para eles.`, link: '#/clientes' };
    }
    default:
      return buscaLivre(texto || '');
  }
}

// Entende frases simples: "onix até 50 mil", "suv 2018", "hilux abaixo de 200 mil"
function buscaLivre(texto) {
  const t = semAcento(texto);
  if (!t.trim()) return { resposta: 'Escreva o que procura. Ex.: "onix até 50 mil" ou "corolla 2019".' };
  const where = ["status IN ('novo','publicado','negociando','reservado')", 'criado_em >= ?'];
  const vals = [Date.now() - 30 * DIA];
  const partes = [];

  let m = t.match(/(?:ate|abaixo de|menos de|max(?:imo)?)\s*(?:r\$\s*)?(\d+(?:[.,]\d+)?)\s*(mil|k)?/);
  if (m) {
    const v = m[2] || Number(m[1].replace(/\./g, '')) < 1000 ? parseFloat(m[1].replace(',', '.')) * 1000 : Number(m[1].replace(/\./g, ''));
    where.push('preco_final <= ?'); vals.push(v); partes.push(`até ${formatarReais(v)}`);
  }
  m = t.match(/(?:acima de|mais de|a partir de)\s*(?:r\$\s*)?(\d+(?:[.,]\d+)?)\s*(mil|k)?/);
  if (m) {
    const v = m[2] || Number(m[1].replace(/\./g, '')) < 1000 ? parseFloat(m[1].replace(',', '.')) * 1000 : Number(m[1].replace(/\./g, ''));
    where.push('preco_final >= ?'); vals.push(v); partes.push(`a partir de ${formatarReais(v)}`);
  }
  m = t.match(/\b(19[89]\d|20[0-4]\d)\b/);
  if (m) { where.push('ano LIKE ?'); vals.push(`%${m[1]}%`); partes.push(`ano ${m[1]}`); }

  const ignorar = new Set(['ate', 'abaixo', 'de', 'menos', 'acima', 'mais', 'partir', 'a', 'o', 'um', 'uma', 'carro', 'carros', 'quero', 'tem', 'algum', 'alguma', 'mil', 'k', 'r', 'por', 'com', 'e', 'do', 'da', 'no', 'na', 'maximo', 'max', 'ano', 'quais', 'qual', 'que']);
  const palavras = t.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((p) => p && !ignorar.has(p) && !/^\d+$/.test(p));
  for (const p of palavras.slice(0, 4)) {
    where.push('(LOWER(titulo) LIKE ? OR LOWER(marca) LIKE ? OR LOWER(texto_original) LIKE ?)');
    vals.push(`%${p}%`, `%${p}%`, `%${p}%`);
    partes.unshift(p);
  }
  const l = carros(`SELECT * FROM carros WHERE ${where.join(' AND ')} ORDER BY preco_final ASC LIMIT 40`, ...vals);
  const oque = partes.length ? `"${partes.join(', ')}"` : 'isso';
  return {
    resposta: l.length ? `Achei ${l.length} carro${l.length > 1 ? 's' : ''} para ${oque} (últimos 30 dias, do mais barato pro mais caro):` : `Não achei carro para ${oque} nos últimos 30 dias.`,
    carros: l,
  };
}
