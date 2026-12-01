# Gestor de Posts

Painel local (Node puro, sem dependências) para aprovar posts de Instagram/TikTok agendados pelo [Zernio](https://zernio.com), navegar pela biblioteca de carrosséis/PDFs e ver o calendário do mês. Roda só em `127.0.0.1`.

Documentação completa das telas e do fluxo: [LEIA-ME.md](LEIA-ME.md).

Este repositório é um **modelo**: vem sem nenhuma conta, perfil ou dado configurado. Cada um liga as próprias contas pelo `.env` (Zernio, TikTok e Meta) e define as pastas da Biblioteca em Ajustes. Nas faltas do quadro *Em produção*, o responsável `eu` (ou `você`) é o dono do painel. Os demais são nomes de agentes.

## Pré-requisitos
- Node.js 20.6 ou superior (testado no 24)
- Uma chave de API do Zernio
- Opcional: Python 3 e token da Meta, só para `scripts/anuncios-meta.py`
- Opcional: PowerShell no Windows, para os atalhos `.cmd`

## Instalação
```bash
git clone <url-do-repositorio> gestor-de-posts
cd gestor-de-posts
cp .env.example .env     # Windows: copy .env.example .env
```
Não há `npm install`: o app não tem dependências.

## Configuração
Edite `.env` (veja os comentários em `.env.example`). O mínimo é `ZERNIO_API_KEY`; também dá para colar a chave em **Ajustes** depois de abrir o painel, e ela fica em `config.local.json` (ignorado pelo Git).

| Variável | Para quê |
|---|---|
| `ZERNIO_API_KEY` | chave da API do Zernio |
| `TIKTOK_CONTA` | ID da conta TikTok no Zernio; vazio desliga o espelho no TikTok |
| `PORT` | porta local (padrão 8830) |
| `DADOS_DIR` | pasta dos dados locais (padrão `./dados`) |
| `GP_PASTAS` | pastas da Biblioteca em JSON |
| `PRODUCAO_FILE` | arquivo `producao.json` dos itens em produção |
| `META_TOKEN`, `META_CONTA_GERENCIADOR`, `META_CONTA_TURBINAR`, `META_IG_PROFILE_ID` | só para `scripts/anuncios-meta.py` |

## Executar
```bash
npm start
# ou: node --env-file-if-exists=.env server.js
```
Abra http://127.0.0.1:8830. No Windows, `Iniciar Gestor de Posts.cmd` sobe o servidor e abre o navegador.

## Testes
```bash
npm test
```
Usam um Zernio falso local e pastas temporárias; não tocam em dados reais.

## Dados e privacidade
`dados/`, `config.local.json` e `.env` ficam só na máquina e estão no `.gitignore`. Nada é enviado para fora além das chamadas ao Zernio.
