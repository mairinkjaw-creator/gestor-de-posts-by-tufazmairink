const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ARQ_ANUNCIOS = path.join(process.env.DADOS_DIR || path.join(__dirname, '..', 'dados'), 'anuncios.json');

// Verifica só a estrutura (os números reais mudam a cada leitura e ficam fora do Git).
test('anuncios.json tem dados mensais estruturados', { skip: !fs.existsSync(ARQ_ANUNCIOS) && 'sem dados/anuncios.json neste PC' }, () => {
  const dados = JSON.parse(fs.readFileSync(ARQ_ANUNCIOS, 'utf8'));
  assert.ok(Array.isArray(dados.mensal), 'mensal deve ser um array');
  for (const m of dados.mensal) {
    assert.match(m.mes, /^\d{4}-\d{2}$/);
    assert.equal(typeof m.total, 'number');
  }
});
