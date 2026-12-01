// Gestor de Posts — aprovação de postagens do Instagram (via Zernio),
// biblioteca de carrosséis/PDFs gerados pelos agentes e calendário do mês.
// Node puro, sem dependências. http://127.0.0.1:8830
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 8830);
const ZERNIO = (process.env.ZERNIO_BASE || 'https://zernio.com/api/v1').replace(/\/$/, '');
const CONFIG_FILE = path.join(ROOT, 'config.local.json');
const DADOS = process.env.DADOS_DIR || path.join(ROOT, 'dados');
const DECISOES_FILE = path.join(DADOS, 'decisoes.json');
const ANUNCIOS_FILE = path.join(DADOS, 'anuncios.json');
const RESPOSTAS_ADS_FILE = path.join(DADOS, 'anuncios-respostas.json');
const DOCS = path.join(os.homedir(), 'Documents');

const PASTAS_PADRAO = [
  { nome: 'Carrosséis', caminho: path.join(DOCS, 'Carrosseis') },
  { nome: 'Roteiros', caminho: path.join(DOCS, 'Roteiros') },
];

fs.mkdirSync(DADOS, { recursive: true });

function lerJson(file, padrao) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return padrao; }
}
function salvarJson(file, obj) {
  fs.writeFileSync(file, JSON.stringify(obj, null, 2), 'utf8');
}
function config() {
  const c = lerJson(CONFIG_FILE, {});
  return {
    zernioKey: process.env.ZERNIO_API_KEY || c.zernioKey || '',
    timezone: c.timezone || 'America/Sao_Paulo',
    pastas: process.env.GP_PASTAS ? JSON.parse(process.env.GP_PASTAS) : Array.isArray(c.pastas) && c.pastas.length ? c.pastas : PASTAS_PADRAO,
    horarioPadrao: c.horarioPadrao || '19:00',
  };
}

// ---------------------------------------------------------------- Zernio
async function zernio(metodo, rota, corpo) {
  const { zernioKey } = config();
  if (!zernioKey) { const e = new Error('Chave do Zernio não configurada.'); e.status = 412; throw e; }
  const r = await fetch(ZERNIO + rota, {
    method: metodo,
    headers: { Authorization: 'Bearer ' + zernioKey, 'Content-Type': 'application/json' },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const txt = await r.text();
  let dados; try { dados = txt ? JSON.parse(txt) : {}; } catch { dados = { raw: txt }; }
  if (!r.ok && r.status !== 207) {
    const e = new Error((dados && (dados.error || dados.message)) || ('Zernio respondeu ' + r.status));
    e.status = r.status; e.detalhe = dados; throw e;
  }
  return dados;
}

let cacheContas = null;
async function contas(forcar) {
  if (cacheContas && !forcar && Date.now() - cacheContas.t < 5 * 60e3) return cacheContas.v;
  const d = await zernio('GET', '/accounts');
  const v = (d.accounts || []).map(a => ({ id: a._id, plataforma: a.platform, usuario: a.username, nome: a.displayName, ativa: a.isActive !== false }));
  cacheContas = { t: Date.now(), v };
  return v;
}

async function listarPosts(de, ate) {
  const todos = [];
  for (let page = 1; page <= 20; page++) {
    const q = new URLSearchParams({ page: String(page), limit: '100' });
    if (de) q.set('fromDate', de);
    if (ate) q.set('toDate', ate);
    const d = await zernio('GET', '/posts?' + q);
    todos.push(...(d.posts || []));
    const p = d.pagination || {};
    if (!p.pages || page >= p.pages) break;
  }
  return todos;
}

function resumoPost(p, decisoes, espelhos = {}) {
  const tags = p.tags || [];
  const recusado = tags.includes('recusado');
  let estado = p.status;
  if (recusado && (p.status === 'draft' || p.status === 'cancelled')) estado = 'recusado';
  else if (p.status === 'draft' || p.status === 'pending_approval') estado = 'pendente';
  return {
    id: p._id,
    titulo: p.title || '',
    legenda: p.content || '',
    status: p.status,
    estado,
    quando: p.scheduledFor || p.publishedAt || null,
    criadoEm: p.createdAt,
    timezone: p.timezone,
    midias: (p.mediaItems || []).map(m => ({ url: m.url, tipo: m.type || (/\.(mp4|mov|webm|m4v)(\?|$)/i.test(m.url) ? 'video' : 'image') })),
    plataformas: (p.platforms || []).map(x => ({ plataforma: x.platform, conta: x.accountId && (x.accountId._id || x.accountId), status: x.status, url: x.platformPostUrl, tipo: x.platformSpecificData && x.platformSpecificData.contentType })),
    tags,
    decisao: decisoes[p._id] || null,
    espelho: espelhos[p._id] || null,
  };
}

function plataformasPara(post, contasLista) {
  const atuais = (post.platforms || []).map(x => {
    const o = { platform: x.platform, accountId: x.accountId && (x.accountId._id || x.accountId) };
    if (x.customContent) o.customContent = x.customContent;
    if (x.customMedia) o.customMedia = x.customMedia;
    if (x.platformSpecificData) o.platformSpecificData = x.platformSpecificData;
    return o;
  }).filter(x => x.accountId);
  if (atuais.length) return atuais;
  const ig = contasLista.find(c => c.plataforma === 'instagram' && c.ativa);
  if (!ig) throw Object.assign(new Error('Nenhuma conta de Instagram ativa no Zernio.'), { status: 400 });
  return [{ platform: 'instagram', accountId: ig.id }];
}

function registrar(id, decisao) {
  const d = lerJson(DECISOES_FILE, {});
  d[id] = { ...decisao, em: new Date().toISOString() };
  salvarJson(DECISOES_FILE, d);
}

// ---------------------------------------------------------- biblioteca
const EXT_IMG = /\.(png|jpe?g|webp|gif)$/i;
const EXT_DOC = /\.(pdf)$/i;
const EXT_TXT = /\.(md|txt)$/i;

function dentroDasPastas(arquivo) {
  const alvo = path.resolve(arquivo).toLowerCase();
  return config().pastas.some(p => {
    const base = path.resolve(p.caminho).toLowerCase() + path.sep;
    return alvo.startsWith(base);
  });
}

function listarDir(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
}

// Um "item" da biblioteca é uma pasta de projeto (carrossel) ou um arquivo solto.
function biblioteca() {
  const itens = [];
  for (const pasta of config().pastas) {
    for (const ent of listarDir(pasta.caminho)) {
      const full = path.join(pasta.caminho, ent.name);
      if (ent.isDirectory()) {
        const versoes = [];
        const coletar = (dir, nome) => {
          const imgs = listarDir(dir).filter(e => e.isFile() && EXT_IMG.test(e.name) && !/^(bg|capa|foto)/i.test(e.name))
            .map(e => path.join(dir, e.name)).sort();
          if (imgs.length) versoes.push({ nome, imagens: imgs });
        };
        coletar(full, 'principal');
        for (const sub of listarDir(full)) {
          if (sub.isDirectory() && !/^(fotos|img|assets|novas)$/i.test(sub.name)) coletar(path.join(full, sub.name), sub.name);
        }
        const pdfs = [], textos = [];
        const varrer = (dir, nivel) => {
          for (const e of listarDir(dir)) {
            const f = path.join(dir, e.name);
            if (e.isFile() && EXT_DOC.test(e.name)) pdfs.push(f);
            else if (e.isFile() && EXT_TXT.test(e.name)) textos.push(f);
            else if (e.isDirectory() && nivel < 2) varrer(f, nivel + 1);
          }
        };
        varrer(full, 0);
        if (!versoes.length && !pdfs.length && !textos.length) continue;
        versoes.sort((a, b) => b.nome.localeCompare(a.nome, 'pt', { numeric: true }));
        let mtime = 0;
        for (const f of [...versoes.flatMap(v => v.imagens), ...pdfs, ...textos]) {
          try { mtime = Math.max(mtime, fs.statSync(f).mtimeMs); } catch {}
        }
        const pj = path.join(full, 'post.json'); let sync = null;
        if (fs.existsSync(pj)) { const m = lerJson(pj, {}); const e = lerJson(path.join(DADOS, 'sync.json'), {})[pj] || {}; sync = { zernioId: m.zernioId || null, erro: e.erro || null, quando: m.quando || null, pronto: ehPronto(m), producao: emProducao(m) }; }
        itens.push({ tipo: 'projeto', origem: pasta.nome, nome: ent.name, caminho: full, versoes, pdfs, textos, modificado: mtime, sync });
      } else if (ent.isFile() && (EXT_DOC.test(ent.name) || EXT_TXT.test(ent.name) || EXT_IMG.test(ent.name))) {
        let mtime = 0; try { mtime = fs.statSync(full).mtimeMs; } catch {}
        itens.push({ tipo: EXT_DOC.test(ent.name) ? 'pdf' : EXT_TXT.test(ent.name) ? 'texto' : 'imagem', origem: pasta.nome, nome: ent.name, caminho: full, modificado: mtime });
      }
    }
  }
  return itens.sort((a, b) => b.modificado - a.modificado);
}

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.pdf': 'application/pdf', '.md': 'text/plain; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime' };

async function subirMidias(arquivos) {
  const midias = [];
  for (const f of arquivos) {
    if (!dentroDasPastas(f) || !fs.existsSync(f)) throw Object.assign(new Error('Arquivo fora das pastas da biblioteca: ' + f), { status: 400 });
    const tipo = MIME[path.extname(f).toLowerCase()];
    if (!tipo || !/^(image|video)\//.test(tipo)) throw Object.assign(new Error('Formato não aceito: ' + path.basename(f)), { status: 400 });
    const buf = fs.readFileSync(f);
    const pre = await zernio('POST', '/media/presign', { filename: path.basename(f), contentType: tipo, size: buf.length });
    const up = await fetch(pre.uploadUrl, { method: 'PUT', headers: { 'Content-Type': tipo }, body: buf });
    if (!up.ok) throw Object.assign(new Error('Falha ao subir ' + path.basename(f) + ' (' + up.status + ')'), { status: 502 });
    midias.push({ type: tipo.startsWith('video') ? 'video' : 'image', url: pre.publicUrl });
  }
  return midias;
}

async function enviarParaAprovacao({ arquivos, legenda, quando, titulo, tags, pauta }) {
  arquivos = Array.isArray(arquivos) ? arquivos : [];
  if (!arquivos.length && !pauta) throw Object.assign(new Error('Escolha as imagens.'), { status: 400 });
  if (arquivos.length > 20) throw Object.assign(new Error('O Instagram aceita até 20 itens num carrossel.'), { status: 400 });
  const lista = await contas();
  const ig = lista.find(c => c.plataforma === 'instagram' && c.ativa);
  if (!ig) throw Object.assign(new Error('Nenhuma conta de Instagram ativa no Zernio.'), { status: 400 });
  const midias = await subirMidias(arquivos);

  const corpo = {
    content: legenda || '',
    mediaItems: midias,
    platforms: [{ platform: 'instagram', accountId: ig.id }],
    isDraft: true,
    timezone: config().timezone,
    tags: [...new Set(['gestor-de-posts', ...(tags || [])])],
  };
  if (titulo) corpo.title = String(titulo).slice(0, 200);
  if (!midias.length) delete corpo.mediaItems;
  if (quando) corpo.scheduledFor = quando;
  const d = await zernio('POST', '/posts', corpo);
  return d.post ? d.post._id : null;
}

// ------------------------------------------------- sincronização (post.json)
// O agente de carrosséis grava um post.json na pasta do carrossel. O app sobe os
// slides e cria o rascunho no Zernio sozinho; depois grava o zernioId de volta no arquivo.
// Se o agente mudar legenda/data no post.json, o rascunho é atualizado (só enquanto for rascunho).
const SYNC_FILE = path.join(DADOS, 'sync.json');
let sincronizando = false;

function manifestos() {
  const lista = [];
  for (const pasta of config().pastas) {
    for (const ent of listarDir(pasta.caminho)) {
      if (!ent.isDirectory()) continue;
      const f = path.join(pasta.caminho, ent.name, 'post.json');
      if (fs.existsSync(f)) lista.push(f);
    }
  }
  return lista;
}

function slidesDoManifesto(dir, m) {
  if (Array.isArray(m.slides) && m.slides.length) return m.slides.map(s => path.resolve(dir, s));
  const base = m.versao ? path.join(dir, m.versao) : dir;
  return listarDir(base).filter(e => e.isFile() && EXT_IMG.test(e.name) && !/^(bg|capa|foto)/i.test(e.name)).map(e => path.join(base, e.name)).sort();
}

function assinatura(arqs) {
  return arqs.map(a => { try { const st = fs.statSync(a); return path.basename(a) + ':' + st.size + ':' + Math.round(st.mtimeMs); } catch { return a; } }).join('|');
}

async function sincronizar() {
  if (sincronizando || !config().zernioKey) return;
  sincronizando = true;
  const estado = lerJson(SYNC_FILE, {});
  try {
    for (const f of manifestos()) {
      const dir = path.dirname(f);
      let m; try { m = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch (e) { estado[f] = { erro: 'post.json inválido: ' + e.message, em: new Date().toISOString() }; continue; }
      if (m.enviar === false || emProducao(m) || ehPronto(m)) continue; // em produção: nunca vai ao Zernio; pronto sem data: aba Prontos
      const mtime = fs.statSync(f).mtimeMs;
      try {
        if (!m.zernioId) {
          const id = await enviarParaAprovacao({ arquivos: slidesDoManifesto(dir, m), legenda: m.legenda, quando: m.quando, titulo: m.titulo || path.basename(dir), tags: ['carrossel'], pauta: true });
          m.zernioId = id; m.enviadoEm = new Date().toISOString();
          fs.writeFileSync(f, JSON.stringify(m, null, 2), 'utf8');
          estado[f] = { ok: true, zernioId: id, mtime: fs.statSync(f).mtimeMs, em: m.enviadoEm, slides: assinatura(slidesDoManifesto(dir, m)) };
        } else if (!estado[f] || estado[f].mtime < mtime - 1000 || (estado[f].slides && estado[f].slides !== assinatura(slidesDoManifesto(dir, m)))) {
          const arqs = slidesDoManifesto(dir, m), sig = assinatura(arqs);
          const r = await zernio('GET', '/posts/' + encodeURIComponent(m.zernioId));
          const post = r.post || r;
          if (post && post.status === 'draft' && !(post.tags || []).includes('recusado')) {
            const upd = {};
            if (typeof m.legenda === 'string' && m.legenda !== post.content) upd.content = m.legenda;
            if (m.quando && new Date(m.quando).getTime() !== new Date(post.scheduledFor || 0).getTime()) upd.scheduledFor = m.quando;
            if (estado[f] && estado[f].slides && estado[f].slides !== sig && arqs.length) upd.mediaItems = await subirMidias(arqs);
            if (Object.keys(upd).length) await zernio('PUT', '/posts/' + encodeURIComponent(m.zernioId), upd);
          }
          estado[f] = { ok: true, zernioId: m.zernioId, mtime, em: new Date().toISOString(), slides: sig };
        }
      } catch (e) {
        estado[f] = { erro: e.message, mtime: 0, em: new Date().toISOString() };
      }
    }
  } finally {
    salvarJson(SYNC_FILE, estado);
    sincronizando = false;
  }
}

// ------------------------------------------------- prontos (sem data)
// Post finalizado que ainda não tem data: post.json sem "quando" (ou "status": "pronto"), ou
// cada item de "posts" num pronto.json. Não vai para o Zernio até o usuário clicar em Agendar.
function ehPronto(m) { return !m.zernioId && !emProducao(m) && (m.status === 'pronto' || !m.quando); }
function lerManifesto(f) { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); }
function imagensDe(dir, e) {
  if (Array.isArray(e.slides) && e.slides.length) return e.slides.map(s => path.resolve(dir, s));
  if (Array.isArray(e.arquivos) && e.arquivos.length) return e.arquivos.map(s => path.resolve(dir, s));
  if (typeof e.arquivo === 'string') return [path.resolve(dir, e.arquivo)];
  return slidesDoManifesto(dir, e);
}

function prontos() {
  const itens = [];
  for (const pasta of config().pastas) {
    for (const ent of listarDir(pasta.caminho)) {
      if (!ent.isDirectory()) continue;
      const dir = path.join(pasta.caminho, ent.name);
      const pj = path.join(dir, 'post.json');
      if (fs.existsSync(pj)) {
        try {
          const m = lerManifesto(pj);
          if (ehPronto(m) && m.enviar !== false) itens.push({ id: pj + '#', arquivo: pj, indice: null, pasta: ent.name, origem: pasta.nome, titulo: m.titulo || ent.name, legenda: m.legenda || '', imagens: imagensDe(dir, m), nota: m.nota || null });
        } catch {}
      }
      const pr = path.join(dir, 'pronto.json');
      if (fs.existsSync(pr)) {
        try {
          const m = lerManifesto(pr);
          const lista = Array.isArray(m.posts) ? m.posts : [m];
          lista.forEach((e, n) => {
            if (e.zernioId) return;
            const img = imagensDe(dir, e);
            const nomeArq = img.length === 1 ? ' · ' + path.basename(img[0]).replace(/\.\w+$/, '') : '';
            itens.push({ id: pr + '#' + n, arquivo: pr, indice: Array.isArray(m.posts) ? n : null, pasta: ent.name, origem: pasta.nome,
              titulo: e.titulo || (m.titulo || ent.name) + (lista.length > 1 ? nomeArq : ''), legenda: e.legenda || '', imagens: img, nota: e.nota || e.status || null });
          });
        } catch {}
      }
    }
  }
  for (const i of itens) {
    i.imagens = i.imagens.filter(f => fs.existsSync(f));
    i.modificado = Math.max(0, ...i.imagens.map(f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }));
  }
  return itens.sort((a, b) => b.modificado - a.modificado);
}

// aprovar = true: além de criar no Zernio, já aprova e agenda (mesmo caminho do Aprovar da aba Aprovação,
// com o espelho do TikTok). Sem aprovar, o rascunho cai em Aprovação › Pendentes. Só roda por clique do usuário.
async function agendarPronto({ id, quando, legenda, aprovar, tiktok }) {
  const item = prontos().find(i => i.id === id);
  if (!item) throw Object.assign(new Error('Post pronto não encontrado (já foi agendado?).'), { status: 404 });
  if (!quando || isNaN(new Date(quando))) throw Object.assign(new Error('Escolha data e hora.'), { status: 400 });
  if (new Date(quando).getTime() < Date.now() - 60e3) throw Object.assign(new Error('A data escolhida já passou.'), { status: 400 });
  if (!item.imagens.length) throw Object.assign(new Error('Nenhuma imagem encontrada para este post.'), { status: 400 });
  const leg = typeof legenda === 'string' ? legenda : item.legenda;
  const zid = await enviarParaAprovacao({ arquivos: item.imagens, legenda: leg, quando, titulo: item.titulo, tags: ['carrossel', 'pronto'] });
  // grava de volta no arquivo (relido agora para não perder mudanças de agentes)
  const m = lerManifesto(item.arquivo), em = new Date().toISOString();
  const alvo = item.indice === null ? m : m.posts[item.indice];
  Object.assign(alvo, { quando, zernioId: zid, enviadoEm: em, legenda: leg });
  if (alvo.status === 'pronto') alvo.status = 'agendado';
  fs.writeFileSync(item.arquivo, JSON.stringify(m, null, 2), 'utf8');
  if (path.basename(item.arquivo) === 'post.json') {
    const estado = lerJson(SYNC_FILE, {});
    estado[item.arquivo] = { ok: true, zernioId: zid, mtime: fs.statSync(item.arquivo).mtimeMs, em, slides: assinatura(slidesDoManifesto(path.dirname(item.arquivo), m)) };
    salvarJson(SYNC_FILE, estado);
  }
  if (!aprovar) return { id: zid };
  try { return { id: zid, aprovado: true, ...(await aprovarPost(zid, { quando, legenda: leg, tiktok })) }; }
  catch (e) { return { id: zid, aprovado: false, erro: 'Ficou em Aprovação › Pendentes: ' + e.message }; }
}

// ------------------------------------------- em produção (ideia / falta material)
// Antes de "Prontos": ideias e posts que ainda dependem de material. Duas fontes:
//  - post.json com "status": "ideia" | "producao" (sem zernioId) numa pasta da biblioteca;
//  - Carrosseis\producao.json → { "itens": [ ... ] } para o que ainda não tem pasta.
// Cada item: titulo, nota, status, formato (reel|carrossel|post|story), data (opcional, AAAA-MM-DD)
// e falta: [{ tipo, resp, prazo, nota, resolvida }]. Nada daqui vai para o Zernio.
// Quando a última falta é resolvida, o item vira "status": "pronto" (post.json → aba Prontos).
const PRODUCAO_FILE = process.env.PRODUCAO_FILE || path.join(DOCS, 'Carrosseis', 'producao.json');
const EM_PRODUCAO = ['ideia', 'producao'];
function emProducao(m) { return EM_PRODUCAO.includes(m && m.status); }
const slug = t => String(t || 'item').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'item';
const idLista = (e, n) => String(e.id || slug(e.titulo) + (e.titulo ? '' : '-' + n));
const erro = (msg, status) => Object.assign(new Error(msg), { status });

function normalizarItem(e) {
  return {
    titulo: e.titulo || '', nota: e.nota || '', legenda: e.legenda || '', rede: e.rede || (Array.isArray(e.redes) ? e.redes.join('/') : ''), status: e.status, formato: e.formato || '', data: e.data || null,
    falta: (Array.isArray(e.falta) ? e.falta : []).map((f, idx) => ({ idx, tipo: f.tipo || '', resp: f.resp || '', prazo: f.prazo || null, nota: f.nota || '', resolvida: !!f.resolvida, resolvidaEm: f.resolvidaEm || null })),
  };
}

function listarProducao() {
  const itens = [];
  for (const pasta of config().pastas) {
    for (const ent of listarDir(pasta.caminho)) {
      if (!ent.isDirectory()) continue;
      const pj = path.join(pasta.caminho, ent.name, 'post.json');
      if (!fs.existsSync(pj)) continue;
      try {
        const m = lerManifesto(pj);
        if (!emProducao(m) || m.zernioId) continue;
        const capa = slidesDoManifesto(path.dirname(pj), m)[0] || null;
        itens.push({ id: 'post:' + pj, fonte: 'pasta', pasta: ent.name, capa, ...normalizarItem({ titulo: ent.name, ...m }) });
      } catch {}
    }
  }
  const lista = lerJson(PRODUCAO_FILE, null);
  ((lista && Array.isArray(lista.itens) && lista.itens) || []).forEach((e, n) => {
    if (!e || !['ideia', 'producao', 'pronto'].includes(e.status || 'ideia')) return;
    itens.push({ id: 'lista:' + idLista(e, n), fonte: 'lista', pasta: e.pasta || null, capa: null, ...normalizarItem({ ...e, status: e.status || 'ideia' }) });
  });
  return itens;
}

// Relê o arquivo, aplica a mudança no item e grava (não perde o que os agentes escreveram no meio-tempo).
function editarProducao(id, fn) {
  if (id.startsWith('post:')) {
    const f = id.slice(5);
    if (path.basename(f) !== 'post.json' || !dentroDasPastas(f) || !fs.existsSync(f)) throw erro('Item não encontrado.', 404);
    const m = lerManifesto(f);
    if (m.zernioId) throw erro('Este post já está no Zernio.', 409);
    const r = fn(m);
    fs.writeFileSync(f, JSON.stringify(m, null, 2), 'utf8');
    return r;
  }
  if (id.startsWith('lista:')) {
    const lista = lerJson(PRODUCAO_FILE, { itens: [] });
    const itens = Array.isArray(lista.itens) ? lista.itens : (lista.itens = []);
    const alvo = itens.find((e, n) => e && 'lista:' + idLista(e, n) === id);
    if (!alvo) throw erro('Item não encontrado.', 404);
    itens.forEach((e, n) => { if (e && !e.id) e.id = idLista(e, n); }); // fixa os ids
    if (!alvo.status) alvo.status = 'ideia';
    const r = fn(alvo);
    salvarJson(PRODUCAO_FILE, lista);
    return r;
  }
  throw erro('Item não encontrado.', 404);
}

const hojeISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: config().timezone }).format(new Date());
const dataOk = v => !v || /^\d{4}-\d{2}-\d{2}$/.test(v);

async function acaoProducao(b) {
  const texto = (v, n) => String(v ?? '').trim().slice(0, n);
  if (b.acao === 'criar') {
    const titulo = texto(b.titulo, 200);
    if (!titulo) throw erro('Dê um título.', 400);
    const lista = lerJson(PRODUCAO_FILE, { itens: [] });
    if (!Array.isArray(lista.itens)) lista.itens = [];
    const ids = new Set(lista.itens.map(idLista));
    let id = slug(titulo), k = 2; while (ids.has(id)) id = slug(titulo) + '-' + k++;
    lista.itens.push({ id, titulo, nota: texto(b.nota, 2000), status: 'ideia', formato: texto(b.formato, 20), falta: [], criadoEm: new Date().toISOString() });
    fs.mkdirSync(path.dirname(PRODUCAO_FILE), { recursive: true });
    salvarJson(PRODUCAO_FILE, lista);
    return { ok: true, id: 'lista:' + id };
  }
  const id = String(b.id || '');
  if (b.acao === 'resolver') {
    return editarProducao(id, m => {
      const f = Array.isArray(m.falta) ? m.falta[b.idx] : null;
      if (!f) throw erro('Falta não encontrada.', 404);
      f.resolvida = true; f.resolvidaEm = new Date().toISOString();
      const completo = m.falta.every(x => x.resolvida);
      if (completo && emProducao(m)) m.status = 'pronto';
      return { ok: true, pronto: completo };
    });
  }
  if (b.acao === 'mover') {
    if (!EM_PRODUCAO.includes(b.status)) throw erro('Destino inválido.', 400);
    return editarProducao(id, m => { m.status = b.status; return { ok: true }; });
  }
  if (b.acao === 'nota') return editarProducao(id, m => { m.nota = texto(b.nota, 2000); return { ok: true }; });
  if (b.acao === 'falta') {
    const tipo = texto(b.tipo, 40), resp = texto(b.resp, 60) || 'eu', prazo = texto(b.prazo, 10) || null;
    if (!tipo) throw erro('Escolha o que falta.', 400);
    if (!dataOk(prazo)) throw erro('Prazo inválido.', 400);
    return editarProducao(id, m => {
      if (!Array.isArray(m.falta)) m.falta = [];
      m.falta.push({ tipo, resp, prazo, nota: texto(b.nota, 500) });
      m.status = 'producao';
      return { ok: true };
    });
  }
  throw erro('Ação desconhecida.', 404);
}

// ------------------------------------------- espelho no TikTok
// Aprovar um post do Instagram cria na hora a versão do TikTok, já agendada no mesmo dia.
// Não espelha post de trabalho (tag "trabalho") nem quando o usuário desmarca "também no TikTok".
// Recusar/desaprovar o post do Instagram apaga o espelho se ele ainda não saiu.
// Só mexe em posts com a tag "espelho-ig": a grade de TikTok que já existe nunca é tocada.
const TIKTOK_CONTA = process.env.TIKTOK_CONTA || '';
const SLOTS_TT = ['07:30', '12:00', '18:00', '20:00', '22:30'];
const ESPELHOS_FILE = path.join(DADOS, 'espelhos.json');
const TAG_ESPELHO = 'espelho-ig';
const PRIV_TT = { privacyLevel: 'PUBLIC_TO_EVERYONE', allowComment: true, allowDuet: true, allowStitch: true, contentPreviewConfirmed: true, expressConsentGiven: true };
const H = 3600e3;
const SO_RASCUNHO = process.env.GP_ESPELHO_RASCUNHO === '1'; // teste: cria o espelho como rascunho

function legendaTikTok(txt) {
  let s = String(txt || '');
  // No TikTok não tem DM automática.
  s = s.replace(/\bcomenta\b[^.!?\n]*?\b(mando|envio|direct|dm|inbox|privado)\b[^.!?\n]*[.!?]*/gi, 'Link no perfil 👆');
  s = s.replace(/(^|[^\w@])@[A-Za-z0-9._]+/g, '$1'); // menções (clientes, parceiros)
  let k = 0;
  s = s.replace(/(^|\s)#[\p{L}\p{N}_]+/gu, m => (++k <= 5 ? m : ''));
  return s.split('\n').map(l => l.replace(/[ \t]{2,}/g, ' ').replace(/\s+([,.!?])/g, '$1').trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// "AAAA-MM-DD" + "HH:MM" no fuso → instante
function instanteLocal(dia, hhmm, tz) {
  const [a, m, d] = dia.split('-').map(Number), [h, mi] = hhmm.split(':').map(Number);
  const chute = Date.UTC(a, m - 1, d, h, mi);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(chute)).map(x => [x.type, x.value]));
  const visto = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  return new Date(chute - (visto - chute));
}
const diaLocal = (t, tz) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(t));

const ehTikTok = p => (p.platforms || []).some(x => x.platform === 'tiktok');
const ocupaGrade = p => ehTikTok(p) && !['cancelled', 'failed'].includes(p.status) && !(p.tags || []).includes('recusado') && p.scheduledFor;

// Primeiro slot do mesmo dia: no futuro, a 2 h ou mais do post do Instagram e sem outro TikTok a menos de 1 h.
function escolherSlot(quandoIG, postsTT, tz, agora = Date.now()) {
  const ig = new Date(quandoIG).getTime(), dia = diaLocal(ig, tz);
  const ocupados = postsTT.filter(ocupaGrade).map(p => new Date(p.scheduledFor).getTime());
  for (const s of SLOTS_TT) {
    const t = instanteLocal(dia, s, tz).getTime();
    if (Math.abs(t - ig) < 2 * H || t < agora + 5 * 60e3) continue;
    if (ocupados.some(o => Math.abs(o - t) < H)) continue;
    return new Date(t).toISOString();
  }
  return null;
}

const ehJpeg = b => b.length > 2 && b[0] === 0xff && b[1] === 0xd8;
async function paraJpg(buf) {
  const { execFile } = require('child_process');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gp-jpg-'));
  const ent = path.join(tmp, 'in.img'), sai = path.join(tmp, 'out.jpg');
  try {
    fs.writeFileSync(ent, buf);
    const ps = "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Drawing; $i=[System.Drawing.Image]::FromFile($env:GP_IN); " +
      "$b=New-Object System.Drawing.Bitmap $i.Width,$i.Height; $g=[System.Drawing.Graphics]::FromImage($b); $g.Clear([System.Drawing.Color]::White); " +
      "$g.InterpolationMode='HighQualityBicubic'; $g.DrawImage($i,0,0,$i.Width,$i.Height); " +
      "$c=[System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders()|Where-Object{$_.MimeType -eq 'image/jpeg'}; " +
      "$p=New-Object System.Drawing.Imaging.EncoderParameters 1; $p.Param[0]=New-Object System.Drawing.Imaging.EncoderParameter([System.Drawing.Imaging.Encoder]::Quality,[long]92); " +
      "$b.Save($env:GP_OUT,$c,$p); $g.Dispose(); $b.Dispose(); $i.Dispose()";
    await new Promise((ok, falha) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps],
      { env: { ...process.env, GP_IN: ent, GP_OUT: sai }, timeout: 120e3, windowsHide: true }, e => (e ? falha(new Error('Falha ao converter imagem para JPG: ' + e.message)) : ok())));
    return fs.readFileSync(sai);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

async function midiasTikTok(post) {
  const itens = post.mediaItems || [];
  const ehVideo = m => m.type === 'video' || /\.(mp4|mov|webm|m4v)(\?|$)/i.test(m.url || '');
  const videos = itens.filter(ehVideo);
  if (videos.length) return { video: true, mediaItems: videos.slice(0, 1) };
  const imgs = itens.filter(m => m.url).slice(0, 35);
  if (!imgs.length) throw erro('Post sem mídia.', 400);
  const saida = [];
  for (const [n, m] of imgs.entries()) {
    const r = await fetch(m.url);
    if (!r.ok) throw erro('Não consegui baixar a imagem ' + (n + 1) + ' (' + r.status + ').', 502);
    const buf = Buffer.from(await r.arrayBuffer());
    if (ehJpeg(buf)) { saida.push({ type: 'image', url: m.url }); continue; }
    const jpg = await paraJpg(buf);
    const pre = await zernio('POST', '/media/presign', { filename: 'tiktok-' + Date.now() + '-' + (n + 1) + '.jpg', contentType: 'image/jpeg', size: jpg.length });
    const up = await fetch(pre.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: jpg });
    if (!up.ok) throw erro('Falha ao subir o JPG ' + (n + 1) + ' (' + up.status + ').', 502);
    saida.push({ type: 'image', url: pre.publicUrl });
  }
  return { video: false, mediaItems: saida };
}

const lerEspelhos = () => lerJson(ESPELHOS_FILE, {});
function gravarEspelho(igId, v) { const e = lerEspelhos(); if (v) e[igId] = v; else delete e[igId]; salvarJson(ESPELHOS_FILE, e); }

async function postsTikTokDoDia(quando, tz) {
  const dia = diaLocal(quando, tz), t = new Date(dia + 'T12:00:00Z').getTime();
  const iso = x => new Date(x).toISOString().slice(0, 10);
  return (await listarPosts(iso(t - 864e5), iso(t + 864e5))).filter(p => ehTikTok(p) && p.scheduledFor && diaLocal(p.scheduledFor, tz) === dia);
}

async function acharEspelho(igId, postsDoDia) {
  const salvo = lerEspelhos()[igId];
  if (salvo && salvo.id) {
    try { const r = await zernio('GET', '/posts/' + encodeURIComponent(salvo.id)); const p = r.post || r; if (p && p._id && (p.tags || []).includes(TAG_ESPELHO)) return p; }
    catch (e) { if (e.status !== 404) throw e; }
  }
  return (postsDoDia || []).find(p => (p.tags || []).includes('ig:' + igId)) || null;
}

const jaSaiu = p => ['published', 'publishing', 'partial'].includes(p.status);

async function apagarEspelho(igId, quandoIG) {
  let esp = await acharEspelho(igId);
  if (!esp && quandoIG) esp = await acharEspelho(igId, await postsTikTokDoDia(quandoIG, config().timezone));
  if (!esp) { gravarEspelho(igId, null); return { status: 'sem-espelho' }; }
  if (!(esp.tags || []).includes(TAG_ESPELHO)) return { status: 'sem-espelho' };
  if (jaSaiu(esp)) return { status: 'ja-publicado', id: esp._id };
  await zernio('DELETE', '/posts/' + encodeURIComponent(esp._id));
  gravarEspelho(igId, null);
  return { status: 'apagado', id: esp._id };
}

async function espelharTikTok(igId, plataformas, quandoIG, querTikTok) {
  if (!TIKTOK_CONTA) return { status: 'pulado', motivo: 'TIKTOK_CONTA não configurada' };
  const r = await zernio('GET', '/posts/' + encodeURIComponent(igId));
  const post = r.post || r;
  const redes = plataformas.map(x => x.platform);
  if (!redes.includes('instagram') || redes.includes('tiktok')) return { status: 'pulado', motivo: 'não é post só do Instagram' };
  if ((post.tags || []).includes('trabalho') || querTikTok === false) {
    const a = await apagarEspelho(igId, quandoIG);
    return { status: 'pulado', motivo: (post.tags || []).includes('trabalho') ? 'vídeo de trabalho' : 'desmarcado', apagado: a.status === 'apagado' };
  }
  const tz = post.timezone || config().timezone;
  const doDia = await postsTikTokDoDia(quandoIG, tz);
  const existente = await acharEspelho(igId, doDia);
  if (existente && jaSaiu(existente)) return { status: 'ja-publicado', id: existente._id };
  const slot = escolherSlot(quandoIG, doDia.filter(p => !existente || p._id !== existente._id), tz);
  if (!slot) return { status: 'sem-horario', motivo: 'nenhum horário livre no TikTok nesse dia' };

  const leg = legendaTikTok(post.content);
  const tags = ['gestor-de-posts', 'calendario', 'tiktok', TAG_ESPELHO, 'ig:' + igId];
  if (existente) {
    const psd = { ...((existente.platforms || []).find(x => x.platform === 'tiktok') || {}).platformSpecificData };
    const upd = { scheduledFor: slot, isDraft: SO_RASCUNHO, tags, timezone: tz };
    if (psd.mediaType === 'photo') { psd.description = leg; upd.content = leg.split('\n').find(l => l.trim())?.slice(0, 90) || ''; }
    else upd.content = leg;
    upd.platforms = [{ platform: 'tiktok', accountId: TIKTOK_CONTA, platformSpecificData: psd }];
    await zernio('PUT', '/posts/' + encodeURIComponent(existente._id), upd);
    gravarEspelho(igId, { id: existente._id, quando: slot, em: new Date().toISOString() });
    return { status: 'atualizado', id: existente._id, quando: slot };
  }
  const m = await midiasTikTok(post);
  const psd = m.video
    ? { ...PRIV_TT, videoCoverTimestampMs: 1000 }
    : { ...PRIV_TT, mediaType: 'photo', description: leg, autoAddMusic: true, photoCoverIndex: 0 };
  const corpoTT = {
    content: m.video ? leg : (leg.split('\n').find(l => l.trim()) || '').slice(0, 90),
    mediaItems: m.mediaItems,
    platforms: [{ platform: 'tiktok', accountId: TIKTOK_CONTA, platformSpecificData: psd }],
    scheduledFor: slot, timezone: tz, isDraft: SO_RASCUNHO, tags,
  };
  if (post.title) corpoTT.title = String(post.title).slice(0, 190) + ' · TikTok';
  const d = await zernio('POST', '/posts', corpoTT);
  const id = d.post && d.post._id;
  gravarEspelho(igId, { id, quando: slot, em: new Date().toISOString() });
  return { status: 'criado', id, quando: slot };
}

// ------------------------------------------------------------- HTTP
function enviar(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function corpo(req) {
  return new Promise((ok, falha) => {
    let s = '';
    req.on('data', c => { s += c; if (s.length > 2e6) req.destroy(); });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { falha(Object.assign(e, { status: 400 })); } });
    req.on('error', falha);
  });
}

const rotas = {
  'GET /api/status': async () => {
    const c = config();
    const base = { temChave: !!c.zernioKey, timezone: c.timezone, horarioPadrao: c.horarioPadrao, pastas: c.pastas.map(p => ({ ...p, existe: fs.existsSync(p.caminho) })) };
    if (!c.zernioKey) return base;
    try { return { ...base, contas: await contas(true) }; } catch (e) { return { ...base, erro: e.message }; }
  },
  'POST /api/config': async (req) => {
    const b = await corpo(req);
    const atual = lerJson(CONFIG_FILE, {});
    if (typeof b.zernioKey === 'string') atual.zernioKey = b.zernioKey.trim();
    if (typeof b.horarioPadrao === 'string' && /^\d{2}:\d{2}$/.test(b.horarioPadrao)) atual.horarioPadrao = b.horarioPadrao;
    if (Array.isArray(b.pastas)) atual.pastas = b.pastas.filter(p => p && p.nome && p.caminho);
    salvarJson(CONFIG_FILE, atual);
    cacheContas = null;
    return { ok: true };
  },
  // Anúncios: o agente "Ads · Gestor de Tráfego" grava dados/anuncios.json (números da Meta + análise
  // + decisões pendentes). O usuário responde aqui; o agente lê dados/anuncios-respostas.json e executa.
  'GET /api/anuncios': async () => ({ ...lerJson(ANUNCIOS_FILE, {}), respostas: lerJson(RESPOSTAS_ADS_FILE, {}) }),
  'POST /api/anuncios/comissao': async (req) => {
    const b = await corpo(req);
    const d = lerJson(ANUNCIOS_FILE, {});
    d.mensal = d.mensal || [];
    let item = d.mensal.find(m => m.mes === b.mes);
    if (!item) {
      item = { mes: b.mes, rotulo: b.mes, gasto1751: 0, gasto749: 0, total: 0 };
      d.mensal.push(item);
    }
    let val = null;
    if (b.comissao !== null && b.comissao !== '' && b.comissao !== undefined) {
      if (typeof b.comissao === 'number') val = isFinite(b.comissao) ? b.comissao : null;
      else {
        let s = String(b.comissao).trim().replace(/R\$|\s/g, '');
        if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
        const n = Number(s);
        if (isFinite(n)) val = n;
      }
    }
    item.comissao = (val === null || isNaN(val)) ? null : Math.round(val * 100) / 100;
    item.comissaoOrigem = 'manual';
    if (item.comissao != null && item.total > 0) {
      item.roas = Math.round((item.comissao / item.total) * 100) / 100;
      item.saldo = Math.round((item.comissao - item.total) * 100) / 100;
    } else {
      item.roas = null;
      item.saldo = null;
    }
    salvarJson(ANUNCIOS_FILE, d);
    return { ok: true, item };
  },
  'POST /api/anuncios/responder': async (req) => {
    const b = await corpo(req);
    const ids = (lerJson(ANUNCIOS_FILE, {}).decisoes || []).map(d => d.id);
    if (!ids.includes(b.id)) throw Object.assign(new Error('Decisão não encontrada.'), { status: 404 });
    if (!['aprovado', 'recusado'].includes(b.acao)) throw Object.assign(new Error('Ação inválida.'), { status: 400 });
    const r = lerJson(RESPOSTAS_ADS_FILE, {});
    r[b.id] = { acao: b.acao, obs: String(b.obs || '').slice(0, 500), em: new Date().toISOString() };
    salvarJson(RESPOSTAS_ADS_FILE, r);
    return { ok: true };
  },
  'POST /api/sincronizar': async () => { await sincronizar(); return { ok: true, estado: lerJson(SYNC_FILE, {}) }; },
  'GET /api/posts': async (req, url) => {
    await sincronizar().catch(() => {});
    const de = url.searchParams.get('de'), ate = url.searchParams.get('ate');
    const decisoes = lerJson(DECISOES_FILE, {});
    const posts = await listarPosts(de, ate);
    const espelhos = lerEspelhos();
    return { posts: posts.map(p => resumoPost(p, decisoes, espelhos)) };
  },
  'GET /api/biblioteca': async () => ({ itens: biblioteca() }),
  'GET /api/prontos': async () => ({ itens: prontos() }),
  'GET /api/producao': async () => ({ itens: listarProducao(), hoje: hojeISO(), arquivo: PRODUCAO_FILE }),
  'POST /api/producao': async (req) => acaoProducao(await corpo(req)),
  'POST /api/prontos/agendar': async (req) => ({ ok: true, ...(await agendarPronto(await corpo(req))) }),
  'POST /api/biblioteca/enviar': async (req) => ({ ok: true, id: await enviarParaAprovacao(await corpo(req)) }),
};

async function lerPost(id) {
  const resp = await zernio('GET', '/posts/' + encodeURIComponent(id));
  const post = resp.post || (resp._id ? resp : null);
  if (!post) throw Object.assign(new Error('Post não encontrado.'), { status: 404 });
  return post;
}

// Aprovar = agendar no Zernio (isDraft: false) + espelho no TikTok + registro da decisão.
async function aprovarPost(id, b, post) {
  post = post || await lerPost(id);
  const tags = (post.tags || []).filter(t => t !== 'recusado');
  const quando = b.quando || post.scheduledFor;
  if (!quando) throw Object.assign(new Error('Escolha data e hora para agendar.'), { status: 400 });
  if (new Date(quando).getTime() < Date.now() - 60e3 && !b.agora) throw Object.assign(new Error('A data escolhida já passou. Escolha outra ou use "Publicar agora".'), { status: 400 });
  const upd = { isDraft: false, platforms: plataformasPara(post, await contas()), tags, timezone: post.timezone || config().timezone };
  if (b.agora) upd.publishNow = true; else upd.scheduledFor = quando;
  if (typeof b.legenda === 'string') upd.content = b.legenda;
  const r = await zernio('PUT', '/posts/' + encodeURIComponent(id), upd);
  registrar(id, { acao: 'aprovado', quando: b.agora ? 'agora' : quando });
  let tiktok;
  try { tiktok = await espelharTikTok(id, upd.platforms, b.agora ? new Date().toISOString() : quando, b.tiktok); }
  catch (e) { tiktok = { status: 'erro', motivo: e.message }; }
  return { status: r.post && r.post.status, tiktok };
}

async function acaoPost(id, acao, req) {
  const b = await corpo(req);
  const post = await lerPost(id);
  const tags = (post.tags || []).filter(t => t !== 'recusado');
  if (acao === 'aprovar') return { ok: true, ...(await aprovarPost(id, b, post)) };
  // Desaprovar/recusar o post do Instagram apaga o espelho do TikTok (se ainda não saiu).
  const tirarEspelho = async () => { try { return await apagarEspelho(id, post.scheduledFor); } catch (e) { return { status: 'erro', motivo: e.message }; } };
  if (acao === 'recusar') {
    // Volta para rascunho com a etiqueta "recusado": nada é apagado e dá para reabrir depois.
    const upd = { isDraft: true, tags: [...tags, 'recusado'] };
    await zernio('PUT', '/posts/' + encodeURIComponent(id), upd);
    registrar(id, { acao: 'recusado', motivo: (b.motivo || '').slice(0, 500) });
    return { ok: true, tiktok: await tirarEspelho() };
  }
  if (acao === 'reabrir') {
    await zernio('PUT', '/posts/' + encodeURIComponent(id), { isDraft: true, tags });
    registrar(id, { acao: 'reaberto' });
    return { ok: true, tiktok: await tirarEspelho() };
  }
  if (acao === 'legenda') {
    await zernio('PUT', '/posts/' + encodeURIComponent(id), { content: String(b.legenda || '') });
    return { ok: true };
  }
  throw Object.assign(new Error('Ação desconhecida.'), { status: 404 });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  try {
    const chave = req.method + ' ' + url.pathname;
    if (rotas[chave]) return enviar(res, 200, await rotas[chave](req, url));
    const m = url.pathname.match(/^\/api\/posts\/([^/]+)\/(aprovar|recusar|reabrir|legenda)$/);
    if (m && req.method === 'POST') return enviar(res, 200, await acaoPost(decodeURIComponent(m[1]), m[2], req));

    if (url.pathname === '/arquivo') {
      const f = url.searchParams.get('p') || '';
      if (!dentroDasPastas(f) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      return fs.createReadStream(f).on('error', () => res.end()).pipe(res);
    }
    if (url.pathname === '/api/encerrar' && req.method === 'POST') {
      enviar(res, 200, { ok: true });
      return setTimeout(() => process.exit(0), 200);
    }
    // estáticos
    let rel = url.pathname === '/' ? '/index.html' : url.pathname;
    const f = path.join(ROOT, 'public', path.normalize(rel).replace(/^([\\/])+/, ''));
    if (!f.startsWith(path.join(ROOT, 'public')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('não encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(f).on('error', () => res.end()).pipe(res);
  } catch (e) {
    enviar(res, e.status && e.status < 600 ? e.status : 500, { erro: e.message, detalhe: e.detalhe });
  }
});

setInterval(() => sincronizar().catch(() => {}), 60e3).unref();

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => console.log('Gestor de Posts em http://127.0.0.1:' + PORT + '  (Zernio: ' + ZERNIO + ')'));
}
module.exports = { server, zernio, espelharTikTok, apagarEspelho, legendaTikTok, escolherSlot, instanteLocal, paraJpg, resumoPost, biblioteca, prontos, ehPronto, emProducao, listarProducao };
