import { lerM3U, provar, verConta, minimo } from './nucleo.js';

const $ = i => document.getElementById(i), N = n => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const h = (t, a = {}, ...f) => { const e = document.createElement(t); for (const k in a) k.startsWith('on') ? e[k] = a[k] : e.setAttribute(k, a[k]); e.append(...f.filter(x => x != null && x !== '')); return e; };
const guarda = { le(k) { try { return JSON.parse(localStorage.getItem('tl.' + k)); } catch { return null; } }, poe(k, v) { try { v == null ? localStorage.removeItem('tl.' + k) : localStorage.setItem('tl.' + k, JSON.stringify(v)); } catch {} } };
const seguro = location.protocol === 'https:';
const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1, android = /Android/i.test(navigator.userAgent);

let listas = [], atual = guarda.le('atual'), aux = guarda.le('aux'), vel = guarda.le('vel'), mostra = 60, editando = null, trab = null, diag = null, ocupado = false, tAviso;
const L = () => listas.find(l => l.id === atual);

// ---------- armazenamento
const banco = new Promise((ok, no) => { const r = indexedDB.open('testador-de-listas', 1); r.onupgradeneeded = () => r.result.createObjectStore('listas', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
banco.catch(() => {});
const bd = async (modo, f) => { const d = await banco; return new Promise((ok, no) => { const t = d.transaction('listas', modo), r = f(t.objectStore('listas')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); };
const grava = l => bd('readwrite', s => s.put(l)).catch(() => avisa('Não consegui guardar a lista neste aparelho.'));

function avisa(m) { $('aviso').textContent = m; $('aviso').hidden = false; clearTimeout(tAviso); tAviso = setTimeout(() => $('aviso').hidden = true, 6000); }
const faz = f => async e => { try { await f(e); } catch (x) { avisa(x.message); } };

// ---------- servidor auxiliar
async function pedeAux(corpo, a = aux, prazo = 75000) {
  let r;
  try { r = await fetch(a.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-chave': a.chave }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(prazo) }); } catch { throw Object.assign(Error('Não consegui falar com o servidor auxiliar.'), { aux: true }); }
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw Object.assign(Error(j.erro || 'O servidor auxiliar falhou (' + r.status + ').'), { codigo: j.codigo, aux: !j.erro || r.status === 401 || r.status === 500 || !!j.limite, limite: j.limite }); }
  return r;
}

// ---------- listas
async function baixa(url) {
  let r, txt, base = url;
  if (aux) { r = await pedeAux({ op: 'lista', url }); base = decodeURIComponent(r.headers.get('x-endereco') || '') || url; txt = await r.text(); }
  else {
    if (seguro && /^http:/i.test(url)) throw Object.assign(Error('O navegador bloqueia links http:// nesta página. Configure o servidor auxiliar em Ajustes, ou baixe a lista e escolha o arquivo.'), { bloqueio: true });
    try { r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(60000) }); } catch { throw Object.assign(Error('O navegador não conseguiu abrir o link. O servidor pode estar fora do ar ou não aceitar acesso por página. Tente com o servidor auxiliar ou com o arquivo.'), { bloqueio: true }); }
    if (!r.ok) throw Error('O servidor respondeu com erro ' + r.status + '.');
    base = r.url || url; txt = await r.text();
  }
  const c = lerM3U(txt, base);
  if (!c.length) throw Error('O link abriu, mas não é uma lista de canais.');
  return c;
}
const conta = async url => aux ? (await (await pedeAux({ op: 'conta', url })).json()).conta : seguro && /^http:/i.test(url) ? null : verConta(url, false);
async function atualiza(l) {
  try {
    const novos = await baixa(l.url), velhos = new Map(l.canais.map(c => [c.url, c]));
    for (const c of novos) { const v = velhos.get(c.url); if (v) for (const k of ['st', 'msg', 'ms', 'taxa', 'taxaMax']) if (v[k] != null) c[k] = v[k]; }
    l.canais = novos; l.erro = '';
  } catch (e) { l.erro = e.message; }
  l.conta = await conta(l.url).catch(() => null);
  l.quando = Date.now(); await grava(l);
}
const linkBom = s => { try { return /^https?:$/.test(new URL(s).protocol); } catch { return false; } };

// ---------- teste de canais
const tentaVideo = url => new Promise(ok => {
  const v = document.createElement('video'); let t;
  const fim = r => { clearTimeout(t); v.removeAttribute('src'); v.load(); ok(r); };
  v.muted = true; v.preload = 'auto'; v.onloadeddata = () => fim(true); v.onerror = () => fim(false); t = setTimeout(() => fim(false), 12000); v.src = url;
});
const alcanca = (url, prazo = 9000) => fetch(url, { mode: 'no-cors', cache: 'no-store', signal: AbortSignal.timeout(prazo) }).then(r => { r.body?.cancel(); return true; }, () => false);
async function testa(c) {
  if (!linkBom(c.url)) return { st: 'warn', msg: 'Tipo de link que não sei testar' };
  if (aux) {
    try { return await (await pedeAux({ op: 'provar', url: c.url, ua: c.ua, ref: c.ref }, aux, 25000)).json(); } catch (e) { if (e.limite) return { st: 'warn', msg: e.message }; throw e; }
  }
  if (seguro && /^http:/i.test(c.url)) return { st: 'warn', msg: 'O navegador bloqueia links http. Precisa do auxiliar' };
  const t = Date.now();
  try { return await provar(c.url, { cabecalhos: false }); } catch {}
  if (await tentaVideo(c.url)) return { st: 'ok', msg: 'Abriu o vídeo', ms: Date.now() - t };
  return await alcanca(c.url) ? { st: 'warn', msg: 'O servidor responde, mas não deixa a página testar' } : { st: 'fail', msg: 'Sem conexão com o servidor' };
}
function aplica(c, r) { c.st = r.st; c.msg = r.msg; c.ms = r.ms; if (r.taxa > 0) { c.taxa = r.taxa; c.taxaMax = r.taxaMax; } }

async function roda(l, canais) {
  if (trab?.rodando || diag?.rodando) throw Error('Já existe um teste em andamento.');
  if (!canais.length) throw Error('Não há canais para testar aqui.');
  const vezes = l.conta?.max ? Math.max(1, Math.min(3, l.conta.max - l.conta.uso)) : 1;
  const t = trab = { id: l.id, total: canais.length, feitos: 0, rodando: true, vezes };
  let i = 0, erro; desenha();
  await Promise.all(Array.from({ length: vezes }, async () => {
    while (i < canais.length && !t.parar) {
      const c = canais[i++];
      try { const r = await testa(c); if (t.parar) return; aplica(c, r); t.feitos++; } catch (e) { erro = e; t.parar = true; }
      agenda();
      if (t.feitos % 200 === 0) grava(l);
    }
  }));
  t.rodando = false;
  if (listas.includes(l)) await grava(l);
  desenha(); if (erro) throw erro;
}

// ---------- internet
async function mede(aviso = () => {}) {
  const alvos = ['https://www.gstatic.com/generate_204', 'https://1.1.1.1/cdn-cgi/trace'];
  let melhor = { n: 8, falhas: 8, ms: 0, osc: 0 };
  aviso('Testando a internet');
  for (const a of alvos) {
    const t = []; let falhas = 0;
    await alcanca(a, 5000);
    for (let i = 0; i < 8; i++) { const x = performance.now(); await alcanca(a, 4000) ? t.push(performance.now() - x) : falhas++; if (i === 2 && falhas === 3) { falhas = 8; break; } }
    if (falhas < melhor.falhas) { let o = 0; for (let i = 1; i < t.length; i++) o += Math.abs(t[i] - t[i - 1]); melhor = { n: 8, falhas, osc: Math.round(o / Math.max(1, t.length - 1)), ms: Math.round([...t].sort((x, y) => x - y)[t.length >> 1]) }; }
    if (!melhor.falhas) break;
  }
  let mbps = null;
  if (melhor.falhas < 8) {
    aviso('Medindo a velocidade');
    try {
      const r = await fetch('https://speed.cloudflare.com/__down?bytes=25000000', { cache: 'no-store', signal: AbortSignal.timeout(15000) }), le = r.body.getReader(), x = performance.now(); let n = 0;
      while (r.ok && performance.now() - x < 8000) { const { done, value } = await le.read(); if (done) break; n += value.length; }
      le.cancel().catch(() => {});
      if (n > 2e5) mbps = n * 8 / 1e6 / Math.max(.001, (performance.now() - x) / 1000);
    } catch {}
  }
  if (mbps) { vel = { mbps, quando: Date.now() }; guarda.poe('vel', vel); }
  return { ...melhor, mbps };
}

// ---------- rede ou servidor
export function decide(f) {
  const V = (lado, titulo, porque, fazer) => ({ lado, titulo, porque, fazer });
  const outra = 'Troque para outra rede (do Wi-Fi para os dados móveis, por exemplo) e repita o teste.';
  if (f.net.falhas >= f.net.n) return V('rede', 'É a rede do cliente', 'Este aparelho está sem acesso à internet.', 'Reinicie o roteador e confira o Wi-Fi. Se continuar, fale com a operadora.');
  const ruim = f.net.falhas * 5 >= f.net.n ? `a internet falhou em ${f.net.falhas} de ${f.net.n} tentativas` : f.net.osc > 80 ? `o tempo de resposta da internet está oscilando muito (${f.net.osc} ms)` : f.net.mbps && f.pede && f.net.mbps < f.pede ? `a velocidade (${N(f.net.mbps)} Mbps) não basta para os canais testados, que pedem ${N(f.pede)} Mbps` : f.net.mbps && !f.pede && f.net.mbps < 5 ? `a velocidade está baixa para vídeo (${N(f.net.mbps)} Mbps)` : '';
  const c = f.conta, n = f.bons + f.maus + f.duv;
  if (c?.st && !['Active', 'Trial'].includes(c.st)) return V('acesso', 'É o acesso, não a rede', ({ Expired: 'O acesso está vencido.', Banned: 'O acesso foi bloqueado pelo provedor.', Disabled: 'O acesso foi desativado pelo provedor.', Invalid: 'O servidor não aceitou o usuário ou a senha.' })[c.st] || 'O servidor informou que o acesso não está ativo.', 'Regularize o acesso com o provedor.');
  if (c?.max && c.uso >= c.max && !f.bons) return V('acesso', 'É o limite de conexões', `Todas as conexões do acesso estão em uso (${c.uso} de ${c.max}).`, 'Feche os outros aparelhos que usam a lista e repita o teste.');
  if (!f.aux && f.bloq) return V('duvida', ruim ? 'A internet tem problema' : 'A internet está boa', (ruim ? ruim[0].toUpperCase() + ruim.slice(1) + '. ' : '') + 'O navegador não deixa esta página testar o servidor, porque os links usam http.', 'Configure o servidor auxiliar em Ajustes, ou use o programa de computador.');
  if (f.bons) {
    if (ruim) return V('rede', 'É a rede do cliente', 'O servidor está funcionando, mas ' + ruim + '.', 'Chegue perto do roteador e pause downloads. Se continuar, fale com a operadora.');
    if (f.direto === false) return V('rede', 'É a rede ou a operadora do cliente', 'O servidor funciona visto de fora, mas este aparelho não consegue chegar até ele.', outra + ' Se funcionar lá, o problema é desta rede.');
    if (f.maus + f.duv) return V('canal', 'São canais específicos', 'A internet e o servidor estão bons, mas parte dos canais testados não abriu.', 'Use Testar todos para ver quais estão fora do ar e avise o provedor.');
    if (f.aux && f.direto == null) return V('ok', 'Internet e servidor estão bons', 'O servidor funciona visto de fora. Como o link usa http, o navegador não deixa conferir o caminho deste aparelho até ele.', 'Toque em VLC em um canal. Se não abrir, troque de rede: se funcionar na outra, o problema é a rede ou a operadora do cliente.');
    return V('ok', 'Nenhum problema agora', 'A internet, o servidor e os canais testados estão funcionando.', 'Se a TV ainda trava, o problema pode ser o Wi-Fi da TV, o aparelho ou o aplicativo.');
  }
  if (!n) return V('duvida', ruim ? 'A internet tem problema' : 'A internet está boa', (ruim ? ruim[0].toUpperCase() + ruim.slice(1) + '. ' : '') + 'Esta lista não tem canais que eu saiba testar.', 'Atualize a lista e repita.');
  if (f.duv === n) return V('duvida', 'Ainda não dá para separar', (ruim ? 'Além disso, ' + ruim + '. ' : 'A internet está boa. ') + 'O servidor não deixou o teste ser feito.' + (f.aux ? ' Alguns provedores bloqueiam acessos que não vêm da casa do cliente.' : ''), f.aux ? 'Toque em VLC em um canal, nesta rede e em outra. O programa de computador também resolve essa dúvida.' : 'Configure o servidor auxiliar em Ajustes, ou use o programa de computador.');
  if (f.aux) return V('servidor', f.duv ? 'Provavelmente é o servidor' : 'É o servidor', 'Os canais testados falharam também fora da rede do cliente.' + (ruim ? ' Além disso, ' + ruim + '.' : ' A internet do cliente está boa.'), 'Avise o provedor e envie o relatório.');
  if (ruim) return V('duvida', 'Ainda não dá para separar', 'Os canais não abriram, mas ' + ruim + '.', outra);
  return V('servidor', 'Provavelmente é o servidor', 'A internet do cliente está boa, mas os canais testados não abriram. Um bloqueio da operadora daria o mesmo sintoma.', outra);
}
async function diagnostica(l) {
  if (trab?.rodando || diag?.rodando) throw Error('Já existe um teste em andamento.');
  const d = diag = { id: l.id, rodando: true, agora: 'Começando', passos: [] };
  const passo = (n, v, s) => { d.passos.push([n, v, s]); desenha(); }, agora = s => { d.agora = s; desenha(); };
  try {
    const f = { aux: !!aux, bons: 0, maus: 0, duv: 0, pede: 0, direto: null, conta: null };
    f.net = await mede(agora);
    const x = f.net, caiu = x.falhas >= x.n;
    passo('Internet do cliente', caiu ? 'Sem resposta' : `${x.ms} ms, oscilação de ${x.osc} ms, ${x.falhas} de ${x.n} falharam`, caiu ? 'ruim' : x.falhas * 5 >= x.n || x.osc > 80 ? 'duv' : 'bom');
    if (!caiu) {
      passo('Velocidade', x.mbps ? N(x.mbps) + ' Mbps' : 'Não consegui medir', x.mbps ? 'bom' : 'duv');
      const web = l.canais.filter(c => linkBom(c.url)), bons = web.filter(c => c.st === 'ok'), outros = web.filter(c => c.st !== 'ok');
      for (const a of [bons, outros]) for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; }
      const am = [...bons, ...outros].slice(0, 3), alvo = l.url || am[0]?.url;
      f.bloq = !!am.length && !aux && seguro && am.every(c => /^http:/i.test(c.url));
      if (l.url) { agora('Consultando o acesso'); f.conta = await conta(l.url).catch(() => null); if (f.conta) { l.conta = f.conta; passo('Acesso', textoConta(f.conta), contaBoa(f.conta) ? 'bom' : 'ruim'); } }
      if (!f.bloq) {
        for (const [i, c] of am.entries()) {
          agora(`Testando o canal ${i + 1} de ${am.length}`);
          const r = await testa(c); aplica(c, r);
          r.st === 'ok' ? f.bons++ : r.st === 'fail' ? f.maus++ : f.duv++;
          if (r.taxa) f.pede = Math.max(f.pede, minimo(r.taxa));
        }
        if (am.length) passo(aux ? 'Canais, vistos de fora' : 'Canais', `${f.bons} de ${am.length} funcionaram`, f.bons === am.length ? 'bom' : f.bons ? 'duv' : 'ruim');
        if (f.pede) passo('Mínimo para esses canais', N(f.pede) + ' Mbps', x.mbps && x.mbps < f.pede ? 'ruim' : 'bom');
        if (aux && alvo && !(seguro && /^http:/i.test(alvo))) { agora('Testando o caminho até o servidor'); f.direto = await alcanca(new URL('/', alvo).href); passo('Deste aparelho ao servidor', f.direto ? 'Conecta' : 'Não conecta', f.direto ? 'bom' : 'ruim'); }
      } else passo('Servidor', 'O navegador não deixa testar', 'duv');
      d.host = alvo && new URL(alvo).hostname; await grava(l);
    }
    d.v = decide(f); d.quando = Date.now();
  } catch (e) { diag = null; throw e; } finally { d.rodando = false; desenha(); }
}

// ---------- tela
const contaBoa = c => !c.st || ['Active', 'Trial'].includes(c.st);
const textoConta = c => 'Acesso ' + (({ Active: 'ativo', Trial: 'em teste', Expired: 'vencido', Banned: 'bloqueado', Disabled: 'desativado', Invalid: 'com usuário ou senha inválidos' })[c.st] || 'sem situação informada') + (c.vence ? ', vence em ' + new Date(c.vence * 1000).toLocaleDateString('pt-BR') : '') + (c.max ? `, ${c.uso} de ${c.max} conexões em uso` : '');
const conte = l => { const r = { ok: 0, fail: 0, warn: 0 }; for (const c of l.canais) if (c.st) r[c.st]++; return r; };
function filtra(l) { const q = $('busca').value.trim().toLowerCase(), g = $('grupo').value, s = $('sit').value; return l.canais.filter(c => (!q || c.nome.toLowerCase().includes(q)) && (!g || '=' + c.grupo === g) && (!s || (s === '-' ? !c.st : c.st === s))); }
let pend = 0; const agenda = () => { if (!pend) pend = setTimeout(() => { pend = 0; desenha(); }, 500); };

function desenha() {
  $('listas').replaceChildren(...listas.map(l => {
    const n = conte(l), t = n.ok + n.fail + n.warn, b = h('span', { class: 'barra' });
    for (const [k, c] of [['ok', 'o'], ['warn', 'w'], ['fail', 'f']]) { const i = h('i', { class: c }); i.style.width = (l.canais.length ? n[k] / l.canais.length * 100 : 0) + '%'; b.append(i); }
    return h('button', { class: 'lista', 'aria-current': l.id === atual, onclick: () => { atual = l.id; guarda.poe('atual', atual); limpa(); grupos(); desenha(); } }, h('b', {}, l.nome), b, h('small', {}, l.erro ? 'Problema ao abrir' : t ? `${N(n.ok)} de ${N(t)} testados funcionam` : N(l.canais.length) + (l.canais.length === 1 ? ' canal' : ' canais') + ', sem teste'));
  }));
  const l = L(); $('vazio').hidden = !!l; $('tela').hidden = !l; if (!l) return;
  const n = conte(l), roda = !!trab?.rodando, dg = !!diag?.rodando;
  $('nome').textContent = l.nome; $('meta').textContent = (l.url ? 'Lista atualizada em ' : 'Adicionada em ') + new Date(l.quando).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  $('erro').hidden = !l.erro; $('erro').textContent = l.erro + (l.erro && l.canais.length ? ' Mostrando a última versão guardada.' : '');
  const http = l.canais.some(c => /^http:/i.test(c.url)); $('precisaAux').hidden = !!aux || !seguro || !http; $('precisaAux').firstElementChild.textContent = 'Esta lista tem links http://, que o navegador não deixa testar. O servidor auxiliar resolve isso.';
  $('conta').hidden = !l.conta; if (l.conta) { $('conta').textContent = textoConta(l.conta) + '.'; $('conta').className = 'nota ' + (contaBoa(l.conta) ? 'bom' : 'ruim'); }
  $('nt').textContent = N(l.canais.length); $('no').textContent = N(n.ok); $('nf').textContent = N(n.fail); $('nw').textContent = N(n.warn);
  for (const i of ['rapido', 'todos', 'rede']) $(i).disabled = roda || dg || !l.canais.length; $('atualizar').disabled = ocupado || !l.url || roda || dg; $('veloc').disabled = ocupado || dg || roda; $('salvar').disabled = !n.ok;
  $('todos').textContent = $('busca').value || $('grupo').value || $('sit').value ? 'Testar os filtrados' : 'Testar todos';
  $('internet').textContent = vel ? `Sua internet: ${N(vel.mbps)} Mbps, medida em ${new Date(vel.quando).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}.` : 'Meça sua internet para ver se ela dá conta de cada canal. Gasta até 25 MB.';
  const t = trab, meu = t?.id === l.id; $('teste').hidden = !(roda || meu); $('parar').hidden = !roda;
  if (t) { $('tt').textContent = roda ? `Testando ${meu ? '' : 'outra lista: '}${N(t.feitos)} de ${N(t.total)}` : t.parar ? `Teste parado em ${N(t.feitos)} de ${N(t.total)}` : `Teste concluído: ${N(t.feitos)} ${t.feitos === 1 ? 'canal' : 'canais'}`; $('tp').max = t.total; $('tp').value = t.feitos; }
  $('diag').hidden = diag?.id !== l.id;
  if (diag?.id === l.id) { const v = diag.v; $('dv').textContent = v ? v.titulo : diag.agora + '...'; $('dv').className = v ? { ok: 'bom', rede: 'ruim', servidor: 'ruim' }[v.lado] || 'duv' : ''; $('dw').textContent = v ? v.porque : 'Leva cerca de 1 minuto e gasta até 25 MB, mais os canais testados.'; $('dx').textContent = v ? 'O que fazer: ' + v.fazer : ''; $('copiaRel').hidden = !v; $('ds').replaceChildren(...diag.passos.flatMap(([a, b, c]) => [h('dt', {}, a), h('dd', { class: c }, b)])); }
  const f = filtra(l), W = { ok: ['Funcionando', 'bom'], fail: ['Fora do ar', 'ruim'], warn: ['A conferir', 'duv'] };
  $('canais').replaceChildren(...f.slice(0, mostra).map(c => {
    const [s, k] = W[c.st] || ['Não testado', 'mut'], m = minimo(c.taxa), x = minimo(c.taxaMax);
    const da = m && vel ? vel.mbps >= m ? h('small', { class: 'bom' }, 'Sua internet dá conta' + (x > m && vel.mbps < x ? ', mas não na máxima' : '')) : h('small', { class: 'ruim' }, 'Sua internet não basta') : '';
    if (da) da.style.color = 'inherit';
    return h('li', {}, h('div', {}, c.nome, h('small', {}, c.grupo)),
      h('div', { class: 'dados' }, h('div', {}, h('span', { class: k }, s), h('small', {}, c.st ? c.msg + (c.st === 'ok' && c.ms ? ` em ${N(Math.max(c.ms, 100) / 1000)} s` : '') : '')),
        h('div', m && vel ? { class: vel.mbps >= m ? 'bom' : 'ruim' } : {}, m ? `Mínimo ${N(m)} Mbps` : c.st === 'ok' ? h('span', { class: 'mut' }, 'Consumo não medido') : '', x > m ? h('small', {}, `${N(x)} Mbps na qualidade máxima`) : '', da)),
      h('div', { class: 'bts' }, Object.assign(h('button', { onclick: faz(() => roda1(l, c)) }, 'Testar'), { disabled: roda || dg }), h('button', { onclick: faz(() => vlc(c)) }, 'VLC'), h('button', { onclick: faz(async () => { await navigator.clipboard.writeText(c.url); avisa('Link copiado. Ele pode conter sua senha.'); }) }, 'Copiar')));
  }));
  if (!f.length) $('canais').append(h('li', {}, 'Nenhum canal encontrado.'));
  $('mais').hidden = f.length <= mostra; $('mais').textContent = `Mostrar mais (${N(f.length - mostra)} restantes)`;
}
const roda1 = (l, c) => roda(l, [c]);
function grupos() { const l = L(), m = new Map(), g = $('grupo').value; if (!l) return; for (const c of l.canais) m.set(c.grupo, (m.get(c.grupo) || 0) + 1); $('grupo').replaceChildren(h('option', { value: '' }, 'Todos os grupos'), ...[...m].map(([k, n]) => h('option', { value: '=' + k }, `${k} (${N(n)})`))); $('grupo').value = g; if ($('grupo').value !== g) $('grupo').value = ''; }
function limpa() { mostra = 60; $('busca').value = $('grupo').value = $('sit').value = ''; }
const nomeArq = s => (s.replace(/[^\p{L}\d _-]/gu, '').trim() || 'lista') + '.m3u';
function baixaArq(nome, txt) { const a = h('a', { href: URL.createObjectURL(new Blob([txt], { type: 'audio/x-mpegurl' })), download: nomeArq(nome) }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); }
const linha = c => `#EXTINF:-1 group-title="${c.grupo.replace(/"/g, "'")}",${c.nome}\n${c.ua ? '#EXTVLCOPT:http-user-agent=' + c.ua + '\n' : ''}${c.ref ? '#EXTVLCOPT:http-referrer=' + c.ref + '\n' : ''}${c.url}\n`;
function vlc(c) {
  if (!linkBom(c.url)) throw Error('Esse tipo de link não pode ser aberto aqui. Use Copiar.');
  const u = new URL(c.url); u.hash = '';
  if (android) location.href = `intent://${u.href.slice(u.protocol.length + 2)}#Intent;scheme=${u.protocol.slice(0, -1)};action=android.intent.action.VIEW;type=video/*;package=org.videolan.vlc;end`;
  else if (ios) location.href = 'vlc-x-callback://x-callback-url/stream?url=' + encodeURIComponent(u.href);
  else return baixaArq(c.nome, '#EXTM3U\n' + linha(c)), avisa('Baixei um arquivo. Abra-o com o VLC.');
  avisa('Se nada abrir, instale o VLC, que é gratuito.');
}

// ---------- ações
function abreLista(l) { editando = l; $('dlt').textContent = l ? 'Editar lista' : 'Adicionar lista'; $('lNome').value = l?.nome || ''; $('lUrl').value = l?.url || ''; $('lArq').value = $('lTxt').value = $('lErro').textContent = ''; $('outros').hidden = !!l; $('lbUrl').hidden = !!l && !l.url; $('lDel').hidden = !l; $('lDel').textContent = 'Excluir lista'; $('dLista').showModal(); }
$('nova').onclick = $('nova2').onclick = () => abreLista(null); $('editar').onclick = () => abreLista(L());
document.querySelectorAll('[data-fecha]').forEach(b => b.onclick = () => b.closest('dialog').close());
$('fLista').onsubmit = async e => {
  e.preventDefault(); $('lErro').textContent = ''; $('lOk').disabled = true; $('lOk').textContent = 'Abrindo...';
  try {
    const nome = $('lNome').value.trim(), url = $('lUrl').value.trim(), arq = $('lArq').files[0], txt = arq ? await arq.text() : $('lTxt').value;
    if (editando) {
      const l = editando; if ((trab?.rodando || diag?.rodando) && l.url !== url) throw Error('Pare o teste antes de trocar o link.');
      if (l.url && !linkBom(url)) throw Error('O link precisa começar com http:// ou https://');
      if (nome) l.nome = nome; if (l.url && l.url !== url) { l.url = url; await atualiza(l); } else await grava(l);
    } else {
      const l = { id: crypto.randomUUID(), nome: nome || arq?.name.replace(/\.\w+$/, '') || 'Lista ' + (listas.length + 1), url: '', criada: Date.now(), quando: Date.now(), erro: '', conta: null, canais: [] };
      if (txt.trim()) { l.canais = lerM3U(txt); if (!l.canais.length) throw Error('Não encontrei canais no formato M3U.'); await grava(l); }
      else { if (!linkBom(url)) throw Error('Informe um link http:// ou https://, um arquivo ou o texto da lista.'); l.url = url; await atualiza(l); }
      listas.push(l); atual = l.id; guarda.poe('atual', atual); limpa(); navigator.storage?.persist?.().catch(() => {});
    }
    $('dLista').close(); grupos(); desenha();
  } catch (x) { $('lErro').textContent = x.message; }
  $('lOk').disabled = false; $('lOk').textContent = 'Salvar';
};
$('lDel').onclick = faz(async () => { if ($('lDel').textContent !== 'Confirmar exclusão') { $('lDel').textContent = 'Confirmar exclusão'; return; } const l = editando; if (trab?.id === l.id) { trab.parar = true; } await bd('readwrite', s => s.delete(l.id)); listas = listas.filter(x => x !== l); atual = listas[0]?.id ?? null; guarda.poe('atual', atual); $('dLista').close(); limpa(); grupos(); desenha(); });

const abreAux = () => { $('aUrl').value = aux?.url || ''; $('aChave').value = aux?.chave || ''; $('aMsg').textContent = ''; $('aDel').hidden = !aux; $('dAux').showModal(); };
$('abreAux').onclick = $('abreAux2').onclick = abreAux;
$('fAux').onsubmit = async e => {
  e.preventDefault(); const a = { url: $('aUrl').value.trim(), chave: $('aChave').value.trim() }; $('aMsg').className = 'ruim';
  if (!linkBom(a.url) || seguro && !a.url.startsWith('https:')) { $('aMsg').textContent = 'O endereço precisa começar com https://'; return; }
  $('aOk').disabled = true;
  try { await pedeAux({ op: 'ola' }, a, 15000); aux = a; guarda.poe('aux', a); $('dAux').close(); avisa('Servidor auxiliar funcionando.'); desenha(); if (L()?.erro && L().url) await atualiza(L()), grupos(), desenha(); } catch (x) { $('aMsg').textContent = x.message; }
  $('aOk').disabled = false;
};
$('aDel').onclick = () => { aux = null; guarda.poe('aux', null); $('dAux').close(); desenha(); };

$('rapido').onclick = faz(async () => { const l = L(), a = filtra(l); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } await roda(l, a.slice(0, 20)); });
$('todos').onclick = faz(() => roda(L(), filtra(L()))); $('parar').onclick = () => { trab.parar = true; $('parar').hidden = true; };
$('rede').onclick = faz(() => diagnostica(L()));
$('veloc').onclick = faz(async () => { ocupado = true; $('veloc').textContent = 'Medindo...'; desenha(); try { const r = await mede(); if (!r.mbps) throw Error(r.falhas >= r.n ? 'Este aparelho está sem internet.' : 'Não consegui medir a velocidade agora.'); } finally { ocupado = false; $('veloc').textContent = 'Medir minha internet'; desenha(); } });
$('atualizar').onclick = faz(async () => { ocupado = true; $('atualizar').textContent = 'Atualizando...'; desenha(); try { await atualiza(L()); grupos(); } finally { ocupado = false; $('atualizar').textContent = 'Atualizar lista'; desenha(); } });
$('salvar').onclick = () => { const l = L(); baixaArq(l.nome + ' - funcionando', '#EXTM3U\n' + l.canais.filter(c => c.st === 'ok').map(linha).join('')); };
$('copiaRel').onclick = faz(async () => { const d = diag, v = d.v; await navigator.clipboard.writeText(['Diagnóstico: rede ou servidor', new Date(d.quando).toLocaleString('pt-BR'), d.host ? 'Servidor: ' + d.host : '', 'Resultado: ' + v.titulo, v.porque, 'O que fazer: ' + v.fazer, '', ...d.passos.map(p => p[0] + ': ' + p[1])].join('\n')); avisa('Relatório copiado, sem usuário nem senha.'); });
let tb; $('busca').oninput = () => { clearTimeout(tb); tb = setTimeout(() => { mostra = 60; desenha(); }, 250); }; $('grupo').onchange = $('sit').onchange = () => { mostra = 60; desenha(); }; $('mais').onclick = () => { mostra += 60; desenha(); };

// ---------- instalação
let convite = null; const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
$('instalar').hidden = !!instalado;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); convite = e; });
addEventListener('appinstalled', () => { $('instalar').hidden = true; avisa('Aplicativo instalado.'); });
$('instalar').onclick = async () => {
  if (convite) { const c = convite; convite = null; c.prompt(); return; }
  $('iTxt').textContent = ios ? 'No Safari, toque em Compartilhar e depois em Adicionar à Tela de Início.' : android ? 'Abra o menu do navegador (três pontos) e toque em Instalar aplicativo ou Adicionar à tela inicial.' : 'No Chrome ou no Edge, clique no ícone de instalar na barra de endereço. Se ele não aparecer, o aplicativo já pode estar instalado.';
  $('dInst').showModal();
};
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});

try { listas = (await bd('readonly', s => s.getAll())).sort((a, b) => a.criada - b.criada); } catch { avisa('Este navegador não deixou guardar dados. As listas somem ao fechar.'); }
if (!L()) atual = listas[0]?.id ?? null;
grupos(); desenha();
