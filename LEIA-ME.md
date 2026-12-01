# Gestor de Posts

Painel local para aprovar as postagens do Instagram que os agentes (ou você) deixam no **Zernio**, ver os carrosséis/PDFs gerados e o calendário do mês.

- Abrir: **Iniciar Gestor de Posts.cmd** → http://127.0.0.1:8830
- Fechar: **Encerrar Gestor de Posts.cmd** (ou Ajustes → Encerrar)
- Primeira vez: **Ajustes → cole a chave da API do Zernio** (zernio.com → Dashboard → API Keys). Fica só em `config.local.json`.

## Telas
- **Faixa "Depende de você"** (topo de todas as telas) — toda falta com `resp: "eu"` ainda aberta, por prazo; laranja = vence hoje, vermelho = atrasada. Botão **✓ Feito** resolve ali mesmo. O número também aparece no título da aba do navegador, e ao abrir o app o Windows avisa se houver pendência para hoje/atrasada (se a notificação for permitida).
- **Em produção** — quadro *💡 Ideia → 🧩 Falta material*, antes de Prontos. Nada daqui vai para o Zernio. No card: resolver cada falta (✓), mover entre Ideia/Falta material, **+ Falta**, **Editar nota**; botão **+ Nova ideia**. Quando a última falta é resolvida o item vira `"status": "pronto"` (o `post.json` cai em **Prontos** e segue o fluxo de Prontos). Fontes:
  - `post.json` com `"status": "ideia"` ou `"producao"` (sem `zernioId`) — mesmo com `quando`, não sincroniza enquanto estiver em produção;
  - `Documents\Carrosseis\producao.json` → `{ "itens": [ ... ] }` para o que ainda não tem pasta (item completo aparece em *✅ Material completo* até o agente criar a pasta e tirá-lo da lista).
  Campos de um item: `id` (opcional, o app cria), `titulo`, `nota`, `status` (`ideia` | `producao` | `pronto`), `formato` (`reel` | `carrossel` | `post` | `story`), `data` (publicação prevista, `AAAA-MM-DD`, opcional), `falta: [{ "tipo": "gravar|foto|edicao|dado|aprovacao|arte", "resp": "eu" ou nome do agente, "prazo": "AAAA-MM-DD" (opcional), "nota": "..." }]`. Resolvida = `"resolvida": true` (o app grava junto `resolvidaEm`).
- **Aprovação** — rascunhos do Zernio (pendentes). *Aprovar* agenda na data/hora escolhida; *Recusar* devolve para rascunho com a etiqueta `recusado` (nada é apagado; dá para reabrir). Também edita legenda e publica na hora. Abas por rede no topo: **Geral** (tudo, inclusive post sem rede definida), **Instagram** e **TikTok** — o número em cada uma é o de pendentes; as abas de status (Pendentes, Agendados…) contam só a rede escolhida.
- **Espelho no TikTok** — ao **Aprovar** um post do Instagram, o app cria na hora a versão do TikTok, já agendada no mesmo dia (conta definida em `TIKTOK_CONTA`; sem ela o espelho fica desligado). Card com o checkbox **também no TikTok**: vem marcado, e desmarcado quando o post tem a tag `trabalho` (cases, collab, clientes). Horário: o primeiro slot livre entre 07:30 / 12:00 / 18:00 / 20:00 / 22:30 que fique a 2 h ou mais do Instagram e a 1 h ou mais de outro TikTok daquele dia; sem slot livre, o app avisa e não cria. Reel usa o mesmo vídeo; carrossel/foto vai no modo foto do TikTok com as imagens convertidas para JPG. Legenda: sem `@`, "Comenta X que eu te mando…" vira "Link no perfil 👆", e ficam no máximo 5 hashtags. Tags: `gestor-de-posts`, `calendario`, `tiktok`, `espelho-ig`, `ig:<id do Instagram>`. **Mudar horário** atualiza o mesmo espelho; **Recusar/Cancelar agendamento** ou **Reabrir** apaga o espelho se ele ainda não saiu. O app só mexe em posts com a tag `espelho-ig`. Ligação IG → TikTok em `dados/espelhos.json`.
- **Prontos** — posts finalizados **sem data**. Nada daqui vai para o Zernio até você escolher a data e clicar num dos botões:
  - **✓ Aprovar** — cria no Zernio e já aprova/agenda na data escolhida (o mesmo *Aprovar* da aba Aprovação, com o espelho do TikTok e o checkbox **também no TikTok**). Pede confirmação. Se a aprovação falhar, o post fica em Aprovação › Pendentes.
  - **Mandar pra Aprovação** — cria o rascunho com a data e ele aparece em Aprovação › Pendentes.
  Entram aqui:
  - `post.json` **sem** `quando` (ou com `"status": "pronto"`) e sem `zernioId`;
  - `pronto.json` com uma lista `posts` (cada item: `arquivo` ou `arquivos`/`slides`, `legenda`, `titulo` opcional). Ex.: `Carrosseis\2026-01-10-exemplo\pronto.json`.
  Nos dois casos o app grava `quando` e `zernioId` no arquivo, e o post sai da lista.
- **Calendário** — mês com tudo do Zernio, colorido por status. Posts **publicados** (ou parciais) de dias anteriores (fuso de SP) saem do calendário e seguem em *Aprovação › Publicados* (com as métricas e o link). Post de data passada que não saiu (pendente, agendado vencido, erro) aparece em **Prontos › Data passada, não publicados** para reagendar. Nada é apagado nem muda de status no Zernio.
- **Biblioteca** — pastas `Documents\Carrosseis` e `Documents\Roteiros` (dá para adicionar outras em Ajustes). Abre PDFs e, num carrossel, marca os slides e **manda para aprovação** (cria rascunho no Zernio).
- **Anúncios** — bloco **"Investimento e retorno do mês"** (gasto consolidado das 2 contas Meta: Gerenciador + Turbinar, definidas em `META_CONTA_GERENCIADOR` e `META_CONTA_TURBINAR`, novos membros no WhatsApp e custo por membro, leads, seguidores IG, comissão de afiliado, ROAS e saldo líquido com botão para preencher a comissão), relatório de criativos do agente de tráfego (gasto, leads, custo por lead, saldo e veredito de cada criativo), decisões separadas em *Precisa de você* e *Aprovadas, aguardando o agente*, e um **Histórico** (leituras, decisões e ações executadas, com filtro). O agente grava `dados/anuncios.json` (via `scripts/anuncios-meta.py`) e lê as respostas em `dados/anuncios-respostas.json` na próxima execução.

## Como os agentes entram no fluxo (sincronizado)
O Zernio é a fonte única do calendário.
- **Agente de calendário** (pode rodar em outro PC): cria cada post do calendário como **rascunho** no Zernio (`isDraft: true`, tags `gestor-de-posts` + `calendario`). Se o calendário mudar, ele atualiza o mesmo rascunho. Nunca agenda sozinho.
- **Agente de carrosséis** (roda no mesmo PC do painel): grava `post.json` na pasta do carrossel (`titulo`, `legenda`, `quando`, `versao`, `enviar`). O app lê a cada 1 min (e ao abrir), sobe os slides, cria o rascunho e grava o `zernioId` no arquivo. Mudou legenda, data ou versão? O rascunho é atualizado.

## Teste sem Instagram
`node tests/servidor-teste.js` sobe um Zernio falso (8821) e o app em http://127.0.0.1:8832.
`node tests/prontos-aprovar.test.js` testa os dois botões de Prontos (Zernio falso).
`node tests/espelho-tiktok.test.js` testa o espelho no TikTok (Zernio falso). Com `GP_ESPELHO_RASCUNHO=1` o espelho é criado como rascunho (para testar no Zernio real sem agendar).
