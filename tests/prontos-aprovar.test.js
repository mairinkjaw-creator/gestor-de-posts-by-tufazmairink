// Teste dos botões de Prontos: "✓ Aprovar" e "Mandar pra Aprovação", com o Zernio falso.
// Uso: node tests/prontos-aprovar.test.js
'use strict';
const assert = require('assert');
const path = require('path'), os = require('os'), fs = require('fs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gp-prontos-'));
process.env.FAKE_PORT = '8824';
process.env.ZERNIO_BASE = 'http://127.0.0.1:8824/api/v1';
process.env.ZERNIO_API_KEY = 'teste';
process.env.TIKTOK_CONTA = 'acc_tt_1';
process.env.DADOS_DIR = path.join(tmp, 'dados');
process.env.GP_PASTAS = JSON.stringify([{ nome: 'Teste', caminho: path.join(tmp, 'pastas') }]);
const fake = require('./fake-zernio.js');
const app = require('../server.js');
const B = 'http://127.0.0.1:8836';
const req = (method, p, body) => fetch(B + p, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(async r => ({ s: r.status, j: await r.json() }));
const TZ = 'America/Sao_Paulo';
const dia = n => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(Date.now() + n * 864e5));
const em = (n, hhmm) => app.instanteLocal(dia(n), hhmm, TZ).toISOString();
// PNG 1x1 válido
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

function pasta(nome, manifesto, arq) {
  const d = path.join(tmp, 'pastas', nome); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'slide-1.png'), PNG);
  fs.writeFileSync(path.join(d, arq), JSON.stringify(manifesto, null, 2));
  return path.join(d, arq);
}

(async () => {
  await new Promise(ok => app.server.listen(8836, '127.0.0.1', ok));
  const fA = pasta('a-aprovar', { titulo: 'Post A', legenda: 'Legenda A', arquivo: 'slide-1.png', status: 'pronto' }, 'post.json');
  const fB = pasta('b-pendente', { posts: [{ titulo: 'Post B', legenda: 'Legenda B', arquivo: 'slide-1.png' }] }, 'pronto.json');
  let itens = (await req('GET', '/api/prontos')).j.itens;
  assert.strictEqual(itens.length, 2, JSON.stringify(itens));
  const a = itens.find(i => i.titulo === 'Post A'), b = itens.find(i => i.titulo === 'Post B');

  // 1) ✓ Aprovar: entra já agendado no Zernio, com espelho do TikTok e decisão registrada
  let r = await req('POST', '/api/prontos/agendar', { id: a.id, quando: em(3, '19:00'), legenda: 'Legenda A2', aprovar: true, tiktok: true });
  assert.strictEqual(r.s, 200, JSON.stringify(r.j)); assert.strictEqual(r.j.aprovado, true, JSON.stringify(r.j));
  let zp = fake.posts.find(p => p._id === r.j.id);
  assert.strictEqual(zp.status, 'scheduled'); assert.strictEqual(zp.scheduledFor, em(3, '19:00')); assert.strictEqual(zp.content, 'Legenda A2');
  assert.strictEqual(r.j.tiktok.status, 'criado', JSON.stringify(r.j.tiktok));
  assert(fake.posts.some(p => (p.tags || []).includes('ig:' + zp._id)), 'sem espelho no TikTok');
  const dec = JSON.parse(fs.readFileSync(path.join(process.env.DADOS_DIR, fs.readdirSync(process.env.DADOS_DIR).find(f => /decis/.test(f))), 'utf8'));
  assert.strictEqual(dec[zp._id].acao, 'aprovado');
  let m = JSON.parse(fs.readFileSync(fA, 'utf8'));
  assert.strictEqual(m.zernioId, zp._id); assert.strictEqual(m.quando, em(3, '19:00'));

  // 2) Mandar pra Aprovação: rascunho em Pendentes, sem espelho
  r = await req('POST', '/api/prontos/agendar', { id: b.id, quando: em(4, '19:00'), legenda: 'Legenda B' });
  assert.strictEqual(r.s, 200, JSON.stringify(r.j)); assert(!r.j.aprovado);
  zp = fake.posts.find(p => p._id === r.j.id);
  assert.strictEqual(zp.status, 'draft');
  assert(!fake.posts.some(p => (p.tags || []).includes('ig:' + zp._id)));
  m = JSON.parse(fs.readFileSync(fB, 'utf8'));
  assert.strictEqual(m.posts[0].zernioId, zp._id); assert.strictEqual(m.posts[0].quando, em(4, '19:00'));

  // os dois saíram de Prontos
  itens = (await req('GET', '/api/prontos')).j.itens;
  assert.strictEqual(itens.length, 0, JSON.stringify(itens));
  console.log('OK: Prontos › Aprovar e Mandar pra Aprovação — todos os testes passaram');
  process.exit(0);
})().catch(e => { console.error('FALHOU:', e); process.exit(1); });
