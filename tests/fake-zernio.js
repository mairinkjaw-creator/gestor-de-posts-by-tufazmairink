// Zernio falso para testar o app sem tocar no Instagram real.
// Uso: node tests/fake-zernio.js  (porta 8821) e rode o app com ZERNIO_BASE=http://127.0.0.1:8821/api/v1 ZERNIO_API_KEY=teste
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const PORT = Number(process.env.FAKE_PORT || 8821);
const B = 'http://127.0.0.1:' + PORT;
const dir = path.join(os.homedir(), 'Documents', 'Carrosseis', '2026-11-06-acessorios-mobile', 'v4');
const slides = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.png')).map(f => B + '/img/' + f) : [];
const conta = { _id: 'acc_ig_1', platform: 'instagram', username: 'perfil_exemplo', displayName: 'Perfil Exemplo', isActive: true };
const contaTt = { _id: 'acc_tt_1', platform: 'tiktok', username: 'perfil_exemplo', displayName: 'Perfil Exemplo', isActive: true };
const d = (dias, h) => { const x = new Date(); x.setDate(x.getDate() + dias); x.setUTCHours(h + 3, 0, 0, 0); return x.toISOString(); };
let n = 0;
const posts = [
  { _id: 'p' + (++n), title: '5 acessórios baratos', content: 'Os 5 acessórios mais baratos que mudaram meus vídeos de celular 📱\n\nComenta LINK que eu te mando.', status: 'draft', scheduledFor: d(1, 19), mediaItems: slides.map(url => ({ url, type: 'image' })), platforms: [{ platform: 'instagram', accountId: 'acc_ig_1', status: 'pending' }], tags: [] },
  { _id: 'p' + (++n), content: 'BTS × resultado — gravação com o Pelican', status: 'draft', scheduledFor: null, mediaItems: slides.slice(2, 3).map(url => ({ url, type: 'image' })), platforms: [], tags: [] },
  { _id: 'p' + (++n), content: 'Trend Linkin Park', status: 'scheduled', scheduledFor: d(2, 19), mediaItems: slides.slice(0, 1).map(url => ({ url, type: 'image' })), platforms: [{ platform: 'instagram', accountId: 'acc_ig_1', status: 'pending' }], tags: [] },
  { _id: 'p' + (++n), content: 'Post antigo publicado', status: 'published', scheduledFor: d(-3, 12), mediaItems: slides.slice(4, 5).map(url => ({ url, type: 'image' })), platforms: [{ platform: 'instagram', accountId: 'acc_ig_1', status: 'published', platformPostUrl: 'https://www.instagram.com/p/exemplo/' }], tags: [] },
  { _id: 'p' + (++n), content: 'Ideia recusada', status: 'draft', scheduledFor: d(4, 12), mediaItems: slides.slice(5, 6).map(url => ({ url, type: 'image' })), platforms: [{ platform: 'instagram', accountId: 'acc_ig_1' }], tags: ['recusado'] },
  { _id: 'p' + (++n), content: 'Reel TikTok: setup de luz barato', status: 'draft', scheduledFor: d(3, 18), mediaItems: slides.slice(1, 2).map(url => ({ url, type: 'image' })), platforms: [{ platform: 'tiktok', accountId: 'acc_tt_1', status: 'pending' }], tags: [] },
  { _id: 'p' + (++n), content: 'Rascunho que passou da data', status: 'draft', scheduledFor: d(-2, 18), mediaItems: slides.slice(3, 4).map(url => ({ url, type: 'image' })), platforms: [{ platform: 'instagram', accountId: 'acc_ig_1', status: 'pending' }], tags: [] },
];
posts.forEach(p => { p.createdAt = new Date().toISOString(); p.timezone = 'America/Sao_Paulo'; });

module.exports = { posts };
const uploads = {};
const json = (res, s, o) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
http.createServer((req, res) => {
  const u = new URL(req.url, B);
  let body = []; req.on('data', c => body.push(c)); req.on('end', () => {
    body = Buffer.concat(body);
    if (u.pathname.startsWith('/img/') && uploads[path.basename(u.pathname)]) { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(uploads[path.basename(u.pathname)]); }
    if (u.pathname.startsWith('/img/')) { res.writeHead(200, { 'Content-Type': 'image/png' }); return fs.createReadStream(path.join(dir, path.basename(u.pathname))).on('error', () => res.end()).pipe(res); }
    if (u.pathname.startsWith('/upload/')) { uploads[decodeURIComponent(u.pathname.split('/').pop())] = body; return json(res, 200, {}); }
    if (!u.pathname.startsWith('/api/v1')) return json(res, 404, {});
    if (req.headers.authorization !== 'Bearer teste') return json(res, 401, { error: 'invalid_credentials' });
    const p = u.pathname.slice(7); const j = body.length ? JSON.parse(body) : {};
    console.log(req.method, p, body.length ? JSON.stringify(j).slice(0, 200) : '');
    if (p === '/accounts') return json(res, 200, { accounts: [conta, contaTt] });
    if (p === '/posts' && req.method === 'GET') return json(res, 200, { posts, pagination: { page: 1, limit: 100, total: posts.length, pages: 1 } });
    if (p === '/media/presign') { const k = 'f' + Date.now() + j.filename; return json(res, 200, { uploadUrl: B + '/upload/' + encodeURIComponent(k), publicUrl: B + '/img/' + encodeURIComponent(k), key: k, expiresIn: 3600 }); }
    if (p === '/posts' && req.method === 'POST') { const np = { _id: 'p' + (++n), ...j, status: j.isDraft ? 'draft' : 'scheduled', createdAt: new Date().toISOString() }; posts.push(np); return json(res, 201, { post: np }); }
    const m = p.match(/^\/posts\/([^/]+)$/); const post = m && posts.find(x => x._id === m[1]);
    if (m && !post) return json(res, 404, { error: 'not found' });
    if (m && req.method === 'GET') return json(res, 200, { post });
    if (m && req.method === 'DELETE') { posts.splice(posts.indexOf(post), 1); return json(res, 200, { message: 'deleted' }); }
    if (m && req.method === 'PUT') {
      Object.assign(post, j);
      if (j.isDraft === true) post.status = 'draft';
      else if (j.isDraft === false) post.status = j.publishNow ? 'published' : 'scheduled';
      return json(res, 200, { message: 'ok', post });
    }
    json(res, 404, { error: 'rota' });
  });
}).listen(PORT, '127.0.0.1', () => console.log('Zernio falso em ' + B + ' (' + slides.length + ' slides)'));
