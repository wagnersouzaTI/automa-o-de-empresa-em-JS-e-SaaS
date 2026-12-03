// RepasseHub — painel (JavaScript puro, sem dependências)

// ======================= utilidades =======================
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const reais = (v) => (v == null || isNaN(v) ? '—' : (v < 0 ? '− ' : '') + 'R$ ' + Math.abs(Math.round(v)).toLocaleString('pt-BR'));
const reaisCurto = (v) => {
  if (v == null || isNaN(v)) return '—';
  if (Math.abs(v) >= 1e6) return 'R$ ' + (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi';
  if (Math.abs(v) >= 1e4) return 'R$ ' + Math.round(v / 1000).toLocaleString('pt-BR') + ' mil';
  return reais(v);
};
const kmFmt = (v) => (v == null ? '—' : v.toLocaleString('pt-BR') + ' km');
const numero = (v) => (v ?? 0).toLocaleString('pt-BR');
const foto = (f) => `/fotos/${encodeURIComponent(f)}`;
const soNumeros = (v) => Number(String(v ?? '').replace(/[^\d]/g, '')) || 0;
const plural = (n, s, p) => `${numero(n)} ${n === 1 ? s : p}`;
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };
const lerGuardado = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

function tempoRel(ts) {
  if (!ts) return '—';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'agora';
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.round(h / 24);
  if (d < 30) return `há ${d} dia${d > 1 ? 's' : ''}`;
  return new Date(ts).toLocaleDateString('pt-BR');
}
const dataHora = (ts) => (ts ? new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
const dataCurta = (ts) => (ts ? new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '—');
const minutosFmt = (m) => (m == null ? '—' : m < 60 ? `${Math.round(m)} min` : m < 1440 ? `${(m / 60).toFixed(1).replace('.', ',')} h` : `${(m / 1440).toFixed(1).replace('.', ',')} dias`);
const linkWhats = (numeroTel, texto) => {
  const n = String(numeroTel || '').replace(/\D/g, '');
  if (!n) return '';
  return `https://wa.me/${n.length <= 11 ? '55' + n : n}?text=${encodeURIComponent(texto)}`;
};

async function api(caminho, { metodo = 'GET', dados } = {}) {
  const r = await fetch(caminho, {
    method: metodo,
    headers: dados ? { 'Content-Type': 'application/json' } : {},
    body: dados ? JSON.stringify(dados) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.login) { mostrarLogin(); throw new Error('Faça login'); }
  if (!r.ok) throw new Error(j.erro || `Erro ${r.status}`);
  return j;
}

function toast(msg, { erro = false, aoClicar, tempo } = {}) {
  const t = document.createElement('div');
  t.className = 'toast' + (erro ? ' erro' : '');
  t.innerHTML = msg;
  t.onclick = () => { aoClicar?.(); t.remove(); };
  $('#toasts').append(t);
  setTimeout(() => t.remove(), tempo || (erro ? 7000 : 4500));
}
const erroToast = (e) => { if (e.message !== 'Faça login') toast(esc(e.message), { erro: true }); };

function modal(html, { largo = false } = {}) {
  $('#modal').className = 'modal' + (largo ? ' largo' : '');
  $('#modal').innerHTML = html;
  $('#modalFundo').classList.add('aberto');
  return $('#modal');
}
function fecharModal() { $('#modalFundo').classList.remove('aberto'); }
$('#modalFundo').addEventListener('click', (e) => { if (e.target.id === 'modalFundo') fecharModal(); });

function perguntar({ titulo, texto = '', campo = null, valor = '', botao = 'Confirmar', classe = 'verde', numerico = true }) {
  return new Promise((resolve) => {
    const m = modal(`
      <h3>${esc(titulo)}</h3>
      ${texto ? `<p>${texto}</p>` : ''}
      ${campo ? `<input class="campo" style="width:100%;font-size:16px" id="mCampo" ${numerico ? 'inputmode="numeric"' : ''} placeholder="${esc(campo)}" value="${esc(valor)}">` : ''}
      <div class="botoes-modal">
        <button class="btn fantasma" id="mNao">Cancelar</button>
        <button class="btn ${classe}" id="mSim">${esc(botao)}</button>
      </div>`);
    const fim = (v) => { fecharModal(); resolve(v); };
    $('#mNao', m).onclick = () => fim(null);
    $('#mSim', m).onclick = () => fim(campo ? $('#mCampo', m).value : true);
    $('#mCampo', m)?.addEventListener('keydown', (e) => { if (e.key === 'Enter') fim($('#mCampo', m).value); });
    setTimeout(() => $('#mCampo', m)?.select(), 30);
  });
}

// ======================= estado global =======================
const G = {
  contagens: {},
  zap: null,
  marcas: [],
  grupos: [],
  rota: '',
  lista: null,
  carroAberto: null,
  clienteAberto: null,
  vistos: new Set(),
  usuario: '',
};

const STATUS_NOME = {
  novo: 'Para decidir', fila: 'Anunciando…', publicado: 'Anunciado', negociando: 'Negociando',
  reservado: 'Reservado', vendido: 'Vendido', descartado: 'Não anunciado',
};
const statusTag = (s) => `<span class="status ${s}">${STATUS_NOME[s] || s}</span>`;
const MARCAS_LISTA = ['Chevrolet', 'Volkswagen', 'Fiat', 'Ford', 'Toyota', 'Honda', 'Hyundai', 'Renault', 'Nissan', 'Jeep', 'Mitsubishi', 'Peugeot', 'Citroën', 'BMW', 'Mercedes-Benz', 'Audi', 'Kia', 'Caoa Chery', 'Volvo', 'Land Rover', 'BYD', 'RAM', 'Suzuki', 'GWM'];

function atualizarContagens(c) {
  if (c) G.contagens = c;
  for (const el of $$('[data-cont]')) {
    const n = G.contagens[el.dataset.cont] || 0;
    el.textContent = n ? (n > 999 ? '999+' : n) : '';
  }
  const novos = G.contagens.novo || 0;
  document.title = novos ? `(${novos}) RepasseHub` : 'RepasseHub';
}

function atualizarZap(z) {
  if (z) G.zap = z;
  z = G.zap;
  if (!z) return;
  const el = $('#zapStatus');
  const demo = (z.erro || '').startsWith('Modo demonstração');
  el.className = 'zap ' + (demo ? 'demo' : z.conectado ? 'on' : 'off');
  let sub;
  if (demo) sub = 'modo demonstração';
  else if (z.conectado) sub = z.publicando || z.fila ? `anunciando… (${z.fila} na fila)` : `conectado${z.numero ? ' • ' + z.numero : ''}`;
  else if (z.qr) sub = 'clique para escanear o QR';
  else sub = z.erro ? 'desconectado' : 'conectando…';
  $('small', el).textContent = sub;
  if (z.qr && !z.conectado) mostrarQr();
  if (z.conectado && $('#modal .qr')) fecharModal();
}

function mostrarQr() {
  const z = G.zap;
  if (!z?.qr) {
    modal(`<h3>WhatsApp</h3><p>${esc(z?.erro || (z?.conectado ? `Conectado${z.numero ? ' ao número ' + z.numero : ''}.` : 'Conectando…'))}</p>
      ${z?.conectado ? `<p>Anuncia em: <b>${esc(z.destinoNome || 'não encontrado')}</b><br>Aprovação em: <b>${esc(z.aprovacaoNome || 'seu chat')}</b></p>` : ''}
      <div class="botoes-modal"><button class="btn" id="mFechar">Fechar</button></div>`);
    $('#mFechar').onclick = fecharModal;
    return;
  }
  const n = z.qr.length;
  let rects = '';
  z.qr.forEach((linha, y) => linha.forEach((v, x) => { if (v) rects += `<rect x="${x + 2}" y="${y + 2}" width="1" height="1"/>`; }));
  modal(`<h3>Conectar o WhatsApp</h3>
    <p>No celular: <b>WhatsApp › ⋮ › Aparelhos conectados › Conectar aparelho</b> e aponte para o código.</p>
    <div class="qr"><svg viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${rects}</g></svg></div>
    <div class="botoes-modal"><button class="btn" id="mFechar">Fechar</button></div>`);
  $('#mFechar').onclick = fecharModal;
}
$('#zapStatus').onclick = mostrarQr;

function desenharUsuario() {
  const box = $('#usuarioBox');
  box.innerHTML = G.usuario ? `<span>👤 ${esc(G.usuario)}</span><button id="btnSair">Sair</button>` : '';
  $('#btnSair')?.addEventListener('click', sair);
}
async function sair() {
  await api('/api/sair', { metodo: 'POST' }).catch(() => {});
  location.reload();
}

async function carregarStatus() {
  const s = await api('/api/status');
  atualizarContagens(s.contagens);
  atualizarZap(s.whatsapp);
  G.marcas = s.marcas;
  G.usuario = s.usuario || '';
  desenharUsuario();
}

async function carregarGruposFiltro() {
  G.grupos = (await api('/api/grupos')).filter((g) => g.tipo !== 'meu');
}

// ======================= login =======================
async function mostrarLogin() {
  const tela = $('#login');
  if (!tela.hidden) return;
  const eu = await fetch('/api/eu').then((r) => r.json()).catch(() => ({ usuarios: [] }));
  tela.hidden = false;
  const escolher = () => {
    tela.innerHTML = `<div class="cartao login-caixa">
      <div class="logo">R</div><h2>RepasseHub</h2><p>Quem está usando?</p>
      <div class="login-nomes">${eu.usuarios.map((n) => `<button class="btn grande" data-nome="${esc(n)}">${esc(n)}</button>`).join('')}</div>
    </div>`;
    $$('[data-nome]', tela).forEach((b) => (b.onclick = () => senha(b.dataset.nome)));
    if (eu.usuarios.length === 1) senha(eu.usuarios[0]);
  };
  const senha = (nome) => {
    tela.innerHTML = `<div class="cartao login-caixa">
      <div class="logo">R</div><h2>Olá, ${esc(nome)}!</h2><p>Digite sua senha</p>
      <input class="campo" type="password" id="lSenha" autocomplete="current-password">
      <label class="lembrar"><input type="checkbox" id="lLembrar" checked> Lembrar neste aparelho</label>
      <button class="btn verde grande" id="lEntrar" style="width:100%">Entrar</button>
      ${eu.usuarios.length > 1 ? '<button class="btn fantasma" id="lVoltar" style="margin-top:8px">← Trocar pessoa</button>' : ''}
      <p id="lErro" style="color:#b42318;margin:12px 0 0"></p>
    </div>`;
    const entrar = async () => {
      const r = await fetch('/api/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nome, senha: $('#lSenha').value, lembrar: $('#lLembrar').checked }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { $('#lErro').textContent = j.erro || 'Não deu certo'; $('#lSenha').select(); return; }
      location.reload();
    };
    $('#lEntrar').onclick = entrar;
    $('#lSenha').onkeydown = (e) => { if (e.key === 'Enter') entrar(); };
    $('#lVoltar')?.addEventListener('click', escolher);
    setTimeout(() => $('#lSenha').focus(), 50);
  };
  escolher();
}

// ======================= rotas =======================
const ROTAS = {
  painel: () => telaPainel(),
  novos: () => telaLista('novos'),
  anunciados: () => telaLista('anunciados'),
  vendidos: () => telaLista('vendidos'),
  descartados: () => telaLista('descartados'),
  todos: () => telaTodos(),
  clientes: () => telaClientes(),
  dinheiro: () => telaDinheiro(),
  perguntar: () => telaPerguntar(),
  grupos: () => telaGrupos(),
  config: () => telaConfig(),
  mais: () => telaMais(),
};

function navegar() {
  const rota = (location.hash.replace(/^#\/?/, '') || 'painel').split('?')[0];
  G.rota = ROTAS[rota] ? rota : 'painel';
  $$('[data-rota]').forEach((a) => a.classList.toggle('ativo', a.dataset.rota === G.rota));
  G.lista = null;
  window.scrollTo(0, 0);
  Promise.resolve(ROTAS[G.rota]()).catch(erroToast);
}
window.addEventListener('hashchange', navegar);

// ======================= início (painel) =======================
let periodo = 30;
async function telaPainel() {
  const c = $('#conteudo');
  const mostrarPassos = lerGuardado('rh_passos') !== 'ok';
  c.innerHTML = `
    <div class="topo">
      <div><h1>Início</h1><p>Resumo do movimento dos últimos dias.</p></div>
      <div class="periodo">${[7, 30, 90].map((d) => `<button data-d="${d}" class="${d === periodo ? 'ativo' : ''}">${d} dias</button>`).join('')}</div>
    </div>
    ${mostrarPassos ? `
    <div class="cartao passos" id="passos">
      <div class="passo"><span class="n">1</span><div><b>Os carros chegam sozinhos</b><small>O sistema pega os carros dos grupos de repasse e coloca em <b>Para decidir</b>.</small></div></div>
      <div class="passo"><span class="n">2</span><div><b>Vocês escolhem</b><small><b>Anunciar</b> manda pro seu grupo com a comissão. <b>Não anunciar</b> deixa de lado.</small></div></div>
      <div class="passo"><span class="n">3</span><div><b>Vendeu? Marque</b><small>Em <b>Anunciados</b>, aperte <b>Vendido</b>. O lucro aparece em <b>Dinheiro</b>.</small></div></div>
      <button class="btn p fantasma" id="passosOk">Entendi ✕</button>
    </div>` : ''}
    <div id="painelCorpo"><div class="carregando">Carregando…</div></div>`;
  $$('.periodo button', c).forEach((b) => (b.onclick = () => { periodo = Number(b.dataset.d); telaPainel(); }));
  $('#passosOk')?.addEventListener('click', () => { guardar('rh_passos', 'ok'); $('#passos').remove(); });

  const [s, novos] = await Promise.all([api(`/api/stats?dias=${periodo}`), api('/api/carros?status=novo&limite=6')]);
  if (G.rota !== 'painel') return;
  const k = s.kpi;
  const ct = G.contagens;
  const aproveitamento = k.recebidos ? Math.round((k.publicados / k.recebidos) * 100) : 0;
  const kpis = [
    ['Para decidir', numero(k.pendentes), 'carros esperando vocês agora', 'var(--ambar)', '#/novos'],
    ['Carros que chegaram', numero(k.recebidos), `uns ${numero(Math.round(k.recebidos / s.dias))} por dia`, '#64748b'],
    ['Anunciados', numero(k.publicados), `${aproveitamento}% dos que chegaram`, 'var(--verde)', '#/anunciados'],
    ['Vendidos', numero(k.vendidos), k.publicados ? `${Math.round((k.vendidos / k.publicados) * 100)}% dos anunciados` : '—', 'var(--roxo)', '#/vendidos'],
    ['Ganho com vendas', reaisCurto(k.lucro_vendidos), 'já descontando os gastos', 'var(--roxo)', '#/dinheiro'],
    ['Comissão a receber', reaisCurto(k.comissao_aberta), 'dos carros anunciados que ainda não venderam', 'var(--verde)', '#/dinheiro'],
    ['Carros parados', numero(ct.parados || 0), 'anunciados há muitos dias — anuncie de novo', 'var(--vermelho)', '#/anunciados?parados'],
    ['Clientes esperando carro', numero(ct.clientes || 0), 'cadastrados em Clientes', '#d97706', '#/clientes'],
    ['Desconto na FIPE', k.media_abaixo_fipe != null ? `${k.media_abaixo_fipe.toFixed(1).replace('.', ',')}%` : '—', 'em média, os repasses vêm abaixo da FIPE', 'var(--azul)'],
    ['Não anunciados', numero(k.descartados), k.recebidos ? `${Math.round((k.descartados / k.recebidos) * 100)}% dos que chegaram` : '—', '#9ca3af', '#/descartados'],
  ];

  const maxG = Math.max(1, ...s.topGrupos.map((g) => g.recebidos));
  const faixas = [['Até 30 mil', s.faixas.ate30], ['30 a 60 mil', s.faixas.de30a60], ['60 a 100 mil', s.faixas.de60a100], ['Acima de 100 mil', s.faixas.acima100]];
  const maxF = Math.max(1, ...faixas.map((f) => f[1] || 0));
  const maxM = Math.max(1, ...s.marcas.map((m) => m.n));

  $('#painelCorpo').innerHTML = `
    <div class="kpis">
      ${kpis.map(([t, v, sub, cor, link]) => `
        <${link ? `a href="${link}"` : 'div'} class="cartao kpi" ${link?.includes('parados') ? 'data-parados="1"' : ''}>
          <small><i class="bolinha" style="background:${cor}"></i>${t}</small>
          <div class="valor num">${v}</div>
          <div class="sub">${sub}</div>
        </${link ? 'a' : 'div'}>`).join('')}
    </div>

    <div class="grade-2">
      <div class="cartao">
        <div class="cartao-cab"><h3>Carros por dia</h3>
          <div class="legenda"><span><i style="background:var(--verde)"></i>Anunciados</span><span><i style="background:#cbd2dc"></i>Não anunciados</span><span><i style="background:var(--ambar)"></i>Para decidir</span></div>
        </div>
        <div class="cartao-corpo grafico">${graficoDias(s.porDia)}</div>
      </div>
      <div class="cartao">
        <div class="cartao-cab"><h3>Para decidir agora</h3><a class="btn p fantasma" href="#/novos">Ver todos →</a></div>
        <div class="cartao-corpo lista-mini">
          ${novos.carros.length ? novos.carros.map(itemMini).join('') : '<div class="vazio" style="padding:30px 0"><div class="grande">🎉</div>Nada para decidir.</div>'}
        </div>
      </div>
    </div>

    <div class="grade-3">
      <div class="cartao">
        <div class="cartao-cab"><h3>Grupos que mais mandam carros</h3></div>
        <div class="cartao-corpo barras-h">
          ${s.topGrupos.map((g) => `
            <div class="barra-h">
              <div class="rot"><span>${esc(g.nome)}</span><span class="num">${g.recebidos} carros • ${g.publicados} anunciados</span></div>
              <div class="trilho"><b style="width:${(g.recebidos / maxG) * 100}%;background:#cfe0fb"></b><b style="width:${(g.publicados / maxG) * 100}%;background:var(--azul)"></b></div>
            </div>`).join('') || '<div class="fraco">Sem dados ainda.</div>'}
        </div>
      </div>
      <div class="cartao">
        <div class="cartao-cab"><h3>Faixa de preço (repasse)</h3></div>
        <div class="cartao-corpo barras-h">
          ${faixas.map(([n, v]) => `
            <div class="barra-h"><div class="rot"><span>${n}</span><span class="num">${v || 0}</span></div>
              <div class="trilho"><b style="width:${((v || 0) / maxF) * 100}%;background:var(--verde)"></b></div></div>`).join('')}
        </div>
      </div>
      <div class="cartao">
        <div class="cartao-cab"><h3>Marcas</h3></div>
        <div class="cartao-corpo barras-h">
          ${s.marcas.map((m) => `
            <div class="barra-h"><div class="rot"><span>${esc(m.marca)}</span><span class="num">${m.n}</span></div>
              <div class="trilho"><b style="width:${(m.n / maxM) * 100}%;background:var(--roxo)"></b></div></div>`).join('') || '<div class="fraco">Sem dados ainda.</div>'}
        </div>
      </div>
    </div>`;
  ligarItensMini($('#painelCorpo'));
  $('[data-parados]')?.addEventListener('click', () => { filtrosSalvos.anunciados = { sub: 'parados' }; });
}

function itemMini(c) {
  return `<div class="item" data-abrir="${c.id}">
    <div class="mini" style="background-image:url('${c.fotos[0] ? foto(c.fotos[0]) : ''}')"></div>
    <div class="meio"><b>${esc(c.titulo)}</b><small><b style="display:inline;color:var(--texto-2)">#${c.id}</b> • ${esc(c.grupo_nome)} • ${tempoRel(c.criado_em)}</small></div>
    <div style="text-align:right"><b class="num">${reais(c.preco_final)}</b><br>${c.status !== 'novo' ? statusTag(c.status) : ''}</div>
  </div>`;
}
function ligarItensMini(el) {
  $$('[data-abrir]', el).forEach((it) => (it.onclick = () => abrirCarro(Number(it.dataset.abrir))));
}

function graficoDias(dias) {
  const L = 720, A = 330, mE = 30, mB = 26, mT = 10;
  const max = Math.max(4, ...dias.map((d) => d.recebidos));
  const passo = Math.ceil(max / 4);
  const topo = passo * 4;
  const larg = (L - mE) / dias.length;
  const bw = Math.max(3, larg * 0.62);
  const y = (v) => mT + (A - mT - mB) * (1 - v / topo);
  let s = `<svg viewBox="0 0 ${L} ${A}" role="img">`;
  for (let i = 0; i <= 4; i++) {
    const v = passo * i;
    s += `<line x1="${mE}" x2="${L}" y1="${y(v)}" y2="${y(v)}" stroke="#eef0f4"/>`;
    s += `<text x="${mE - 6}" y="${y(v) + 4}" font-size="11" text-anchor="end" fill="#9aa3b2">${v}</text>`;
  }
  const cada = Math.ceil(dias.length / 10);
  dias.forEach((d, i) => {
    const x = mE + i * larg + (larg - bw) / 2;
    const resto = Math.max(0, d.recebidos - d.publicados - d.descartados);
    let base = 0;
    for (const [v, cor] of [[d.publicados, '#10b981'], [d.descartados, '#cbd2dc'], [resto, '#f59e0b']]) {
      if (!v) continue;
      s += `<rect x="${x}" y="${y(base + v)}" width="${bw}" height="${y(base) - y(base + v)}" fill="${cor}" rx="2"><title>${d.dia}: ${d.recebidos} chegaram, ${d.publicados} anunciados, ${d.descartados} não anunciados</title></rect>`;
      base += v;
    }
    if (i % cada === 0 || i === dias.length - 1) s += `<text x="${x + bw / 2}" y="${A - 8}" font-size="10.5" text-anchor="middle" fill="#9aa3b2">${d.dia}</text>`;
  });
  return s + '</svg>';
}

// ======================= listas de carros =======================
const LISTAS = {
  novos: {
    status: 'novo', titulo: 'Para decidir',
    desc: 'Estes carros chegaram dos grupos de repasse. Em cada um, aperte <b>Anunciar</b> (vai para o seu grupo, já com a comissão) ou <b>Não anunciar</b>.',
    vazio: ['🎉', 'Nenhum carro para decidir agora. Quando chegar carro nos grupos, ele aparece aqui sozinho.'],
  },
  anunciados: {
    status: 'publicado,fila,negociando,reservado', titulo: 'Anunciados',
    desc: 'Carros que estão no seu grupo para os clientes verem. Conforme a conversa com o cliente, marque <b>Negociando</b>, <b>Reservado</b> ou <b>Vendido</b>.',
    vazio: ['📭', 'Nenhum carro anunciado aqui.'],
    subabas: [['', 'Todos'], ['publicado', 'Anunciados'], ['negociando', '🤝 Negociando'], ['reservado', '📌 Reservados'], ['parados', '⏰ Parados']],
  },
  vendidos: { status: 'vendido', titulo: 'Vendidos', desc: 'Carros que vocês já venderam. Clique num carro para anotar os gastos e ver o lucro.', vazio: ['🏁', 'Nenhuma venda registrada ainda.'] },
  descartados: { status: 'descartado', titulo: 'Não anunciados', desc: 'Carros que vocês preferiram não anunciar. Se mudar de ideia, aperte <b>Voltar</b>.', vazio: ['🗂️', 'Nenhum carro aqui.'] },
};

function filtrosHtml(f, { comStatus = false } = {}) {
  const aberto = filtroAtivo(f) || (f.status && f.status !== 'todos');
  return `
    <div class="cartao filtros ${aberto ? '' : 'recolhido'}" id="filtros">
      <input class="campo busca" id="fQ" placeholder="Buscar carro, grupo ou número (#12)" value="${esc(f.q || '')}">
      <button class="btn btn-filtros" id="fAbrir" type="button">⚙ Filtros</button>
      ${comStatus ? `<select class="campo" id="fStatus">
        <option value="todos">Todas as situações</option>
        ${Object.entries(STATUS_NOME).filter(([k]) => k !== 'fila').map(([k, v]) => `<option value="${k}" ${f.status === k ? 'selected' : ''}>${v}</option>`).join('')}
      </select>` : ''}
      <select class="campo" id="fGrupo"><option value="">Todos os grupos</option>
        ${G.grupos.filter((g) => g.ler || g.recebidos).map((g) => `<option value="${esc(g.id)}" ${f.grupo === g.id ? 'selected' : ''}>${esc(g.nome)}</option>`).join('')}
      </select>
      <select class="campo" id="fMarca"><option value="">Todas as marcas</option>
        ${G.marcas.map((m) => `<option ${f.marca === m.marca ? 'selected' : ''}>${esc(m.marca)}</option>`).join('')}
      </select>
      <input class="campo preco" id="fMin" inputmode="numeric" placeholder="Preço mín." value="${f.min || ''}">
      <input class="campo preco" id="fMax" inputmode="numeric" placeholder="Preço máx." value="${f.max || ''}">
      <select class="campo" id="fOrdem">
        <option value="recentes">Mais recentes</option><option value="antigos">Mais antigos</option>
        <option value="menor_preco">Menor preço</option><option value="maior_preco">Maior preço</option>
        <option value="fipe">Mais abaixo da FIPE</option>
      </select>
      <button class="btn fantasma p" id="fFav" title="Só favoritos">${f.favorito ? '★ Favoritos' : '☆ Favoritos'}</button>
    </div>`;
}
const filtroAtivo = (f) => !!(f.q || f.grupo || f.marca || f.min || f.max || f.favorito);

function ligarFiltros(f, recarregar) {
  let t;
  const ler = () => {
    f.q = $('#fQ').value.trim();
    f.grupo = $('#fGrupo').value;
    f.marca = $('#fMarca').value;
    f.min = soNumeros($('#fMin').value) || '';
    f.max = soNumeros($('#fMax').value) || '';
    f.ordem = $('#fOrdem').value;
    if ($('#fStatus')) f.status = $('#fStatus').value;
    recarregar();
  };
  $('#fOrdem').value = f.ordem || 'recentes';
  $('#fAbrir').onclick = () => $('#filtros').classList.toggle('recolhido');
  $('#fQ').oninput = () => { clearTimeout(t); t = setTimeout(ler, 300); };
  for (const id of ['#fGrupo', '#fMarca', '#fOrdem', '#fStatus']) if ($(id)) $(id).onchange = ler;
  for (const id of ['#fMin', '#fMax']) $(id).onchange = ler;
  $('#fFav').onclick = () => { f.favorito = !f.favorito; $('#fFav').textContent = f.favorito ? '★ Favoritos' : '☆ Favoritos'; recarregar(); };
}

function consulta(f, status, offset, limite) {
  const p = new URLSearchParams({ status, limite, offset, ordem: f.ordem || 'recentes' });
  for (const k of ['q', 'grupo', 'marca', 'min', 'max']) if (f[k]) p.set(k, f[k]);
  if (f.favorito) p.set('favorito', '1');
  if (f.sub === 'parados') { p.set('parados', '1'); p.set('status', 'publicado'); if (!f.ordem) p.set('ordem', 'parados'); }
  return `/api/carros?${p}`;
}

const filtrosSalvos = {};

async function telaLista(qual) {
  const def = LISTAS[qual];
  if (location.hash.includes('?parados')) filtrosSalvos.anunciados = { sub: 'parados' };
  const f = (filtrosSalvos[qual] ||= {});
  const L = (G.lista = { qual, def, f, carros: [], total: 0, selecionados: new Set() });
  L.statusEfetivo = () => (f.sub === 'parados' ? 'publicado' : f.sub || def.status);
  $('#conteudo').innerHTML = `
    <div class="topo"><div><h1>${def.titulo}</h1><p>${def.desc}</p></div><div class="acoes-topo" id="acoesTopo"></div></div>
    <div id="avisoParados"></div>
    ${def.subabas ? `<div class="subabas" id="subabas"></div>` : ''}
    ${filtrosHtml(f)}
    <div id="selecao"></div>
    <div id="lista"><div class="carregando">Carregando…</div></div>`;
  ligarFiltros(f, () => carregar(true));

  const desenharSubabas = () => {
    if (!def.subabas) return;
    const parados = G.contagens.parados || 0;
    $('#subabas').innerHTML = def.subabas.map(([k, n]) => {
      const qtd = k === 'parados' ? parados : k ? G.contagens[k] : G.contagens.anunciados;
      return `<button data-sub="${k}" class="${(f.sub || '') === k ? 'ativo' : ''} ${k === 'parados' && parados ? 'alerta' : ''}">${n}${qtd ? ` (${qtd})` : ''}</button>`;
    }).join('');
    $$('#subabas button').forEach((b) => (b.onclick = () => { f.sub = b.dataset.sub; desenharSubabas(); carregar(true); }));
    const dias = '';
    $('#avisoParados').innerHTML = parados && f.sub !== 'parados'
      ? `<div class="aviso-barra"><span>⏰ <b>${plural(parados, 'carro está', 'carros estão')}</b> anunciado${parados > 1 ? 's' : ''} há muitos dias sem vender. Anunciar de novo ajuda o carro a aparecer pros clientes.${dias}</span><button class="btn p" id="verParados">Ver parados</button></div>` : '';
    $('#verParados')?.addEventListener('click', () => { f.sub = 'parados'; desenharSubabas(); carregar(true); });
  };
  L.desenharSubabas = desenharSubabas;
  desenharSubabas();

  async function carregar(doZero) {
    const offset = doZero ? 0 : L.carros.length;
    const r = await api(consulta(f, L.statusEfetivo(), offset, 48));
    if (G.lista !== L) return;
    L.total = r.total;
    L.carros = doZero ? r.carros : L.carros.concat(r.carros);
    r.carros.forEach((c) => G.vistos.add(c.id));
    if (doZero) L.selecionados.clear();
    desenharLista();
  }
  L.carregarMais = () => carregar(false);
  await carregar(true);
}

const podeSelecionar = (L) => L && (L.qual === 'novos' || (L.qual === 'anunciados' && L.f.sub === 'parados'));

function desenharLista() {
  const L = G.lista;
  if (!L || !L.def) return;
  const el = $('#lista');
  if (!L.carros.length) {
    const v = L.f.sub === 'parados' ? ['👍', 'Nenhum carro parado. Todos foram anunciados há pouco tempo.'] : L.def.vazio;
    el.innerHTML = `<div class="vazio"><div class="grande">${v[0]}</div>${v[1]}</div>`;
  } else {
    el.innerHTML = `<div class="grade-carros">${L.carros.map(cardHtml).join('')}</div>
      ${L.carros.length < L.total ? `<div class="mais"><button class="btn" id="maisBtn">Carregar mais (${L.total - L.carros.length})</button></div>` : ''}`;
    $('#maisBtn')?.addEventListener('click', L.carregarMais);
    $$('.carro', el).forEach(ligarCard);
  }
  desenharSelecao();
  $('#acoesTopo').innerHTML = `<span class="fraco num">${plural(L.total, 'carro', 'carros')}</span>`;
}

function botoesCard(c) {
  const b = (acao, txt, cls = '') => `<button class="btn ${cls}" data-acao="${acao}">${txt}</button>`;
  switch (c.status) {
    case 'novo': return b('descartar', '✕ Não anunciar', 'vermelho') + b('publicar', '✓ Anunciar', 'verde');
    case 'fila': return '<button class="btn" disabled style="grid-column:span 2">⏳ Anunciando… aguarde</button>';
    case 'publicado': return (c.parado ? b('reanunciar', '📣 Anunciar de novo') : b('negociando', '🤝 Negociando')) + b('vendido', '✓ Vendido', 'azul');
    case 'negociando': return b('reservado', '📌 Reservar') + b('vendido', '✓ Vendido', 'azul');
    case 'reservado': return b('voltar_anunciado', '↺ Liberar') + b('vendido', '✓ Vendido', 'azul');
    case 'vendido': return `<button class="btn" data-acao="voltar_anunciado" style="grid-column:span 2">↺ Desfazer venda</button>`;
    case 'descartado': return b('reabrir', '↺ Voltar') + b('publicar', '✓ Anunciar', 'verde');
    default: return '';
  }
}

function cardHtml(c) {
  const L = G.lista;
  const sel = L?.selecionados?.has(c.id);
  const fipeTag = c.abaixo_fipe != null
    ? `<span class="fipe-tag ${c.abaixo_fipe < 0 ? 'acima' : ''}">${c.abaixo_fipe >= 0 ? `${String(c.abaixo_fipe).replace('.', ',')}% abaixo FIPE` : 'acima da FIPE'}</span>` : '';
  const selecionavel = podeSelecionar(L) && ['novo', 'publicado'].includes(c.status);
  return `
    <article class="carro ${sel ? 'selecionado' : ''}" data-id="${c.id}">
      <div class="foto" style="background-image:url('${c.fotos[0] ? foto(c.fotos[0]) : ''}')">
        ${fipeTag}
        ${selecionavel ? `<span class="check" title="Marcar">✓</span>` : ''}
        ${c.fotos.length > 1 ? `<span class="qtd">📷 ${c.fotos.length}</span>` : ''}
      </div>
      <div class="corpo">
        <h4>${esc(c.titulo || 'Sem título')}</h4>
        <div class="chips">
          ${c.status !== 'novo' ? statusTag(c.status) : ''}
          ${c.ano ? `<span class="chip">${esc(c.ano)}</span>` : ''}
          ${c.km != null ? `<span class="chip">${kmFmt(c.km)}</span>` : ''}
          ${c.marca ? `<span class="chip">${esc(c.marca)}</span>` : ''}
        </div>
        <div class="chips" style="margin-top:6px">
          <span class="chip grupo" title="Grupo de onde veio">📍 ${esc(c.grupo_nome)}</span>
          ${c.outros_grupos.length ? `<span class="chip outros" title="${esc(c.outros_grupos.map((o) => o.nome).join(', '))}">+${c.outros_grupos.length} grupo${c.outros_grupos.length > 1 ? 's' : ''}</span>` : ''}
          ${c.qtd_clientes ? `<span class="chip cliente">🔔 ${plural(c.qtd_clientes, 'cliente quer', 'clientes querem')}</span>` : ''}
          ${c.parado ? `<span class="chip parado">⏰ parado há ${c.dias_anunciado} dias</span>` : ''}
          ${c.status === 'reservado' && c.reservado_para ? `<span class="chip reserva">📌 ${esc(c.reservado_para)}</span>` : ''}
          ${c.duvida ? `<span class="chip duvida">⚠ conferir preço</span>` : ''}
          ${c.erro ? `<span class="chip erro" title="${esc(c.erro)}">⚠ erro</span>` : ''}
        </div>
        <div class="precos">
          <div class="final num">${reais(c.status === 'vendido' && c.preco_venda ? c.preco_venda : c.preco_final)}</div>
          <div class="orig num">${c.status === 'vendido' && c.lucro != null ? `lucro <b>${reais(c.lucro)}</b>` : `repasse ${reais(c.preco_original)}<br><b>+${reais(c.preco_final - c.preco_original)}</b>`}</div>
        </div>
      </div>
      <div class="rodape">
        <span><b style="color:var(--texto);font-size:13px">#${c.id}</b> • ${tempoRel(c.criado_em)}</span>
        <button class="estrela ${c.favorito ? 'on' : ''}" data-acao="favorito" title="Favorito">★</button>
      </div>
      <div class="botoes">${botoesCard(c)}</div>
    </article>`;
}

function ligarCard(el) {
  const id = Number(el.dataset.id);
  $('.foto', el).onclick = (e) => { if (!e.target.classList.contains('check')) abrirCarro(id); };
  $('.corpo', el).onclick = () => abrirCarro(id);
  $('.check', el)?.addEventListener('click', (e) => {
    e.stopPropagation();
    const s = G.lista.selecionados;
    s.has(id) ? s.delete(id) : s.add(id);
    el.classList.toggle('selecionado', s.has(id));
    desenharSelecao();
  });
  $$('[data-acao]', el).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); acao(id, b.dataset.acao); }));
}

function desenharSelecao() {
  const L = G.lista;
  const el = $('#selecao');
  if (!el || !L) return;
  const n = L.selecionados.size;
  if (!podeSelecionar(L) || !L.carros.length) { el.innerHTML = ''; return; }
  const parados = L.f.sub === 'parados';
  if (!n) {
    el.innerHTML = `<div style="margin:-4px 0 10px"><button class="btn p fantasma" id="selTodos">☐ Marcar todos</button></div>`;
    $('#selTodos').onclick = () => { L.carros.forEach((c) => ['novo', 'publicado'].includes(c.status) && L.selecionados.add(c.id)); desenharLista(); };
    return;
  }
  el.innerHTML = `<div class="selecao-barra"><b>${plural(n, 'marcado', 'marcados')}</b><span style="flex:1"></span>
    <button class="btn p" id="selLimpar">Desmarcar</button>
    ${parados ? '<button class="btn p verde" id="selRe">📣 Anunciar de novo</button>'
      : '<button class="btn p" id="selDesc">✕ Não anunciar</button><button class="btn p verde" id="selPub">✓ Anunciar todos</button>'}</div>`;
  $('#selLimpar').onclick = () => { L.selecionados.clear(); desenharLista(); };
  $('#selDesc')?.addEventListener('click', () => emMassa('descartar'));
  $('#selPub')?.addEventListener('click', () => emMassa('publicar'));
  $('#selRe')?.addEventListener('click', () => emMassa('reanunciar'));
}

async function emMassa(qual) {
  const L = G.lista;
  const ids = [...L.selecionados];
  if (qual !== 'descartar') {
    const ok = await perguntar({
      titulo: `${qual === 'reanunciar' ? 'Anunciar de novo' : 'Anunciar'} ${plural(ids.length, 'carro', 'carros')}?`,
      texto: 'Eles vão para o seu grupo um de cada vez, com alguns minutos entre eles, para o WhatsApp não bloquear o número.',
      botao: 'Anunciar',
    });
    if (!ok) return;
  }
  try {
    const r = await api('/api/carros/acao-em-massa', { metodo: 'POST', dados: { ids, acao: qual } });
    const erros = r.resultados.filter((x) => x.erro);
    if (erros.length) toast(`${erros.length} não deram certo: ${esc(erros[0].erro)}`, { erro: true });
    else toast(qual === 'descartar' ? `${plural(ids.length, 'carro marcado', 'carros marcados')} como não anunciado` : `✓ ${plural(ids.length, 'carro vai', 'carros vão')} ser anunciado${ids.length > 1 ? 's' : ''}`);
  } catch (e) { erroToast(e); }
  L.selecionados.clear();
  navegar();
}

async function acao(id, qual, extra = {}) {
  try {
    const c = G.lista?.carros?.find((x) => x.id === id) || (G.carroAberto?.id === id ? G.carroAberto : null);
    if (qual === 'vendido' && extra.preco_venda === undefined) {
      const v = await perguntar({ titulo: 'Marcar como vendido', texto: 'Por quanto foi vendido? (pode deixar o valor anunciado)', campo: 'Valor da venda', valor: c ? c.preco_final : '', botao: 'Salvar venda', classe: 'azul' });
      if (v === null) return;
      extra.preco_venda = soNumeros(v) || null;
    }
    if (qual === 'reservado' && extra.para === undefined) {
      const v = await perguntar({ titulo: 'Reservar carro', texto: 'Para quem está reservado? (pode deixar em branco)', campo: 'Ex.: Sr. Antônio — deu sinal de R$ 1.000', botao: 'Reservar', classe: 'azul', numerico: false });
      if (v === null) return;
      extra.para = v;
    }
    if (qual === 'voltar_anunciado' && c?.status === 'vendido') {
      if (!(await perguntar({ titulo: 'Desfazer a venda?', texto: 'O carro volta para Anunciados.', botao: 'Desfazer', classe: 'vermelho' }))) return;
    }
    const r = await api(`/api/carros/${id}/acao`, { metodo: 'POST', dados: { acao: qual, ...extra } });
    const msgs = {
      publicar: '✓ Vai ser anunciado no seu grupo', reanunciar: '📣 Vai ser anunciado de novo', descartar: 'Marcado como não anunciado',
      vendido: '✓ Venda registrada', reabrir: 'Voltou para decidir', negociando: '🤝 Marcado como negociando',
      reservado: '📌 Carro reservado', voltar_anunciado: 'Voltou para anunciados',
    };
    if (msgs[qual]) toast(`#${id} — ${msgs[qual]}`);
    if (r.carro) aplicarCarro(r.carro);
  } catch (e) {
    erroToast(e);
  }
}

function removerDaLista(id) {
  const L = G.lista;
  if (!L?.carros) return;
  const i = L.carros.findIndex((c) => c.id === id);
  if (i < 0) return;
  L.carros.splice(i, 1);
  L.total = Math.max(0, L.total - 1);
  L.selecionados.delete(id);
  const el = $(`.carro[data-id="${id}"]`);
  if (el) { el.classList.add('saindo'); setTimeout(() => desenharLista(), 220); } else desenharLista();
}

// Atualiza a tela quando um carro muda (pela própria tela ou pelo WhatsApp)
function aplicarCarro(c) {
  const L = G.lista;
  if (G.carroAberto?.id === c.id) abrirCarro(c.id, { manterFoto: true });
  if (L?.def) {
    let pertence = L.statusEfetivo().split(',').includes(c.status);
    if (L.f.sub === 'parados') pertence = pertence && c.parado;
    const i = L.carros.findIndex((x) => x.id === c.id);
    if (i >= 0 && !pertence) removerDaLista(c.id);
    else if (i >= 0) {
      L.carros[i] = c;
      const el = $(`.carro[data-id="${c.id}"]`);
      if (el) { el.outerHTML = cardHtml(c); ligarCard($(`.carro[data-id="${c.id}"]`)); }
    } else if (pertence && !filtroAtivo(L.f) && (L.f.ordem || 'recentes') === 'recentes' && L.qual === 'novos') {
      L.carros.unshift(c);
      L.total++;
      desenharLista();
      $(`.carro[data-id="${c.id}"]`)?.classList.add('novo-chegou');
    }
    L.desenharSubabas?.();
  }
  if (L?.qual === 'todos') {
    const tr = $(`tr[data-id="${c.id}"]`);
    if (tr) { tr.outerHTML = linhaTabela(c); ligarLinhas(); }
  }
}

// ======================= todos (tabela) =======================
async function telaTodos() {
  const f = (filtrosSalvos.todos ||= { status: 'todos' });
  const L = (G.lista = { qual: 'todos', f, carros: [], total: 0, selecionados: new Set() });
  $('#conteudo').innerHTML = `
    <div class="topo"><div><h1>Todos os carros</h1><p>Histórico completo: de qual grupo veio cada carro e o que foi feito com ele.</p></div>
      <div class="acoes-topo"><span class="fraco num" id="totalTodos"></span></div></div>
    ${filtrosHtml(f, { comStatus: true })}
    <div class="cartao tabela-wrap" id="lista"><div class="carregando">Carregando…</div></div>`;
  ligarFiltros(f, () => carregar(true));
  await carregar(true);

  async function carregar(doZero) {
    const offset = doZero ? 0 : L.carros.length;
    const r = await api(consulta(f, f.status || 'todos', offset, 100));
    if (G.lista !== L) return;
    L.total = r.total;
    L.carros = doZero ? r.carros : L.carros.concat(r.carros);
    $('#totalTodos').textContent = plural(L.total, 'carro', 'carros');
    $('#lista').innerHTML = L.carros.length ? `
      <table>
        <thead><tr><th>Carro</th><th>Situação</th><th>Veio do grupo</th><th>Quem postou</th><th class="direita">Repasse</th><th class="direita">Nosso preço</th><th class="direita">FIPE</th><th>Chegou</th></tr></thead>
        <tbody>${L.carros.map(linhaTabela).join('')}</tbody>
      </table>
      ${L.carros.length < L.total ? `<div class="mais" style="padding-bottom:16px"><button class="btn" id="maisBtn">Carregar mais (${L.total - L.carros.length})</button></div>` : ''}`
      : '<div class="vazio"><div class="grande">🔎</div>Nenhum carro com esses filtros.</div>';
    $('#maisBtn')?.addEventListener('click', () => carregar(false));
    ligarLinhas();
  }
}

function linhaTabela(c) {
  return `<tr class="clicavel" data-id="${c.id}">
    <td><div class="com-mini"><div class="mini" style="background-image:url('${c.fotos[0] ? foto(c.fotos[0]) : ''}')"></div>
      <div><b>${c.favorito ? '★ ' : ''}${esc(c.titulo)}</b><small><b>#${c.id}</b>${c.ano ? ' • ' + esc(c.ano) : ''}${c.km != null ? ' • ' + kmFmt(c.km) : ''}</small></div></div></td>
    <td>${statusTag(c.status)}${c.qtd_clientes ? ` <span class="chip cliente">🔔 ${c.qtd_clientes}</span>` : ''}</td>
    <td>${esc(c.grupo_nome)}${c.outros_grupos.length ? ` <span class="chip outros">+${c.outros_grupos.length}</span>` : ''}</td>
    <td>${esc(c.autor_nome || '—')}<br><small class="fraco">${esc(c.autor_numero_formatado || '')}</small></td>
    <td class="direita num">${reais(c.preco_original)}</td>
    <td class="direita num"><b>${reais(c.status === 'vendido' && c.preco_venda ? c.preco_venda : c.preco_final)}</b></td>
    <td class="direita num">${c.fipe ? reais(c.fipe) : '—'}</td>
    <td class="fraco">${tempoRel(c.criado_em)}</td>
  </tr>`;
}
function ligarLinhas() {
  $$('tr.clicavel[data-id]').forEach((tr) => (tr.onclick = () => abrirCarro(Number(tr.dataset.id))));
}

// ======================= gaveta: detalhes do carro =======================
let fotoAtual = 0;
async function abrirCarro(id, { manterFoto = false } = {}) {
  try {
    G.carroAberto = await api(`/api/carros/${id}`);
  } catch (e) {
    return erroToast(e);
  }
  G.clienteAberto = null;
  if (!manterFoto) fotoAtual = 0;
  document.body.classList.add('gaveta-aberta');
  $('#gaveta').setAttribute('aria-hidden', 'false');
  desenharGaveta();
}
function fecharGaveta() {
  document.body.classList.remove('gaveta-aberta');
  $('#gaveta').setAttribute('aria-hidden', 'true');
  G.carroAberto = null;
  G.clienteAberto = null;
}
$('#gavetaFundo').onclick = fecharGaveta;
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if ($('#modalFundo').classList.contains('aberto')) fecharModal(); else fecharGaveta(); }
  if (G.carroAberto && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
    if (e.key === 'ArrowRight') mudarFoto(1);
    if (e.key === 'ArrowLeft') mudarFoto(-1);
  }
});
function mudarFoto(d) {
  const n = G.carroAberto?.fotos.length || 0;
  if (n < 2) return;
  fotoAtual = (fotoAtual + d + n) % n;
  desenharGaveta();
}

function botoesGaveta(c) {
  const b = (a, txt, cls = '') => `<button class="btn grande ${cls}" data-a="${a}">${txt}</button>`;
  switch (c.status) {
    case 'novo': return b('descartar', '✕ Não anunciar', 'vermelho') + b('publicar', '✓ Anunciar', 'verde');
    case 'fila': return '<button class="btn grande" disabled>⏳ Anunciando… aguarde</button>';
    case 'publicado': return b('negociando', '🤝 Negociando') + b('reservado', '📌 Reservar') + b('vendido', '✓ Vendido', 'azul');
    case 'negociando': return b('voltar_anunciado', '↺ Parou de negociar') + b('reservado', '📌 Reservar') + b('vendido', '✓ Vendido', 'azul');
    case 'reservado': return b('voltar_anunciado', '↺ Liberar reserva') + b('vendido', '✓ Vendido', 'azul');
    case 'vendido': return b('voltar_anunciado', '↺ Desfazer venda');
    case 'descartado': return b('reabrir', '↺ Voltar para decidir') + b('publicar', '✓ Anunciar', 'verde');
    default: return '';
  }
}

function desenharGaveta() {
  const c = G.carroAberto;
  if (!c) return;
  const g = $('#gaveta');
  const rolagem = $('.gaveta-corpo', g)?.scrollTop || 0;
  const waLojista = linkWhats(c.autor_numero, `Olá! Vi o ${c.titulo} no grupo ${c.grupo_nome}. Ainda está disponível?`);
  const mostraDinheiro = !['novo', 'descartado'].includes(c.status);
  const comissao = c.preco_final - c.preco_original;
  const valorVenda = c.preco_venda || c.preco_final;

  g.innerHTML = `
    <div class="gaveta-cab">
      <button class="btn fantasma p" id="gFechar">✕</button>
      <h2><span style="color:var(--verde-escuro)">#${c.id}</span> ${esc(c.titulo)}</h2>
      <button class="estrela ${c.favorito ? 'on' : ''}" id="gFav" title="Favorito" style="font-size:20px">★</button>
      ${statusTag(c.status)}
    </div>
    <div class="gaveta-corpo">
      ${c.erro ? `<div class="aviso-barra">⚠ ${esc(c.erro)}</div>` : ''}
      ${c.parado ? `<div class="aviso-barra"><span>⏰ Anunciado há ${c.dias_anunciado} dias sem vender.</span><button class="btn p verde" data-a="reanunciar">📣 Anunciar de novo</button></div>` : ''}
      ${c.status === 'reservado' ? `<div class="aviso-barra" style="background:#fdf0f7;border-color:#f6c9df;color:#9d174d"><span>📌 Reservado${c.reservado_para ? ` para <b>${esc(c.reservado_para)}</b>` : ''}</span></div>` : ''}
      <div class="galeria-principal" style="background-image:url('${c.fotos[fotoAtual] ? foto(c.fotos[fotoAtual]) : ''}')">
        ${c.fotos.length > 1 ? `<button class="seta esq" id="gAnt">‹</button><button class="seta dir" id="gProx">›</button>` : ''}
        ${!c.fotos.length ? '<div class="vazio">Sem fotos</div>' : ''}
      </div>
      ${c.fotos.length > 1 ? `<div class="miniaturas">${c.fotos.map((f, i) => `<div class="${i === fotoAtual ? 'ativa' : ''}" data-i="${i}" style="background-image:url('${foto(f)}')"></div>`).join('')}</div>` : ''}
      ${c.fotos_apagadas ? '<small class="fraco">As outras fotos foram apagadas automaticamente para economizar espaço.</small>' : ''}

      <div class="bloco info-grade">
        <div><small>Ano</small><b>${esc(c.ano || '—')}</b></div>
        <div><small>Km</small><b class="num">${kmFmt(c.km)}</b></div>
        <div><small>Marca</small><b>${esc(c.marca || '—')}</b></div>
        <div><small>FIPE</small><b class="num">${c.fipe ? reais(c.fipe) : '—'}</b></div>
        <div><small>Repasse x FIPE</small><b class="num" style="color:${c.abaixo_fipe > 0 ? 'var(--verde-escuro)' : 'inherit'}">${c.abaixo_fipe != null ? `${String(c.abaixo_fipe).replace('.', ',')}% ${c.abaixo_fipe >= 0 ? 'abaixo' : 'acima'}` : '—'}</b></div>
        <div><small>Chegou</small><b>${tempoRel(c.criado_em)}</b></div>
      </div>

      ${c.clientes.length ? `
      <div class="bloco">
        <h5>🔔 Clientes que procuram este carro</h5>
        <div class="gastos">
          ${c.clientes.map((cl) => {
            const wa = linkWhats(cl.telefone, `Olá ${cl.nome.split(' ')[0]}! Chegou um carro que combina com o que você procura:\n\n${c.texto_post}`);
            return `<div class="gasto"><span><b>${esc(cl.nome)}</b>${cl.telefone ? ` <small class="fraco">${esc(cl.telefone)}</small>` : ''}</span>
              ${wa ? `<a class="btn p verde" href="${wa}" target="_blank" rel="noopener">💬 Mandar pro cliente</a>` : '<small class="fraco">sem telefone</small>'}</div>`;
          }).join('')}
        </div>
      </div>` : ''}

      <div class="bloco">
        <h5>Preço</h5>
        ${c.duvida ? '<div class="aviso-barra">⚠ O anúncio tinha mais de um valor. Confira se o preço do repasse está certo.</div>' : ''}
        <div class="preco-box">
          <div><label>Preço do repasse (do grupo)</label><div class="campo num" style="background:#f6f7f9;font-weight:700;font-size:16px">${reais(c.preco_original)}</div></div>
          <div><label>Nosso preço (com comissão)</label><input class="campo num" id="gPreco" inputmode="numeric" value="${c.preco_final}"></div>
        </div>
        <small class="fraco">Comissão: <b class="num" id="gComissao">${reais(comissao)}</b></small>
      </div>

      ${mostraDinheiro ? `
      <div class="bloco">
        <h5>💰 Gastos e lucro deste carro</h5>
        <div class="gastos">
          ${c.despesas.length ? c.despesas.map((d) => `<div class="gasto"><span>${esc(d.descricao)}</span><span><b class="num">${reais(d.valor)}</b> <button data-apagar-gasto="${d.id}" title="Apagar">✕</button></span></div>`).join('') : '<small class="fraco">Nenhum gasto anotado. Anote vistoria, transferência, lavagem… para ver o lucro de verdade.</small>'}
        </div>
        <div class="chips-acao">
          ${['Vistoria', 'Transferência', 'Lavagem', 'Frete', 'Mecânico', 'Outro'].map((n) => `<button class="btn p" data-gasto="${n}">+ ${n}</button>`).join('')}
        </div>
        <div class="conta">
          ${c.status === 'vendido'
            ? `<div><span>Vendido por</span><span class="num">${reais(valorVenda)}</span></div>
               <div><span>Pago no repasse</span><span class="num">− ${reais(c.preco_original)}</span></div>
               <div><span>Gastos</span><span class="num">− ${reais(c.total_gastos)}</span></div>
               <div class="total ${c.lucro >= 0 ? 'positivo' : 'negativo'}"><span>Lucro</span><span class="num">${reais(c.lucro)}</span></div>`
            : `<div><span>Comissão prevista</span><span class="num">${reais(comissao)}</span></div>
               <div><span>Gastos</span><span class="num">− ${reais(c.total_gastos)}</span></div>
               <div class="total ${comissao - c.total_gastos >= 0 ? 'positivo' : 'negativo'}"><span>Lucro previsto</span><span class="num">${reais(comissao - c.total_gastos)}</span></div>`}
        </div>
      </div>` : ''}

      <div class="bloco">
        <h5>De onde veio</h5>
        <div class="origem">
          <div class="linha"><span>Veio do grupo</span><b>${esc(c.grupo_nome)}</b></div>
          <div class="linha"><span>Postado por</span><b>${esc(c.autor_nome || '—')}</b>${c.autor_numero_formatado ? `<span class="fraco num">${esc(c.autor_numero_formatado)}</span>` : ''}</div>
          ${waLojista ? `<div class="linha"><span></span><a class="btn p verde" href="${waLojista}" target="_blank" rel="noopener">💬 Chamar o lojista no WhatsApp</a></div>` : ''}
          ${c.outros_grupos.length ? `<div class="linha"><span>Também em</span><div class="chips">${c.outros_grupos.map((o) => `<span class="chip outros" title="${esc(o.autor || '')}">${esc(o.nome)}</span>`).join('')}</div></div>` : ''}
        </div>
      </div>

      <div class="bloco">
        <h5>Texto do anúncio</h5>
        <textarea class="campo" id="gTexto" rows="8">${esc(c.texto_editavel)}</textarea>
        <small class="fraco">O número do carro (#${c.id}) e a assinatura entram sozinhos no final.</small>
      </div>

      <div class="bloco">
        <h5>Anotações</h5>
        <textarea class="campo" id="gNotas" rows="3" placeholder="Ex.: cliente João interessado, combinar vistoria…">${esc(c.notas)}</textarea>
      </div>
      <div class="bloco"><button class="btn verde" id="gSalvar" style="width:100%">Salvar alterações</button></div>

      <div class="bloco">
        <details><summary>Anúncio original (como chegou no grupo)</summary><pre class="original">${esc(c.texto_original)}</pre></details>
      </div>

      <div class="bloco">
        <h5>Histórico</h5>
        <div class="linha-tempo">
          <div><span>Chegou</span><span>${dataHora(c.criado_em)}</span></div>
          ${c.decidido_em ? `<div><span>${c.status === 'descartado' ? 'Não anunciado' : 'Decidido'}${c.decidido_por ? ` por <b>${esc(c.decidido_por)}</b>` : ''}</span><span>${dataHora(c.decidido_em)}</span></div>` : ''}
          ${c.publicado_em ? `<div><span>Anunciado${c.vezes_anunciado > 1 ? ` (${c.vezes_anunciado}ª vez)` : ''}</span><span>${dataHora(c.publicado_em)}</span></div>` : ''}
          ${c.vendido_em ? `<div><span>Vendido${c.vendido_por ? ` por <b>${esc(c.vendido_por)}</b>` : ''}</span><span>${dataHora(c.vendido_em)}</span></div>` : ''}
        </div>
      </div>
    </div>
    <div class="gaveta-rodape">${botoesGaveta(c)}</div>`;

  $('.gaveta-corpo', g).scrollTop = rolagem;
  $('#gFechar').onclick = fecharGaveta;
  $('#gAnt')?.addEventListener('click', () => mudarFoto(-1));
  $('#gProx')?.addEventListener('click', () => mudarFoto(1));
  $$('.miniaturas div', g).forEach((m) => (m.onclick = () => { fotoAtual = Number(m.dataset.i); desenharGaveta(); }));
  $('#gFav').onclick = () => acao(c.id, 'favorito');
  $('#gPreco').oninput = () => { $('#gComissao').textContent = reais(soNumeros($('#gPreco').value) - c.preco_original); };
  $('#gSalvar').onclick = salvarGaveta;
  $$('[data-a]', g).forEach((b) => (b.onclick = async () => {
    if (b.dataset.a === 'publicar' && alterado()) await salvarGaveta(true);
    await acao(c.id, b.dataset.a);
  }));
  $$('[data-gasto]', g).forEach((b) => (b.onclick = () => novoGasto(c.id, b.dataset.gasto)));
  $$('[data-apagar-gasto]', g).forEach((b) => (b.onclick = async () => {
    try { G.carroAberto = await api(`/api/gastos/${b.dataset.apagarGasto}`, { metodo: 'DELETE' }); desenharGaveta(); } catch (e) { erroToast(e); }
  }));
}

async function novoGasto(carroId, tipo) {
  let descricao = tipo;
  if (tipo === 'Outro') {
    const d = await perguntar({ titulo: 'Qual foi o gasto?', campo: 'Ex.: Pneu novo', botao: 'Continuar', numerico: false });
    if (!d) return;
    descricao = d;
  }
  const v = await perguntar({ titulo: `Gasto: ${descricao}`, texto: 'Quanto custou?', campo: 'Valor em reais', botao: 'Anotar gasto' });
  if (!v) return;
  try {
    G.carroAberto = await api(`/api/carros/${carroId}/gastos`, { metodo: 'POST', dados: { descricao, valor: soNumeros(v) } });
    desenharGaveta();
    toast(`✓ Gasto anotado: ${esc(descricao)} ${reais(soNumeros(v))}`);
  } catch (e) { erroToast(e); }
}

function alterado() {
  const c = G.carroAberto;
  return soNumeros($('#gPreco').value) !== c.preco_final || $('#gTexto').value.trim() !== c.texto_editavel.trim() || $('#gNotas').value !== c.notas;
}

async function salvarGaveta(silencioso) {
  const c = G.carroAberto;
  const dados = { notas: $('#gNotas').value };
  if ($('#gTexto').value.trim() !== c.texto_editavel.trim()) dados.texto = $('#gTexto').value;
  const preco = soNumeros($('#gPreco').value);
  if (preco && preco !== c.preco_final) dados.preco_final = preco;
  try {
    G.carroAberto = await api(`/api/carros/${c.id}`, { metodo: 'PATCH', dados });
    desenharGaveta();
    if (silencioso !== true) toast('✓ Alterações salvas');
  } catch (e) { erroToast(e); }
}

// ======================= clientes =======================
async function telaClientes() {
  $('#conteudo').innerHTML = `
    <div class="topo">
      <div><h1>Clientes</h1><p>Anote o que cada cliente procura. Quando chegar um carro que combina, o sistema avisa aqui e no grupo adm — e é só apertar <b>Mandar pro cliente</b>.</p></div>
      <div class="acoes-topo"><button class="btn verde grande" id="novoCliente">+ Novo cliente</button></div>
    </div>
    <div id="listaClientes"><div class="carregando">Carregando…</div></div>`;
  $('#novoCliente').onclick = () => formCliente();
  const clientes = await api('/api/clientes');
  if (G.rota !== 'clientes') return;
  const el = $('#listaClientes');
  if (!clientes.length) {
    el.innerHTML = `<div class="cartao vazio"><div class="grande">🙋</div><b>Nenhum cliente cadastrado.</b><br>Ex.: "João quer um SUV até 80 mil". Cadastre e o sistema avisa quando chegar.<br><br><button class="btn verde" id="novoCliente2">+ Cadastrar o primeiro cliente</button></div>`;
    $('#novoCliente2').onclick = () => formCliente();
    return;
  }
  el.innerHTML = `<div class="grade-clientes">${clientes.map((cl) => `
    <div class="cartao cliente-card ${cl.ativo ? '' : 'pausado'}">
      <h4><span>${esc(cl.nome)}</span>${cl.ativo ? '' : '<span class="chip">pausado</span>'}</h4>
      <div class="procura">${descricaoBusca(cl)}</div>
      ${cl.notas ? `<small class="fraco">📝 ${esc(cl.notas)}</small>` : ''}
      ${cl.combinando
        ? `<button class="alerta-cl" data-ver="${cl.id}">🔔 ${plural(cl.combinando, 'carro combina', 'carros combinam')} — ver</button>`
        : '<div class="alerta-cl vazio-cl">Nenhum carro combinando ainda. O sistema avisa quando chegar.</div>'}
      <div class="rodape-cl">
        ${cl.telefone ? `<a class="btn p" href="${linkWhats(cl.telefone, `Olá ${cl.nome.split(' ')[0]}!`)}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ''}
        <button class="btn p" data-editar="${cl.id}">✎ Editar</button>
      </div>
    </div>`).join('')}</div>`;
  $$('[data-ver]', el).forEach((b) => (b.onclick = () => abrirCliente(Number(b.dataset.ver))));
  $$('[data-editar]', el).forEach((b) => (b.onclick = () => formCliente(clientes.find((c) => c.id === Number(b.dataset.editar)))));
}

function descricaoBusca(cl) {
  const p = [];
  if (cl.modelos) p.push(`<b>${esc(cl.modelos)}</b>`);
  if (cl.marca) p.push(`marca <b>${esc(cl.marca)}</b>`);
  if (cl.preco_min && cl.preco_max) p.push(`de ${reais(cl.preco_min)} a ${reais(cl.preco_max)}`);
  else if (cl.preco_max) p.push(`até <b>${reais(cl.preco_max)}</b>`);
  else if (cl.preco_min) p.push(`a partir de ${reais(cl.preco_min)}`);
  if (cl.ano_min) p.push(`${cl.ano_min} ou mais novo`);
  if (cl.km_max) p.push(`até ${kmFmt(cl.km_max)}`);
  return p.length ? `Procura: ${p.join(' • ')}` : '<span class="fraco">Sem preferência cadastrada</span>';
}

function formCliente(cl = {}) {
  const editar = !!cl.id;
  const m = modal(`
    <h3>${editar ? 'Editar cliente' : 'Novo cliente'}</h3>
    <p>Preencha só o que souber. O sistema avisa quando chegar um carro que combina.</p>
    <div class="form-grade">
      <div class="inteiro"><label>Nome *</label><input class="campo" id="cNome" value="${esc(cl.nome || '')}" placeholder="Ex.: João da Padaria"></div>
      <div class="inteiro"><label>WhatsApp</label><input class="campo" id="cTel" inputmode="tel" value="${esc(cl.telefone || '')}" placeholder="Ex.: 11 98888-7777"></div>
      <div class="inteiro"><label>Quais carros procura?</label><input class="campo" id="cModelos" value="${esc(cl.modelos || '')}" placeholder="Ex.: creta, hr-v, kicks">
        <small>Separe por vírgula. Deixe vazio se aceita qualquer modelo.</small></div>
      <div><label>Marca</label><select class="campo" id="cMarca"><option value="">Qualquer marca</option>${MARCAS_LISTA.map((mm) => `<option ${cl.marca === mm ? 'selected' : ''}>${mm}</option>`).join('')}</select></div>
      <div><label>Pode pagar até (R$)</label><input class="campo num" id="cMax" inputmode="numeric" value="${cl.preco_max || ''}" placeholder="Ex.: 80000"></div>
      <div><label>A partir de (R$)</label><input class="campo num" id="cMin" inputmode="numeric" value="${cl.preco_min || ''}" placeholder="opcional"></div>
      <div><label>Ano a partir de</label><input class="campo num" id="cAno" inputmode="numeric" value="${cl.ano_min || ''}" placeholder="Ex.: 2018"></div>
      <div><label>Km até</label><input class="campo num" id="cKm" inputmode="numeric" value="${cl.km_max || ''}" placeholder="opcional"></div>
      <div class="inteiro"><label>Observações</label><input class="campo" id="cNotas" value="${esc(cl.notas || '')}" placeholder="Ex.: quer automático, vai financiar"></div>
      ${editar ? `<div class="inteiro interruptor-linha"><div>Cliente ainda está procurando<small>Desligue quando ele comprar, para parar os avisos</small></div><label class="toggle"><input type="checkbox" id="cAtivo" ${cl.ativo ? 'checked' : ''}><span></span></label></div>` : ''}
    </div>
    <div class="botoes-modal">
      ${editar ? '<button class="btn vermelho" id="cApagar" style="margin-right:auto">Apagar</button>' : ''}
      <button class="btn fantasma" id="cCancelar">Cancelar</button>
      <button class="btn verde" id="cSalvar">Salvar cliente</button>
    </div>`, { largo: true });
  setTimeout(() => $('#cNome', m).focus(), 30);
  $('#cCancelar').onclick = fecharModal;
  $('#cApagar')?.addEventListener('click', async () => {
    if (!(await perguntar({ titulo: `Apagar ${cl.nome}?`, botao: 'Apagar', classe: 'vermelho' }))) return formCliente(cl);
    await api(`/api/clientes/${cl.id}`, { metodo: 'DELETE' }).catch(erroToast);
    toast('Cliente apagado');
    if (G.rota === 'clientes') telaClientes();
  });
  $('#cSalvar').onclick = async () => {
    const dados = {
      nome: $('#cNome').value, telefone: $('#cTel').value, modelos: $('#cModelos').value, marca: $('#cMarca').value,
      preco_max: $('#cMax').value, preco_min: $('#cMin').value, ano_min: $('#cAno').value, km_max: $('#cKm').value,
      notas: $('#cNotas').value, ...(editar ? { ativo: $('#cAtivo').checked } : { ativo: true }),
    };
    try {
      const r = await api(editar ? `/api/clientes/${cl.id}` : '/api/clientes', { metodo: editar ? 'PUT' : 'POST', dados });
      fecharModal();
      toast(r.combinando ? `🔔 ${esc(r.cliente.nome)}: já tem ${plural(r.combinando, 'carro', 'carros')} combinando!` : `✓ ${esc(r.cliente.nome)} salvo. Vou avisar quando chegar carro.`);
      if (G.rota === 'clientes') telaClientes();
      atualizarContagens();
      carregarStatus().catch(() => {});
    } catch (e) { erroToast(e); }
  };
}

async function abrirCliente(id) {
  let r;
  try { r = await api(`/api/clientes/${id}`); } catch (e) { return erroToast(e); }
  G.carroAberto = null;
  G.clienteAberto = r;
  document.body.classList.add('gaveta-aberta');
  const cl = r.cliente;
  const g = $('#gaveta');
  g.innerHTML = `
    <div class="gaveta-cab"><button class="btn fantasma p" id="gFechar">✕</button><h2>${esc(cl.nome)}</h2></div>
    <div class="gaveta-corpo">
      <div class="procura" style="margin-bottom:14px">${descricaoBusca(cl)}</div>
      <h5 style="margin:0 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--texto-3)">Carros que combinam</h5>
      <div class="lista-mini">
        ${r.carros.length ? r.carros.map((c) => {
          const wa = linkWhats(cl.telefone, `Olá ${cl.nome.split(' ')[0]}! Chegou um carro que combina com o que você procura:\n\n${c.texto_post}`);
          return `<div>${itemMini(c)}${wa && !['vendido'].includes(c.status) ? `<div style="padding:0 6px 10px"><a class="btn p verde" href="${wa}" target="_blank" rel="noopener">💬 Mandar este carro pro ${esc(cl.nome.split(' ')[0])}</a></div>` : ''}</div>`;
        }).join('') : '<div class="vazio">Nenhum carro combinando ainda.</div>'}
      </div>
    </div>`;
  $('#gFechar').onclick = fecharGaveta;
  ligarItensMini(g);
}

// ======================= dinheiro =======================
let mesDinheiro = '';
async function telaDinheiro() {
  const r = await api(`/api/dinheiro${mesDinheiro ? `?mes=${mesDinheiro}` : ''}`);
  if (G.rota !== 'dinheiro') return;
  const nomeMes = (m) => { const [a, mm] = m.split('-'); return new Date(a, mm - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); };
  $('#conteudo').innerHTML = `
    <div class="topo">
      <div><h1>Dinheiro</h1><p>Quanto entrou com as vendas do mês. <b>Lucro = valor da venda − valor pago no repasse − gastos</b>.</p></div>
      <div class="acoes-topo"><select class="campo" id="dMes">${r.meses.map((m) => `<option value="${m}" ${m === r.mes ? 'selected' : ''}>${nomeMes(m)}</option>`).join('')}</select></div>
    </div>
    <div class="kpis">
      <div class="cartao kpi"><small><i class="bolinha" style="background:var(--roxo)"></i>Carros vendidos</small><div class="valor num">${r.quantidade}</div><div class="sub">no mês</div></div>
      <div class="cartao kpi"><small><i class="bolinha" style="background:#64748b"></i>Total das vendas</small><div class="valor num">${reaisCurto(r.vendas)}</div><div class="sub">o que os clientes pagaram</div></div>
      <div class="cartao kpi"><small><i class="bolinha" style="background:#64748b"></i>Pago nos repasses</small><div class="valor num">${reaisCurto(r.pago)}</div><div class="sub">o que foi pago aos lojistas</div></div>
      <div class="cartao kpi"><small><i class="bolinha" style="background:var(--vermelho)"></i>Gastos</small><div class="valor num">${reais(r.gastos)}</div><div class="sub">vistoria, transferência…</div></div>
      <div class="cartao kpi destaque"><small><i class="bolinha" style="background:var(--verde)"></i>Lucro do mês</small><div class="valor num">${reais(r.lucro)}</div><div class="sub">o que sobrou de verdade</div></div>
      <a href="#/anunciados" class="cartao kpi"><small><i class="bolinha" style="background:var(--ambar)"></i>A receber</small><div class="valor num">${reaisCurto(r.aReceber.v)}</div><div class="sub">comissão de ${plural(r.aReceber.n, 'carro anunciado', 'carros anunciados')}</div></a>
    </div>
    <div class="cartao tabela-wrap">
      ${r.carros.length ? `<table>
        <thead><tr><th>Carro</th><th>Vendido em</th><th class="direita">Pago no repasse</th><th class="direita">Vendido por</th><th class="direita">Gastos</th><th class="direita">Lucro</th></tr></thead>
        <tbody>${r.carros.map((c) => `<tr class="clicavel" data-id="${c.id}">
          <td><div class="com-mini"><div class="mini" style="background-image:url('${c.fotos[0] ? foto(c.fotos[0]) : ''}')"></div><div><b>${esc(c.titulo)}</b><small><b>#${c.id}</b> • ${esc(c.grupo_nome)}</small></div></div></td>
          <td>${dataCurta(c.vendido_em)}${c.vendido_por ? `<br><small class="fraco">por ${esc(c.vendido_por)}</small>` : ''}</td>
          <td class="direita num">${reais(c.preco_original)}</td>
          <td class="direita num">${reais(c.valor_venda)}</td>
          <td class="direita num">${c.total_gastos ? reais(c.total_gastos) : '<span class="fraco">—</span>'}</td>
          <td class="direita num"><b style="color:${c.lucro >= 0 ? 'var(--verde-escuro)' : '#b42318'}">${reais(c.lucro)}</b></td>
        </tr>`).join('')}</tbody>
      </table>` : '<div class="vazio"><div class="grande">🧾</div>Nenhuma venda registrada neste mês.<br>Quando venderem, aperte <b>Vendido</b> no carro em Anunciados.</div>'}
    </div>`;
  $('#dMes').onchange = (e) => { mesDinheiro = e.target.value; telaDinheiro(); };
  ligarLinhas();
}

// ======================= perguntar =======================
async function telaPerguntar() {
  const prontas = await api('/api/perguntas');
  if (G.rota !== 'perguntar') return;
  $('#conteudo').innerHTML = `
    <div class="topo"><div><h1>Perguntar</h1><p>Toque numa pergunta pronta ou escreva o que procura, do seu jeito. Ex.: <b>"onix até 50 mil"</b> ou <b>"corolla 2019"</b>.</p></div></div>
    <div class="perguntas-prontas">${prontas.map((p) => `<button data-p="${p.id}">${esc(p.texto)}</button>`).join('')}</div>
    <div class="cartao pergunta-livre">
      <input class="campo" id="pTexto" placeholder="Escreva aqui… ex.: hilux abaixo de 200 mil">
      <button class="btn verde" id="pIr">Perguntar</button>
    </div>
    <div id="pResposta"></div>`;
  const ir = async (dados) => {
    $('#pResposta').innerHTML = '<div class="carregando">Procurando…</div>';
    try {
      const r = await api('/api/perguntar', { metodo: 'POST', dados });
      $('#pResposta').innerHTML = `<div class="cartao resposta">
        <p>${esc(r.resposta)}</p>
        ${r.carros?.length ? `<div class="lista-mini">${r.carros.map(itemMini).join('')}</div>` : ''}
        ${r.acao === 'parados' ? '<a class="btn verde" href="#/anunciados?parados" style="margin-top:10px">📣 Ir anunciar de novo</a>' : ''}
        ${r.link ? `<a class="btn" href="${r.link}" style="margin-top:10px">Abrir tela →</a>` : ''}
      </div>`;
      ligarItensMini($('#pResposta'));
    } catch (e) { erroToast(e); }
  };
  $$('[data-p]').forEach((b) => (b.onclick = () => ir({ id: b.dataset.p })));
  $('#pIr').onclick = () => ir({ texto: $('#pTexto').value });
  $('#pTexto').onkeydown = (e) => { if (e.key === 'Enter') ir({ texto: $('#pTexto').value }); };
}

// ======================= mais (celular) =======================
function telaMais() {
  const ct = G.contagens;
  const itens = [
    ['#/vendidos', '✓', 'Vendidos', ct.vendido], ['#/descartados', '⊘', 'Não anunciados', ct.descartado],
    ['#/todos', '≡', 'Todos os carros'], ['#/dinheiro', '$', 'Dinheiro'], ['#/perguntar', '?', 'Perguntar'],
    ['#/grupos', '◎', 'Grupos'], ['#/config', '⚙', 'Configurações'],
  ];
  $('#conteudo').innerHTML = `
    <div class="topo"><div><h1>Mais</h1>${G.usuario ? `<p>Usando como <b>${esc(G.usuario)}</b></p>` : ''}</div></div>
    <div class="mais-lista">
      ${itens.map(([h, i, n, q]) => `<a class="cartao" href="${h}"><span>${i}</span>${n}${q ? `<b class="cont neutro" style="background:#eef1f5;color:#4b5563">${q}</b>` : ''}</a>`).join('')}
      <a class="cartao" href="#" id="maisZap"><span>💬</span>WhatsApp: ${esc($('#zapStatus small').textContent)}</a>
      ${G.usuario ? '<a class="cartao" href="#" id="maisSair"><span>↩</span>Sair</a>' : ''}
    </div>`;
  $('#maisZap').onclick = (e) => { e.preventDefault(); mostrarQr(); };
  $('#maisSair')?.addEventListener('click', (e) => { e.preventDefault(); sair(); });
}

// ======================= grupos =======================
let filtroGrupos = { q: '', mostrar: 'todos' };
async function telaGrupos() {
  $('#conteudo').innerHTML = `
    <div class="topo">
      <div><h1>Grupos</h1><p>Ligue os grupos de onde o sistema deve pegar os carros. Os números são dos últimos 30 dias.</p></div>
      <div class="acoes-topo"><button class="btn" id="gRecarregar">↻ Atualizar lista do WhatsApp</button></div>
    </div>
    <div class="grupos-resumo" id="gResumo"></div>
    <div class="cartao filtros">
      <input class="campo busca" id="gBusca" placeholder="Buscar grupo…" value="${esc(filtroGrupos.q)}">
      <select class="campo" id="gMostrar">
        <option value="todos">Todos</option><option value="lidos">Só os ligados</option><option value="nao">Só os desligados</option>
      </select>
      <button class="btn p" id="gLerTodos">Ligar todos da lista</button>
      <button class="btn p fantasma" id="gPararTodos">Desligar todos da lista</button>
    </div>
    <div class="cartao tabela-wrap" id="gTabela"><div class="carregando">Carregando…</div></div>`;
  $('#gMostrar').value = filtroGrupos.mostrar;
  let grupos = await api('/api/grupos');

  const visiveis = () => grupos.filter((g) => {
    if (filtroGrupos.q && !g.nome.toLowerCase().includes(filtroGrupos.q.toLowerCase())) return false;
    if (filtroGrupos.mostrar === 'lidos' && !g.ler) return false;
    if (filtroGrupos.mostrar === 'nao' && g.ler) return false;
    return true;
  });

  const desenhar = () => {
    const lidos = grupos.filter((g) => g.ler).length;
    const totalRec = grupos.reduce((s, g) => s + (g.recebidos || 0), 0);
    $('#gResumo').innerHTML = `
      <span class="pilula"><b>${lidos}</b> ligados</span>
      <span class="pilula">${grupos.filter((g) => g.tipo !== 'meu').length} grupos no WhatsApp</span>
      <span class="pilula"><b>${numero(totalRec)}</b> carros em 30 dias</span>`;
    const v = visiveis();
    $('#gTabela').innerHTML = v.length ? `
      <table>
        <thead><tr><th style="width:60px">Ligado</th><th>Grupo</th><th class="direita">Carros</th><th class="direita">Anunciados</th><th class="direita">Vendidos</th><th>Aproveitamento</th><th>Último carro</th><th></th></tr></thead>
        <tbody>${v.map((g) => {
          const ap = g.recebidos ? Math.round((g.publicados / g.recebidos) * 100) : null;
          const meu = g.tipo === 'meu';
          return `<tr>
            <td><label class="toggle" title="${meu ? 'Grupo da sua comunidade' : 'Ler este grupo'}"><input type="checkbox" data-id="${esc(g.id)}" ${g.ler ? 'checked' : ''} ${meu ? 'disabled' : ''}><span></span></label></td>
            <td><b>${esc(g.nome)}</b>${meu ? '<span class="tag-tipo">sua comunidade</span>' : g.tipo === 'avisos' ? '<span class="tag-tipo">avisos de comunidade</span>' : ''}</td>
            <td class="direita num">${g.recebidos || 0}</td>
            <td class="direita num">${g.publicados || 0}</td>
            <td class="direita num">${g.vendidos || 0}</td>
            <td>${ap == null ? '<span class="fraco">—</span>' : `<div class="aproveitamento"><div class="trilho"><b style="width:${ap}%;background:${ap >= 40 ? 'var(--verde)' : ap >= 15 ? 'var(--ambar)' : '#cbd2dc'}"></b></div><span class="num fraco">${ap}%</span></div>`}</td>
            <td class="fraco">${g.ultimo_carro ? tempoRel(g.ultimo_carro) : '—'}</td>
            <td>${g.recebidos ? `<a class="btn p fantasma" href="#/todos" data-ver="${esc(g.id)}">Ver carros</a>` : ''}</td>
          </tr>`;
        }).join('')}</tbody>
      </table>` : '<div class="vazio"><div class="grande">🔎</div>Nenhum grupo encontrado. Se o WhatsApp acabou de conectar, clique em “Atualizar lista do WhatsApp”.</div>';

    $$('#gTabela input[type=checkbox]').forEach((cb) => (cb.onchange = async () => {
      await marcar([cb.dataset.id], cb.checked);
      toast(cb.checked ? 'Grupo ligado: os carros dele vão aparecer' : 'Grupo desligado');
    }));
    $$('[data-ver]').forEach((a) => (a.onclick = () => { filtrosSalvos.todos = { status: 'todos', grupo: a.dataset.ver }; }));
  };

  const marcar = async (ids, ler) => {
    await api('/api/grupos/ler', { metodo: 'POST', dados: { ids, ler } });
    grupos.forEach((g) => { if (ids.includes(g.id) && g.tipo !== 'meu') g.ler = ler ? 1 : 0; });
    desenhar();
    carregarGruposFiltro();
  };

  $('#gBusca').oninput = (e) => { filtroGrupos.q = e.target.value; desenhar(); };
  $('#gMostrar').onchange = (e) => { filtroGrupos.mostrar = e.target.value; desenhar(); };
  $('#gLerTodos').onclick = async () => {
    const ids = visiveis().filter((g) => g.tipo !== 'meu').map((g) => g.id);
    if (await perguntar({ titulo: `Ligar ${ids.length} grupos?`, texto: 'O sistema vai pegar os carros de todos os grupos desta lista.', botao: 'Ligar todos' })) {
      await marcar(ids, true);
      toast(`${ids.length} grupos ligados`);
    }
  };
  $('#gPararTodos').onclick = async () => {
    const ids = visiveis().map((g) => g.id);
    if (await perguntar({ titulo: `Desligar ${ids.length} grupos?`, botao: 'Desligar', classe: 'vermelho' })) await marcar(ids, false);
  };
  $('#gRecarregar').onclick = async () => {
    try {
      await api('/api/grupos/recarregar', { metodo: 'POST' });
      grupos = await api('/api/grupos');
      desenhar();
      toast('Lista de grupos atualizada');
    } catch (e) { erroToast(e); }
  };
  desenhar();
}

// ======================= configurações =======================
async function telaConfig() {
  const [cfg, todos] = await Promise.all([api('/api/config'), api('/api/grupos/todos')]);
  const opcoes = (valor, filtro = () => true) => {
    const v = String(valor || '').toLowerCase();
    let achou = false;
    const html = todos.filter(filtro).map((g) => {
      const sel = !achou && (g.id === valor || g.nome.toLowerCase() === v);
      if (sel) achou = true;
      return `<option value="${esc(g.id)}" ${sel ? 'selected' : ''}>${esc(g.nome)}${g.tipo === 'comunidade' ? ' (comunidade)' : ''}</option>`;
    }).join('');
    return (achou ? '' : `<option value="${esc(valor || '')}" selected>${esc(valor || '— escolha —')}</option>`) + html;
  };
  const toggle = (id, on) => `<label class="toggle"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span></span></label>`;

  $('#conteudo').innerHTML = `
    <div class="topo"><div><h1>Configurações</h1><p>As mudanças valem na hora, sem reiniciar.</p></div>
      <div class="acoes-topo"><button class="btn verde" id="cSalvar">Salvar configurações</button></div></div>
    <div class="config-grade">
      <div class="cartao"><div class="cartao-cab"><h3>👤 Quem usa o sistema</h3><small>senha para entrar</small></div>
        <div class="cartao-corpo">
          <p class="fraco" style="margin-top:0">${cfg.usuarios.length ? 'O painel pede senha para entrar. Cada pessoa tem a sua, e o sistema mostra quem decidiu cada carro.' : '<b>Hoje o painel abre sem senha.</b> Cadastre as pessoas (ex.: Pai e Mãe) antes de abrir o sistema pelo celular ou fora de casa.'}</p>
          <div class="gastos" id="cUsuarios">
            ${cfg.usuarios.map((n) => `<div class="gasto"><b>${esc(n)}</b><span><button class="btn p fantasma" data-senha="${esc(n)}">Trocar senha</button> <button class="btn p vermelho" data-remover="${esc(n)}">Remover</button></span></div>`).join('')}
          </div>
          <div class="form-grade" style="margin-top:12px">
            <div><label>Nome</label><input class="campo" id="uNome" placeholder="Ex.: Mãe"></div>
            <div><label>Senha</label><input class="campo" id="uSenha" type="password" placeholder="mínimo 4 letras ou números"></div>
          </div>
          <button class="btn" id="uAdd" style="margin-top:10px">+ Adicionar pessoa</button>
        </div>
      </div>

      <div class="cartao"><div class="cartao-cab"><h3>Comissão</h3><small>o primeiro "até" em que o preço couber</small></div>
        <div class="cartao-corpo">
          <div class="faixas" id="cFaixas"></div>
          <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn p" id="cAddFaixa">+ Adicionar faixa</button></div>
          <div class="interruptor-linha" style="margin-top:8px"><div>Aplicar nos carros em “Para decidir”<small>Recalcula a comissão de quem ainda não foi decidido</small></div>${toggle('cRecalc', false)}</div>
        </div>
      </div>

      <div class="cartao"><div class="cartao-cab"><h3>Sua comunidade</h3><small>onde aprova e onde anuncia</small></div>
        <div class="cartao-corpo">
          <div class="form-linha"><label>Comunidade</label><select class="campo" id="cComunidade">${opcoes(cfg.minhaComunidade, (g) => g.tipo === 'comunidade')}</select></div>
          <div class="form-linha"><label>Grupo de aprovação</label><select class="campo" id="cAprovacao">${opcoes(cfg.grupoAprovacao, (g) => g.tipo !== 'comunidade')}</select>
            <small>Recebe a prévia dos carros e os avisos de clientes. Aceita: ok 12 / nao 12 / info 12 / vendido 12</small></div>
          <div class="form-linha"><label>Grupo onde os carros são anunciados</label><select class="campo" id="cDestino">${opcoes(cfg.grupoDestino, (g) => g.tipo !== 'comunidade')}</select></div>
        </div>
      </div>

      <div class="cartao"><div class="cartao-cab"><h3>Anúncio</h3></div>
        <div class="cartao-corpo">
          <div class="form-linha"><label>Assinatura (vai no fim de cada anúncio)</label><textarea class="campo" id="cAssinatura" rows="2">${esc(cfg.assinatura)}</textarea></div>
          <div class="form-linha"><label>Remover linhas que tenham estas palavras</label><textarea class="campo" id="cRemover" rows="5">${esc((cfg.removerLinhasCom || []).join('\n'))}</textarea>
            <small>Uma por linha. Serve pra tirar contato e nome de outros lojistas. Telefones e links já saem sozinhos.</small></div>
          <div class="interruptor-linha"><div>Mostrar o número do carro no anúncio<small>Ex.: 🚗 #12 — o cliente fala o número e vocês acham o carro aqui</small></div>${toggle('cCodigo', cfg.mostrarCodigo)}</div>
        </div>
      </div>

      <div class="cartao"><div class="cartao-cab"><h3>Funcionamento</h3></div>
        <div class="cartao-corpo">
          <div class="interruptor-linha"><div>Mandar prévia no grupo de aprovação<small>Desligue se forem decidir só pelo painel (bom com muitos grupos)</small></div>${toggle('cPrevia', cfg.previaNoGrupoAprovacao)}</div>
          <div class="interruptor-linha"><div>Só aceitar anúncio com foto</div>${toggle('cFoto', cfg.exigirFoto)}</div>
          <div class="form-linha" style="margin-top:12px"><label>Carro anunciado fica "parado" depois de (dias)</label><input class="campo num" id="cParado" inputmode="numeric" value="${cfg.diasParaReanunciar}">
            <small>Depois desse tempo sem vender, o sistema sugere anunciar de novo.</small></div>
          <div class="form-linha"><label>Intervalo entre anúncios (segundos)</label>
            <div style="display:flex;gap:8px;align-items:center"><input class="campo num" id="cIntMin" inputmode="numeric" value="${cfg.intervaloMinSeg}"> a <input class="campo num" id="cIntMax" inputmode="numeric" value="${cfg.intervaloMaxSeg}"></div>
            <small>Não diminua muito: postar rápido demais aumenta o risco de bloqueio do número.</small></div>
          <div class="form-linha"><label>Apagar fotos de “Não anunciados” depois de (dias)</label><input class="campo num" id="cLimpaDesc" inputmode="numeric" value="${cfg.apagarFotosDescartadosDias}"></div>
          <div class="form-linha"><label>Apagar fotos de carros sem decisão depois de (dias)</label><input class="campo num" id="cLimpaNovos" inputmode="numeric" value="${cfg.apagarFotosNovosDias}">
            <small>A primeira foto sempre fica, como miniatura.</small></div>
          <div class="form-linha"><label>Faixa de preço de carro que o leitor aceita</label>
            <div style="display:flex;gap:8px;align-items:center"><input class="campo num" id="cPMin" inputmode="numeric" value="${cfg.precoMin}"> a <input class="campo num" id="cPMax" inputmode="numeric" value="${cfg.precoMax}"></div></div>
        </div>
      </div>
    </div>`;

  // usuários
  const usuario = async (dados) => {
    try {
      await api('/api/usuarios', { metodo: 'POST', dados });
      toast('✓ Salvo');
      telaConfig();
    } catch (e) { erroToast(e); }
  };
  $('#uAdd').onclick = () => usuario({ acao: 'adicionar', nome: $('#uNome').value, senha: $('#uSenha').value });
  $$('[data-senha]').forEach((b) => (b.onclick = async () => {
    const s = await perguntar({ titulo: `Nova senha de ${b.dataset.senha}`, campo: 'Nova senha', botao: 'Trocar', numerico: false });
    if (s) usuario({ acao: 'senha', nome: b.dataset.senha, senha: s });
  }));
  $$('[data-remover]').forEach((b) => (b.onclick = async () => {
    if (await perguntar({ titulo: `Remover ${b.dataset.remover}?`, texto: 'Essa pessoa não vai mais conseguir entrar.', botao: 'Remover', classe: 'vermelho' })) usuario({ acao: 'remover', nome: b.dataset.remover });
  }));

  // comissão
  let faixas = cfg.comissao.map((f) => ({ ...f }));
  const desenharFaixas = () => {
    $('#cFaixas').innerHTML = `<div class="faixa"><span>Preço do repasse até</span><span>Comissão</span><span></span></div>` +
      faixas.map((f, i) => `
        <div class="faixa">
          <input class="campo num" data-i="${i}" data-k="ate" inputmode="numeric" placeholder="sem limite" value="${f.ate ?? ''}">
          <input class="campo num" data-i="${i}" data-k="valor" inputmode="numeric" value="${f.valor}">
          <button class="btn p fantasma" data-rm="${i}" ${faixas.length < 2 ? 'disabled' : ''}>✕</button>
        </div>`).join('') +
      `<small class="fraco">Deixe o último "até" vazio para valer para qualquer preço acima.</small>`;
    $$('#cFaixas input').forEach((inp) => (inp.oninput = () => {
      const v = inp.value.trim() === '' ? null : soNumeros(inp.value);
      faixas[inp.dataset.i][inp.dataset.k] = inp.dataset.k === 'valor' ? v || 0 : v;
    }));
    $$('#cFaixas [data-rm]').forEach((b) => (b.onclick = () => { faixas.splice(Number(b.dataset.rm), 1); desenharFaixas(); }));
  };
  desenharFaixas();
  $('#cAddFaixa').onclick = () => { faixas.splice(Math.max(0, faixas.length - 1), 0, { ate: 0, valor: 0 }); desenharFaixas(); };

  $('#cSalvar').onclick = async () => {
    const ordenadas = faixas
      .map((f) => ({ ate: f.ate == null || f.ate === '' ? null : Number(f.ate), valor: Number(f.valor) || 0 }))
      .sort((a, b) => (a.ate ?? Infinity) - (b.ate ?? Infinity));
    const dados = {
      comissao: ordenadas,
      recalcularNovos: $('#cRecalc').checked,
      minhaComunidade: $('#cComunidade').value,
      grupoAprovacao: $('#cAprovacao').value,
      grupoDestino: $('#cDestino').value,
      assinatura: $('#cAssinatura').value.trim(),
      removerLinhasCom: $('#cRemover').value.split('\n').map((s) => s.trim()).filter(Boolean),
      mostrarCodigo: $('#cCodigo').checked,
      previaNoGrupoAprovacao: $('#cPrevia').checked,
      exigirFoto: $('#cFoto').checked,
      diasParaReanunciar: soNumeros($('#cParado').value) || 7,
      intervaloMinSeg: soNumeros($('#cIntMin').value) || 90,
      intervaloMaxSeg: soNumeros($('#cIntMax').value) || 180,
      apagarFotosDescartadosDias: soNumeros($('#cLimpaDesc').value) || 3,
      apagarFotosNovosDias: soNumeros($('#cLimpaNovos').value) || 10,
      precoMin: soNumeros($('#cPMin').value) || 5000,
      precoMax: soNumeros($('#cPMax').value) || 2000000,
    };
    if (dados.intervaloMinSeg < 30 && !(await perguntar({ titulo: 'Intervalo muito curto', texto: 'Anunciar com menos de 30 segundos entre posts aumenta muito o risco de bloqueio. Salvar mesmo assim?', botao: 'Salvar mesmo assim', classe: 'vermelho' }))) return;
    try {
      await api('/api/config', { metodo: 'PUT', dados });
      toast('✓ Configurações salvas');
      $('#cRecalc').checked = false;
      carregarStatus().catch(() => {});
    } catch (e) { erroToast(e); }
  };
}

// ======================= tempo real =======================
function conectarEventos() {
  const es = new EventSource('/api/eventos');
  es.addEventListener('carro', (e) => {
    const { carro, contagens } = JSON.parse(e.data);
    atualizarContagens(contagens);
    if (!carro) return;
    const ehNovo = carro.status === 'novo' && !G.vistos.has(carro.id) && Date.now() - carro.criado_em < 120000;
    G.vistos.add(carro.id);
    if (ehNovo) toast(`🚗 <b>${esc(carro.titulo)}</b><br><small>${esc(carro.grupo_nome)} • ${reais(carro.preco_final)}</small>`, { aoClicar: () => abrirCarro(carro.id) });
    aplicarCarro(carro);
  });
  es.addEventListener('combinacao', (e) => {
    const { carro, clientes } = JSON.parse(e.data);
    toast(`🔔 <b>Carro para cliente!</b><br>#${carro.id} ${esc(carro.titulo)} combina com <b>${esc(clientes.map((c) => c.nome).join(', '))}</b>`, { aoClicar: () => abrirCarro(carro.id), tempo: 12000 });
  });
  es.addEventListener('status', (e) => atualizarZap(JSON.parse(e.data)));
  es.addEventListener('grupos', () => carregarGruposFiltro().catch(() => {}));
  es.addEventListener('clientes', () => { if (G.rota === 'clientes' && !$('#modalFundo').classList.contains('aberto')) telaClientes(); });
  es.addEventListener('recarregar', () => navegar());
}

// ======================= início =======================
(async function iniciar() {
  const eu = await fetch('/api/eu').then((r) => r.json()).catch(() => null);
  if (!eu) { toast('Não consegui falar com o sistema. Ele está ligado?', { erro: true }); return; }
  if (eu.precisaLogin && !eu.logado) return mostrarLogin();
  try {
    await Promise.all([carregarStatus(), carregarGruposFiltro()]);
  } catch (e) { erroToast(e); }
  navegar();
  conectarEventos();
  setInterval(() => carregarStatus().catch(() => {}), 60000);
})();
