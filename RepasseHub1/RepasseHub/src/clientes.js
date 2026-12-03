// Clientes interessados: vê se um carro combina com o que cada cliente procura.
import { db, linhaParaCarro, registrarCombinacao, listarClientes, limparCombinacoesDoCliente, pegarCliente } from './db.js';

const semAcento = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function anoDoCarro(ano) {
  const m = String(ano || '').match(/(19|20)\d{2}/g);
  return m ? Number(m[m.length - 1]) : null; // ano modelo
}

export function combina(cliente, carro) {
  if (!cliente.ativo) return false;
  const preco = carro.preco_final;
  if (cliente.preco_max && preco > cliente.preco_max) return false;
  if (cliente.preco_min && preco < cliente.preco_min) return false;
  if (cliente.marca && semAcento(cliente.marca) !== semAcento(carro.marca)) return false;
  const ano = anoDoCarro(carro.ano);
  if (cliente.ano_min && ano && ano < cliente.ano_min) return false;
  if (cliente.km_max && carro.km != null && carro.km > cliente.km_max) return false;

  const modelos = String(cliente.modelos || '').split(/[,;\n]/).map((m) => semAcento(m).trim()).filter(Boolean);
  if (modelos.length) {
    const texto = ` ${semAcento(`${carro.titulo} ${carro.texto_original || ''}`).replace(/[^a-z0-9]+/g, ' ')} `;
    const algum = modelos.some((m) => texto.includes(` ${m.replace(/[^a-z0-9]+/g, ' ').trim()} `));
    if (!algum) return false;
  }
  // cliente sem nenhum critério não combina com tudo
  return !!(modelos.length || cliente.marca || cliente.preco_max || cliente.preco_min || cliente.ano_min || cliente.km_max);
}

// Carro novo chegou: devolve os clientes que combinam
export function clientesParaCarro(carro) {
  const achados = [];
  for (const cl of listarClientes()) {
    if (combina(cl, carro) && registrarCombinacao(cl.id, carro.id)) achados.push(cl);
  }
  return achados;
}

// Cliente cadastrado/alterado: procura nos carros dos últimos 30 dias
export function carrosParaCliente(clienteId) {
  const cliente = pegarCliente(clienteId);
  limparCombinacoesDoCliente(clienteId);
  if (!cliente) return 0;
  const carros = db.prepare(`SELECT * FROM carros WHERE status IN ('novo','publicado','negociando') AND criado_em >= ?`)
    .all(Date.now() - 30 * 86400000).map(linhaParaCarro);
  let n = 0;
  for (const c of carros) if (combina(cliente, c) && registrarCombinacao(cliente.id, c.id)) n++;
  return n;
}
