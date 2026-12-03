// ============================================================
//  CONFIGURAÇÕES INICIAIS
//  Usadas só na PRIMEIRA vez que o sistema liga.
//  Depois disso, mude tudo pelo painel: http://localhost:3000 > Configurações
// ============================================================

export const PADRAO = {
  // Porta do painel web
  porta: 3000,

  // Grupos que já começam marcados para leitura (parte do nome).
  // Depois você marca/desmarca os grupos pelo painel, na aba Grupos.
  gruposOrigemIniciais: ['CBRAV'],

  // Sua comunidade e os grupos dela
  minhaComunidade: 'teste',
  grupoAprovacao: 'adm',     // recebe a prévia dos carros e aceita os comandos ok/nao/info
  grupoDestino: 'General',   // onde os carros aprovados são publicados

  // Tabela de comissão (o primeiro "ate" em que o preço couber)
  comissao: [
    { ate: 30000, valor: 1500 },
    { ate: 60000, valor: 2500 },
    { ate: null, valor: 3500 },   // null = sem limite
  ],

  // Faixa que o leitor considera preço de carro
  precoMin: 5000,
  precoMax: 2000000,

  // Linhas do anúncio original que contêm estas palavras são removidas do post
  removerLinhasCom: [
    'chama no pv', 'chamar no pv', 'chama no privado', 'chamar no privado',
    'whatsapp', 'wa.me', 'contato', 'falar com', 'tratar com',
  ],

  assinatura: '📲 Interessou? Chama no privado!',
  mostrarCodigo: true,        // "🔖 Cód. 12" no post
  previaNoGrupoAprovacao: true, // manda cada carro novo no grupo adm também
  exigirFoto: true,
  maxFotos: 10,

  // Intervalo entre publicações (protege o número)
  intervaloMinSeg: 90,
  intervaloMaxSeg: 180,

  // Fotos de carros descartados são apagadas depois de X dias (economiza espaço)
  apagarFotosDescartadosDias: 3,
  // Fotos de carros que nunca foram decididos (ficaram em "Novos") são apagadas depois de X dias
  apagarFotosNovosDias: 10,

  // Carro anunciado há mais de X dias sem vender aparece como "parado" (sugestão de anunciar de novo)
  diasParaReanunciar: 7,

  // Usuários do painel (nome + senha). Vazio = painel abre sem senha.
  // Cadastre pelo painel em Configurações > Quem usa o sistema.
  usuarios: [],
};
