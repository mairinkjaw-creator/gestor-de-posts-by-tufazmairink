// Teste do espelho no TikTok com o Zernio falso. Uso: node tests/espelho-tiktok.test.js
'use strict';
const assert = require('assert');
const path = require('path'), os = require('os'), fs = require('fs');
process.env.FAKE_PORT = '8823';
process.env.ZERNIO_BASE = 'http://127.0.0.1:8823/api/v1';
process.env.ZERNIO_API_KEY = 'teste';
process.env.TIKTOK_CONTA = 'acc_tt_1';
process.env.DADOS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gp-espelho-'));
const fake = require('./fake-zernio.js');
const app = require('../server.js');
const B = 'http://127.0.0.1:8835';
const TZ = 'America/Sao_Paulo';
const dia = n => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(Date.now() + n * 864e5));
const em = (n, hhmm) => app.instanteLocal(dia(n), hhmm, TZ).toISOString();
const req = (method, p, body) => fetch(B + p, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(async r => ({ s: r.status, j: await r.json() }));
let n = 1000;
function novo(extra) { const p = { _id: 't' + (++n), status: 'draft', createdAt: new Date().toISOString(), timezone: TZ, tags: ['gestor-de-posts'], ...extra }; fake.posts.push(p); return p; }
const espelhoDe = id => fake.posts.find(p => (p.tags || []).includes('ig:' + id));
const ehTt = p => (p.platforms || []).some(x => x.platform === 'tiktok');

// PNG 64x64 gerado na hora (System.Drawing), para testar a conversão para JPG
function gerarPng() {
  const f = path.join(process.env.DADOS_DIR, 'teste.png');
  require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Add-Type -AssemblyName System.Drawing; $b=New-Object System.Drawing.Bitmap 64,64; $g=[System.Drawing.Graphics]::FromImage($b); $g.Clear([System.Drawing.Color]::OrangeRed); $b.Save($env:GP_F,[System.Drawing.Imaging.ImageFormat]::Png)"],
  { env: { ...process.env, GP_F: f }, windowsHide: true });
  return fs.readFileSync(f);
}

(async () => {
  // legenda
  const leg = app.legendaTikTok('Meu setup com @cliente.x e @luna_store 🔥\n\nComenta LUZ que eu te mando no direct!\n\n#a #b #c #d #e #f #g');
  assert(!/@/.test(leg), leg); assert(leg.includes('Link no perfil 👆'), leg);
  assert.strictEqual((leg.match(/#/g) || []).length, 5, leg);
  // slots: IG 19:00 → 18:00 e 20:00 ficam a < 2h; 07:30 tem outro TikTok → 12:00
  const s = app.escolherSlot(em(3, '19:00'), [{ platforms: [{ platform: 'tiktok' }], status: 'draft', scheduledFor: em(3, '07:30') }], TZ);
  assert.strictEqual(s, em(3, '12:00'));
  assert.strictEqual(app.escolherSlot(em(3, '12:00'), ['07:30', '18:00', '20:00', '22:30'].map(h => ({ platforms: [{ platform: 'tiktok' }], status: 'scheduled', scheduledFor: em(3, h) })), TZ), null);

  await new Promise(ok => app.server.listen(8835, '127.0.0.1', ok));
  const PNG = gerarPng();
  const pre = await fetch(process.env.ZERNIO_BASE + '/media/presign', { method: 'POST', headers: { Authorization: 'Bearer teste', 'Content-Type': 'application/json' }, body: JSON.stringify({ filename: 'a.png', contentType: 'image/png', size: PNG.length }) }).then(r => r.json());
  await fetch(pre.uploadUrl, { method: 'PUT', body: PNG });

  novo({ platforms: [{ platform: 'tiktok', accountId: 'acc_tt_1' }], status: 'scheduled', scheduledFor: em(3, '07:30'), tags: ['tiktok'] });
  const gradeAntes = fake.posts.filter(ehTt).map(p => JSON.stringify(p));

  // 1) carrossel PNG aprovado → espelho em modo foto, JPG, 12:00
  const car = novo({ title: 'Carrossel teste', content: 'Primeira linha do carrossel\n\nCom @cliente\nComenta KIT que eu te mando no direct\n#um #dois #tres #quatro #cinco #seis', mediaItems: [{ type: 'image', url: pre.publicUrl }, { type: 'image', url: pre.publicUrl }], platforms: [{ platform: 'instagram', accountId: 'acc_ig_1' }] });
  let r = await req('POST', `/api/posts/${car._id}/aprovar`, { quando: em(3, '19:00'), tiktok: true });
  assert.strictEqual(r.s, 200, JSON.stringify(r.j)); assert.strictEqual(r.j.tiktok.status, 'criado', JSON.stringify(r.j.tiktok));
  let e = espelhoDe(car._id);
  assert(e && e.status === 'scheduled' && e.scheduledFor === em(3, '12:00'), JSON.stringify(e));
  assert.deepStrictEqual(e.tags, ['gestor-de-posts', 'calendario', 'tiktok', 'espelho-ig', 'ig:' + car._id]);
  const psd = e.platforms[0].platformSpecificData;
  assert.strictEqual(e.platforms[0].accountId, 'acc_tt_1');
  assert(psd.mediaType === 'photo' && psd.autoAddMusic && psd.photoCoverIndex === 0 && psd.privacyLevel === 'PUBLIC_TO_EVERYONE' && psd.expressConsentGiven, JSON.stringify(psd));
  assert.strictEqual(e.content, 'Primeira linha do carrossel');
  assert(psd.description.includes('Link no perfil 👆') && !psd.description.includes('@') && (psd.description.match(/#/g) || []).length === 5, psd.description);
  for (const m of e.mediaItems) { const b = Buffer.from(await (await fetch(m.url)).arrayBuffer()); assert(b[0] === 0xff && b[1] === 0xd8, 'não é JPG: ' + m.url); }
  const lista = (await req('GET', '/api/posts')).j.posts;
  assert(lista.find(p => p.id === car._id).espelho, 'card sem info do espelho');

  // 2) mudar horário reaproveita o mesmo espelho (sem duplicar)
  r = await req('POST', `/api/posts/${car._id}/aprovar`, { quando: em(3, '09:00'), tiktok: true });
  assert.strictEqual(r.j.tiktok.status, 'atualizado', JSON.stringify(r.j.tiktok));
  assert.strictEqual(fake.posts.filter(p => (p.tags || []).includes('ig:' + car._id)).length, 1);
  assert.strictEqual(espelhoDe(car._id).scheduledFor, em(3, '12:00'));

  // 3) recusar o post do IG apaga o espelho
  r = await req('POST', `/api/posts/${car._id}/recusar`, { motivo: 'teste' });
  assert.strictEqual(r.j.tiktok.status, 'apagado'); assert(!espelhoDe(car._id));

  // 4) reel: mesmo vídeo + campos do vídeo (post sem plataforma = Instagram)
  const reel = novo({ content: 'Reel teste', mediaItems: [{ type: 'video', url: 'https://cdn.exemplo/v.mp4' }], platforms: [] });
  r = await req('POST', `/api/posts/${reel._id}/aprovar`, { quando: em(4, '12:00'), tiktok: true });
  e = espelhoDe(reel._id);
  assert.strictEqual(r.j.tiktok.status, 'criado', JSON.stringify(r.j)); assert.strictEqual(e.mediaItems[0].url, 'https://cdn.exemplo/v.mp4');
  assert.strictEqual(e.platforms[0].platformSpecificData.videoCoverTimestampMs, 1000); assert.strictEqual(e.scheduledFor, em(4, '07:30'));

  // 5) trabalho e checkbox desmarcado não espelham
  const trab = novo({ content: 'Case cliente', tags: ['trabalho'], mediaItems: [{ type: 'video', url: 'https://cdn.exemplo/c.mp4' }], platforms: [{ platform: 'instagram', accountId: 'acc_ig_1' }] });
  r = await req('POST', `/api/posts/${trab._id}/aprovar`, { quando: em(5, '19:00'), tiktok: true });
  assert.strictEqual(r.j.tiktok.status, 'pulado'); assert(!espelhoDe(trab._id));
  const desm = novo({ content: 'X', mediaItems: [{ type: 'video', url: 'https://cdn.exemplo/x.mp4' }], platforms: [{ platform: 'instagram', accountId: 'acc_ig_1' }] });
  r = await req('POST', `/api/posts/${desm._id}/aprovar`, { quando: em(5, '19:00'), tiktok: false });
  assert.strictEqual(r.j.tiktok.status, 'pulado'); assert(!espelhoDe(desm._id));

  // 6) post só de TikTok: aprova normal, sem espelho
  const tt = fake.posts.find(p => p.content === 'Reel TikTok: setup de luz barato');
  r = await req('POST', `/api/posts/${tt._id}/aprovar`, { quando: em(6, '20:00') });
  assert.strictEqual(r.j.tiktok.status, 'pulado');

  // a grade de TikTok que já existia não foi tocada pelo espelho
  const depois = fake.posts.filter(p => ehTt(p) && !(p.tags || []).includes('espelho-ig') && p._id !== tt._id).map(p => JSON.stringify(p));
  assert.deepStrictEqual(depois, gradeAntes.filter(x => JSON.parse(x)._id !== tt._id));
  console.log('OK: espelho no TikTok — todos os testes passaram');
  process.exit(0);
})().catch(e => { console.error('FALHOU:', e); process.exit(1); });
