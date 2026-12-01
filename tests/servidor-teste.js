// Sobe o Zernio falso (8821) + o app apontando para ele (8832). Só para teste.
process.env.ZERNIO_BASE = 'http://127.0.0.1:8821/api/v1';
process.env.ZERNIO_API_KEY = 'teste';
process.env.DADOS_DIR = require('path').join(require('os').tmpdir(), 'gestor-posts-teste');
require('./fake-zernio.js');
require('../server.js').server.listen(8832, '127.0.0.1', () => console.log('teste em http://127.0.0.1:8832'));
