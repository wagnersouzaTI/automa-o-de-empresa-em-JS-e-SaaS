// RepasseHub — liga o painel web e o bot do WhatsApp.
//   npm start      -> sistema de verdade (WhatsApp + painel)
//   npm run demo   -> só o painel, com carros de exemplo (não mexe no WhatsApp)
const demo = process.argv.includes('--demo');
if (demo) process.env.PASTA_DADOS = 'dados-demo';

// Esconde o aviso "SQLite is an experimental feature"
const emitirAviso = process.emitWarning;
process.emitWarning = (aviso, ...resto) => {
  if (String(aviso).includes('SQLite')) return;
  return emitirAviso.call(process, aviso, ...resto);
};

const { lerConfig } = await import('./db.js');
const { iniciarServidor, limparFotosAntigas } = await import('./servidor.js');
const whatsapp = await import('./whatsapp.js');

const cfg = lerConfig();
iniciarServidor(cfg.porta);

if (demo) {
  whatsapp.ativarModoDemo();
  const { criarDemo } = await import('./demo.js');
  criarDemo();
  console.log('🧪 MODO DEMONSTRAÇÃO — dados de exemplo em "dados-demo". O WhatsApp não é usado.');
} else {
  await whatsapp.iniciarWhatsApp();
  whatsapp.retomarFila();
  limparFotosAntigas();
  setInterval(limparFotosAntigas, 60 * 60 * 1000);
}
