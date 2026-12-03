// Junta fotos e textos que formam UM carro, aceitando os jeitos comuns de postar:
//
//  A) Foto(s) com a descrição na legenda (álbum com legenda)
//  B) Foto(s) primeiro, depois uma mensagem de texto com a descrição
//  C) Descrição primeiro, depois as fotos
//  (a descrição também pode vir quebrada em mais de uma mensagem)
//
// O que separa um carro do outro é a descrição com PREÇO:
// - em B, as fotos que vieram antes do texto com preço são desse carro;
// - em A, as fotos que chegam junto (poucos segundos) depois da legenda são do mesmo álbum;
// - depois que um carro fecha, a próxima foto já começa um carro novo.

export class Agrupador {
  constructor({
    temPreco,                 // (texto) => boolean
    aoFecharCarro,            // ({ chave, grupo, textos, fotos }) => void
    aoDescartarFotos,         // (fotos) => void
    maxFotos = 10,
    esperaAlbumMs = 6000,     // A: fotos do mesmo álbum depois da legenda
    esperaTextoMs = 10000,    // B: mais pedaços de texto depois do texto com preço
    esperaFotosMs = 120000,   // C: até 2 min esperando a 1ª foto depois de uma descrição sem foto
    limparMs = 180000,        // fotos/textos soltos sem preço são jogados fora depois disso
  }) {
    Object.assign(this, {
      temPreco, aoFecharCarro, aoDescartarFotos, maxFotos,
      esperaAlbumMs, esperaTextoMs, esperaFotosMs, limparMs,
    });
    this.buffers = new Map();
  }

  // Chame na ordem em que as mensagens chegam. foto = caminho do arquivo (ou null).
  adicionar(chave, grupo, { foto = null, texto = '' }) {
    let b = this.buffers.get(chave);
    if (!b) {
      b = { grupo, textos: [], fotos: [], modo: null, semFotoAntes: false, ultimo: null, timer: null };
      this.buffers.set(chave, b);
    }

    // Carro já tem descrição com preço e está só esperando o resto chegar
    if (b.modo === 'legenda') {
      if (foto && !texto) return this.#addFoto(b, foto, chave, this.esperaAlbumMs);
      this.fechar(chave);
      return this.adicionar(chave, grupo, { foto, texto });
    }
    if (b.modo === 'texto') {
      if (!foto && texto) {
        if (b.semFotoAntes && b.fotos.length) { // já tinha fotos: esse texto é de outro carro
          this.fechar(chave);
          return this.adicionar(chave, grupo, { foto, texto });
        }
        b.textos.push(texto);
        return this.#agendar(b, chave, b.semFotoAntes ? this.esperaFotosMs : this.esperaTextoMs);
      }
      // C: depois que as fotos começam a chegar, fecha alguns segundos após a última
      if (foto && !texto && b.semFotoAntes) return this.#addFoto(b, foto, chave, this.esperaAlbumMs);
      this.fechar(chave);
      return this.adicionar(chave, grupo, { foto, texto });
    }

    // Juntando um carro novo
    if (foto) {
      if (b.ultimo === 'texto') b.textos = []; // texto solto antes das fotos ("bom dia")
      b.ultimo = 'foto';
      this.#guardarFoto(b, foto);
      if (texto) {
        b.textos.push(texto);
        if (this.temPreco(b.textos.join('\n'))) {
          b.modo = 'legenda';
          return this.#agendar(b, chave, this.esperaAlbumMs);
        }
      }
    } else if (texto) {
      b.textos.push(texto);
      b.ultimo = 'texto';
      if (this.temPreco(b.textos.join('\n'))) {
        b.modo = 'texto';
        b.semFotoAntes = b.fotos.length === 0;
        // sem foto antes: tira conversa solta ("bom dia") que veio antes da descrição
        if (b.semFotoAntes) b.textos = b.textos.filter((t, i) => i === b.textos.length - 1 || /\d/.test(t));
        return this.#agendar(b, chave, b.semFotoAntes ? this.esperaFotosMs : this.esperaTextoMs);
      }
    }
    this.#agendar(b, chave, this.limparMs);
  }

  fechar(chave) {
    const b = this.buffers.get(chave);
    if (!b) return;
    clearTimeout(b.timer);
    this.buffers.delete(chave);
    if (b.modo) this.aoFecharCarro({ chave, grupo: b.grupo, textos: b.textos, fotos: b.fotos });
    else if (b.fotos.length) this.aoDescartarFotos(b.fotos);
  }

  #addFoto(b, foto, chave, ms) {
    this.#guardarFoto(b, foto);
    this.#agendar(b, chave, ms);
  }

  #guardarFoto(b, foto) {
    if (b.fotos.length < this.maxFotos) b.fotos.push(foto);
    else this.aoDescartarFotos([foto]);
  }

  #agendar(b, chave, ms) {
    clearTimeout(b.timer);
    b.timer = setTimeout(() => this.fechar(chave), ms);
  }
}
