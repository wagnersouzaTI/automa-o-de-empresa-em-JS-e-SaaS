// Testa o leitor de anúncios sem WhatsApp.
// Cole anúncios em exemplos.txt separados por uma linha com ---  e rode: npm run teste
import { readFileSync } from 'node:fs';
import { PADRAO } from '../config.js';
import { prepararAnuncio, montarTexto, formatarReais } from './anuncio.js';

const exemplos = readFileSync(new URL('../exemplos.txt', import.meta.url), 'utf8')
  .split(/^---\s*$/m)
  .map((t) => t.trim())
  .filter(Boolean);

exemplos.forEach((texto, i) => {
  console.log(`\n================ EXEMPLO ${i + 1} ================`);
  const a = prepararAnuncio(texto, PADRAO);
  if (!a) {
    console.log('❌ Não achei preço — esse anúncio seria ignorado.');
    return;
  }
  console.log(`Carro: ${a.titulo} | marca: ${a.marca || '?'} | ano: ${a.ano || '?'} | km: ${a.km ?? '?'} | FIPE: ${a.fipe ? formatarReais(a.fipe) : '?'}`);
  console.log(
    `Preço: ${formatarReais(a.preco_original)} + comissão ${formatarReais(a.comissao)} = ${formatarReais(a.preco_final)}` +
      (a.duvida ? '   ⚠️ conferir preço' : ''),
  );
  console.log('--------------- post ---------------');
  console.log(montarTexto({ ...a, id: 1 }, PADRAO));
});
