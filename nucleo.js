// Leitura de listas e teste de canais. Usado pela página e pelo servidor auxiliar.
export const UA = 'VLC/3.0.21 LibVLC/3.0.21';
const CAP = 4 << 20;

export function lerM3U(s, base) {
  s = s.replace(/^\ufeff/, '');
  if (/^\s*[<{]/.test(s)) return [];
  if (base && /#EXT-X-(TARGETDURATION|STREAM-INF)/.test(s)) return [{ nome: 'Canal único', grupo: 'Sem grupo', url: base }];
  const out = [];
  let c = {};
  for (let l of s.split(/[\r\n]+/)) {
    l = l.trim();
    if (!l) continue;
    if (l.startsWith('#EXTINF')) {
      c = {};
      let q = false;
      for (let i = 0; i < l.length; i++) {
        if (l[i] === '"') q = !q;
        else if (l[i] === ',' && !q) { c.nome = l.slice(i + 1).trim(); break; }
      }
      c.grupo = /group-title="([^"]*)"/i.exec(l)?.[1].trim();
      c.nome ||= /tvg-name="([^"]*)"/i.exec(l)?.[1];
    } else if (l.startsWith('#EXTGRP:')) c.grupo ||= l.slice(8).trim();
    else if (/^#EXTVLCOPT:http-user-agent=/i.test(l)) c.ua = l.slice(l.indexOf('=') + 1);
    else if (/^#EXTVLCOPT:http-referrer=/i.test(l)) c.ref = l.slice(l.indexOf('=') + 1);
    else if (l[0] !== '#') {
      const p = l.indexOf('|');
      if (p > 0) {
        for (const [k, v] of new URLSearchParams(l.slice(p + 1))) {
          if (/^user-agent$/i.test(k)) c.ua = v;
          if (/^referr?er$/i.test(k)) c.ref = v;
        }
        l = l.slice(0, p);
      }
      if (!l.includes('://')) { try { l = new URL(l, base).href; } catch { c = {}; continue; } }
      c.url = l; c.nome ||= 'Sem nome'; c.grupo ||= 'Sem grupo';
      out.push(c); c = {};
    }
  }
  return out;
}

export function explicaCodigo(c) {
  if (c === 401 || c === 403) return `Acesso negado (${c})`;
  if (c === 404 || c === 410) return `Não existe mais (${c})`;
  if (c === 429 || c === 458) return `Limite de conexões (${c})`;
  if (c >= 520 && c <= 530) return `Servidor não respondeu (${c})`;
  if (c >= 500) return `Erro no servidor (${c})`;
  return `Resposta inesperada (${c})`;
}

// Internet mínima: consumo mais 50% de folga, de meio em meio Mbps.
export const minimo = r => r > 0 ? Math.ceil(r * 3) / 2 : 0;

const texto = b => new TextDecoder().decode(b);
const acha = (b, seq, ate = b.length) => { fora: for (let i = 0; i + seq.length <= ate; i++) { for (let j = 0; j < seq.length; j++) if (b[i + j] !== seq[j]) continue fora; return i; } return -1; };
const visao = b => new DataView(b.buffer, b.byteOffset, b.byteLength);

class Leitor {
  constructor(r) { this.r = r.body?.getReader(); this.b = new Uint8Array(65536); this.n = 0; this.fim = !this.r; }
  get dados() { return this.b.subarray(0, this.n); }
  async ate(n) {
    while (this.n < n && !this.fim) {
      const { done, value } = await this.r.read();
      if (done) { this.fim = true; break; }
      if (this.n + value.length > this.b.length) { const x = new Uint8Array(Math.max(this.b.length * 2, this.n + value.length)); x.set(this.dados); this.b = x; }
      this.b.set(value, this.n); this.n += value.length;
    }
    return this.dados;
  }
  fecha() { this.r?.cancel().catch(() => {}); }
}

const sincronia = b => { for (let k = 0; k < 188 && k + 376 < b.length; k++) if (b[k] === 0x47 && b[k + 188] === 0x47 && b[k + 376] === 0x47) return k; return -1; };
function pareceVideo(b) {
  if (sincronia(b) >= 0) return true;
  if (/^(ftyp|styp|moof|moov|mdat|sidx)$/.test(String.fromCharCode(...b.subarray(4, 8)))) return true;
  return [[0x1a, 0x45, 0xdf, 0xa3], [0x46, 0x4c, 0x56], [0x49, 0x44, 0x33], [0x52, 0x49, 0x46, 0x46], [0x4f, 0x67, 0x67, 0x53], [0xff, 0xf1], [0xff, 0xf9], [0xff, 0xfb]].some(p => p.every((x, i) => b[i] === x));
}

// Relógio interno (PCR) da transmissão: bytes entre dois instantes.
async function taxaTS(l) {
  let k = sincronia(l.dados), pid = -1, t0 = 0, k0 = 0, r = 0;
  if (k < 0) return 0;
  for (;;) {
    const b = l.dados;
    for (; k + 188 <= b.length; k += 188) {
      if (b[k] !== 0x47) return r;
      if (!(b[k + 3] & 0x20) || b[k + 4] < 7 || !(b[k + 5] & 0x10)) continue;
      const id = (b[k + 1] & 31) << 8 | b[k + 2];
      const t = (((b[k + 6] << 24 | b[k + 7] << 16 | b[k + 8] << 8 | b[k + 9]) >>> 0) * 2 + (b[k + 10] >> 7)) / 90000;
      if (pid < 0) { pid = id; t0 = t; k0 = k; continue; }
      if (id !== pid) continue;
      const d = t - t0;
      if (d < 0 || d > 60) { t0 = t; k0 = k; continue; }
      if (d >= .5) r = (k - k0) * 8 / 1e6 / d;
      if (d >= 2) return r;
    }
    if (l.n >= CAP || l.fim) return r;
    try { await l.ate(l.n + 65536); } catch { return r; }
  }
}

async function taxaMP4(l, r, abrir) {
  const total = +r.headers.get('content-length');
  if (!total) return 0;
  let b = await l.ate(4096), base = 0, off = 0;
  for (let i = 0; i < 12; i++) {
    let p = off - base;
    if (p < 0 || p + 16 > b.length) {
      if (off + 16 > total) return 0;
      l.fecha();
      const x = await abrir(r.url, { Range: `bytes=${off}-${Math.min(total - 1, off + 4095)}` });
      if (x.status !== 206) { x.body?.cancel(); return 0; }
      b = new Uint8Array(await x.arrayBuffer()); base = off; p = 0;
      if (b.length < 16) return 0;
    }
    const v = visao(b);
    let tam = v.getUint32(p);
    if (tam === 1) tam = Number(v.getBigUint64(p + 8));
    if (String.fromCharCode(...b.subarray(p + 4, p + 8)) === 'moov') {
      const j = acha(b.subarray(p), [0x6d, 0x76, 0x68, 0x64]);
      if (j < 0 || p + j + 40 > b.length) return 0;
      const q = p + j + 4, v1 = b[q] === 1;
      const esc = v.getUint32(q + (v1 ? 20 : 12)), dur = v1 ? Number(v.getBigUint64(q + 24)) : v.getUint32(q + 16);
      return esc && dur ? total * 8 / 1e6 / (dur / esc) : 0;
    }
    if (tam < 8) return 0;
    off += tam;
  }
  return 0;
}

async function taxaMKV(l, r) {
  const total = +r.headers.get('content-length');
  if (!total) return 0;
  let b = await l.ate(131072);
  const i = acha(b, [0x15, 0x49, 0xa9, 0x66]);
  if (i < 0) return 0;
  b = b.subarray(i, i + 4096);
  let esc = 1e6;
  const s = acha(b, [0x2a, 0xd7, 0xb1]);
  if (s >= 0) { esc = 0; for (const x of b.subarray(s + 4, s + 4 + (b[s + 3] & 127))) esc = esc * 256 + x; }
  let d = 0, j = acha(b, [0x44, 0x89, 0x88]);
  if (j >= 0 && j + 11 <= b.length) d = visao(b).getFloat64(j + 3);
  else if ((j = acha(b, [0x44, 0x89, 0x84])) >= 0 && j + 7 <= b.length) d = visao(b).getFloat32(j + 3);
  d = d * esc / 1e9;
  return d > 0 ? total * 8 / 1e6 / d : 0;
}

// Testa um endereço. Devolve {st: ok|fail|warn, msg, ms, taxa, taxaMax}; lança erro se não conectar.
export async function provar(url, { ua, ref, cabecalhos = true, prazo = 14000 } = {}) {
  const ctl = new AbortController(), t0 = Date.now(), abertos = [];
  const tempo = setTimeout(() => ctl.abort(), prazo);
  const abrir = (u, extra = {}) => fetch(u, { signal: ctl.signal, redirect: 'follow', cache: 'no-store', headers: cabecalhos ? { 'User-Agent': ua || UA, ...(ref ? { Referer: ref } : {}), ...extra } : extra });
  const fim = (st, msg, ms, taxa = 0, taxaMax = taxa) => ({ st, msg, ms: ms ?? Date.now() - t0, taxa, taxaMax });
  let anunciada = [], variantes = 0, dur = 0, seg = false;
  try {
    for (let nivel = 0; nivel < 5; nivel++) {
      const r = await abrir(url), l = new Leitor(r);
      abertos.push(l);
      if (!r.ok) {
        return fim([401, 403, 429, 458].includes(r.status) ? 'warn' : 'fail', explicaCodigo(r.status));
      }
      const b = await l.ate(1024);
      if (!b.length) return fim('fail', 'Respondeu sem enviar vídeo');
      const ini = texto(b).replace(/^\ufeff/, '').trimStart(), ct = (r.headers.get('content-type') || '').toLowerCase();
      if (ini.startsWith('#EXTM3U')) {
        const s = texto(await l.ate(CAP)), linhas = s.split('\n').map(x => x.trim());
        const mestre = s.includes('#EXT-X-STREAM-INF'), end = linhas.filter(x => x && x[0] !== '#');
        const prox = mestre ? end[0] : end.at(-1);
        if (!prox) return fim('fail', 'Playlist sem vídeo');
        if (mestre) {
          const inf = linhas.filter(x => x.startsWith('#EXT-X-STREAM-INF'));
          variantes = inf.length;
          anunciada = inf.map(x => +(/[:,]BANDWIDTH=(\d+)/.exec(x)?.[1] || 0) / 1e6).filter(x => x >= .1);
        } else {
          dur = +(linhas.filter(x => x.startsWith('#EXTINF:')).at(-1)?.slice(8).split(',')[0] || 0);
          if (s.includes('#EXT-X-BYTERANGE')) dur = 0;
          seg = true;
        }
        url = new URL(prox, r.url || url).href;
        continue;
      }
      if (ct.includes('text/html') || ini[0] === '<' || ini[0] === '{') return ini.includes('<MPD') ? fim('warn', 'Formato DASH: confira no player') : fim('fail', 'Enviou uma página, não vídeo');
      if (!pareceVideo(b) && !/^(video|audio)\//.test(ct) && !nivel) return fim('warn', 'Respondeu, mas não reconheci o vídeo');
      const ms = Date.now() - t0;
      let taxa = 0;
      try {
        if (variantes > 1 && anunciada.length) return fim('ok', 'Enviou vídeo', ms, Math.min(...anunciada), Math.max(...anunciada));
        if (seg) {
          let tam = +r.headers.get('content-length');
          if (!tam && dur) { await l.ate(16 << 20); tam = l.fim ? l.n : 0; }
          taxa = dur ? tam * 8 / 1e6 / dur : 0;
        } else if (String.fromCharCode(...b.subarray(4, 8)) === 'ftyp') taxa = await taxaMP4(l, r, abrir);
        else if (b[0] === 0x1a && b[1] === 0x45) taxa = await taxaMKV(l, r);
        else taxa = await taxaTS(l);
      } catch { /* o canal funciona; só não deu para medir */ }
      return fim('ok', 'Enviou vídeo', ms, taxa || anunciada[0] || 0);
    }
    return fim('fail', 'Playlist inválida');
  } catch (e) {
    if (ctl.signal.aborted) return fim('fail', 'Demorou demais para responder');
    throw e;
  } finally {
    clearTimeout(tempo);
    abertos.forEach(l => l.fecha());
  }
}

// Provedores no padrão Xtream informam vencimento e conexões.
export async function verConta(lista, cabecalhos = true) {
  try {
    const u = new URL(lista), q = u.searchParams, us = q.get('username'), se = q.get('password');
    if (!u.pathname.endsWith('/get.php') || !us || !se) return null;
    u.pathname = u.pathname.replace(/get\.php$/, 'player_api.php');
    u.search = new URLSearchParams({ username: us, password: se });
    const r = await fetch(u, { signal: AbortSignal.timeout(15000), cache: 'no-store', headers: cabecalhos ? { 'User-Agent': UA } : {} });
    const i = r.ok && (await r.json()).user_info;
    if (!i) return null;
    return { st: i.auth !== undefined && !+i.auth ? 'Invalid' : String(i.status || ''), vence: +i.exp_date || 0, uso: +i.active_cons || 0, max: +i.max_connections || 0 };
  } catch { return null; }
}
