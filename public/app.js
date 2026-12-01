'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const TZ = 'America/Sao_Paulo';
const OFFSET = '-03:00'; // Brasil sem horário de verão desde 2019
const st = { status: null, posts: [], filtro: 'pendente', rede: 'geral', bib: [], filtroBib: 'todos', mes: new Date(), carregado: false };

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const arq = p => '/arquivo?p=' + encodeURIComponent(p);
const NOMES_EST = { pendente: 'Pendente', scheduled: 'Agendado', publishing: 'Publicando', published: 'Publicado', recusado: 'Recusado', failed: 'Erro', partial: 'Parcial', cancelled: 'Cancelado' };

function toast(msg, erro) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast' + (erro ? ' erro' : ''); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, erro ? 6000 : 3000);
}
async function api(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json' }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.erro || ('Erro ' + r.status));
  return d;
}

// ---------- datas
const fmt = (iso, o) => new Intl.DateTimeFormat('pt-BR', { timeZone: TZ, ...o }).format(new Date(iso));
const quandoTxt = iso => iso ? fmt(iso, { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'sem data';
function chaveDia(iso) { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(iso)).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`; }
function paraInput(iso) {
  if (!iso) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
function sugestao() {
  const [h, m] = (st.status?.horarioPadrao || '19:00').split(':');
  const d = new Date(); const hoje = chaveDia(d.toISOString());
  let iso = `${hoje}T${h}:${m}:00${OFFSET}`;
  if (new Date(iso) < new Date(Date.now() + 30 * 60e3)) { d.setDate(d.getDate() + 1); iso = `${chaveDia(d.toISOString())}T${h}:${m}:00${OFFSET}`; }
  return paraInput(iso);
}
const deInput = v => v ? v + ':00' + OFFSET : null;

// ---------- navegação
function ir() {
  const v = (location.hash || '#aprovacao').slice(1);
  $$('.nav a').forEach(a => a.classList.toggle('active', a.dataset.view === v));
  $$('main section').forEach(s => s.hidden = s.dataset.sec !== v);
  if (v === 'calendario') carregarPosts().then(renderCal);
  if (v === 'biblioteca') carregarBib();
  if (v === 'ajustes') renderAjustes();
  if (v === 'anuncios') carregarAds();
  if (v === 'prontos') carregarProntos();
  if (v === 'producao') carregarProducao();
}

// ---------- prontos (post.json sem "quando" ou pronto.json — ainda não estão no Zernio)
async function carregarProntos() {
  let itens = [];
  try { itens = (await api('/api/prontos')).itens; } catch (e) { toast(e.message, true); }
  st.prontos = itens;
  contarProntos();
  $('#listaProntos').innerHTML = itens.length ? itens.map((p, n) => `<article class="card" data-pronto="${n}">
    <div class="strip">${p.imagens.length ? p.imagens.map(f => `<img src="${arq(f)}" loading="lazy" alt="">`).join('') : '<div class="vazio">sem imagem</div>'}</div>
    <div class="meta"><span class="pill pendente">Pronto</span><span>${p.imagens.length > 1 ? 'carrossel · ' + p.imagens.length + ' slides' : 'imagem única'}</span><span>· ${esc(p.pasta)}</span></div>
    <div class="cap"><b>${esc(p.titulo)}</b>${p.nota ? `<br><small class="sub">${esc(p.nota)}</small>` : ''}</div>
    <div class="cap">${esc(p.legenda) || '<i style="color:var(--muted)">sem legenda</i>'}</div>
    <div class="acts"><label class="sub">Publicar em</label>
      <input type="datetime-local" data-pquando value="${esc(sugestao())}">
      <label class="sub" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-tiktok checked> também no TikTok</label>
      <div class="row"><button class="btn good" data-pact="aprovar" style="flex:1">✓ Aprovar</button><button class="btn" data-pact="agendar">Mandar pra Aprovação</button></div>
      <div class="row"><button class="btn" data-pact="legenda">Editar legenda</button></div></div>
  </article>`).join('') : '<div class="empty">Nenhum post pronto sem data.</div>';
}
$('#prontosRecarregar').onclick = carregarProntos;
$('#listaProntos').addEventListener('click', async e => {
  const b = e.target.closest('[data-pact]'); if (!b) return;
  const card = b.closest('[data-pronto]'), p = st.prontos[+card.dataset.pronto];
  if (b.dataset.pact === 'legenda') {
    abrirModal(`<h2>Legenda</h2><textarea id="pLeg" style="min-height:260px">${esc(p.legenda)}</textarea>
      <p class="sub"><span id="pChars">${p.legenda.length}</span>/2200 · vale para o agendamento deste post.</p>
      <div class="row"><button class="btn brand" id="pLegOk">Usar esta legenda</button></div>`);
    $('#pLeg').addEventListener('input', ev => $('#pChars').textContent = ev.target.value.length);
    $('#pLegOk').onclick = () => { p.legenda = $('#pLeg').value; $$('.cap', card)[1].textContent = p.legenda; fecharModal(); };
    return;
  }
  const q = $('[data-pquando]', card).value;
  if (!q) return toast('Escolha data e hora.', true);
  if (!st.status?.temChave) return toast('Conecte o Zernio em Ajustes.', true);
  const aprovar = b.dataset.pact === 'aprovar', rotulo = b.textContent, tiktok = $('[data-tiktok]', card).checked;
  if (aprovar && !confirm(`Aprovar e agendar "${p.titulo}" para ${new Date(deInput(q)).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}?`)) return;
  b.disabled = true; b.textContent = 'Enviando…';
  try {
    const r = await api('/api/prontos/agendar', { method: 'POST', body: { id: p.id, quando: deInput(q), legenda: p.legenda, aprovar, tiktok } });
    if (!aprovar) toast('Enviado ao Zernio com a data — está em Aprovação.');
    else if (!r.aprovado) toast(r.erro, true);
    else {
      const tt = r.tiktok, ttTxt = !tt ? '' : { criado: ` TikTok agendado (${quandoTxt(tt.quando)}).`, 'sem-horario': ' TikTok: sem horário livre nesse dia.', erro: ' TikTok falhou: ' + tt.motivo }[tt.status] || '';
      toast('Aprovado e agendado.' + ttTxt, tt?.status === 'erro' || tt?.status === 'sem-horario');
    }
    await carregarProntos(); carregarPosts(true).then(renderCal);
  } catch (err) { toast(err.message, true); b.disabled = false; b.textContent = rotulo; }
});

// ---------- em produção (ideia / falta material) + faixa de pendências do dono do painel
const TIPOS_FALTA = { gravar: 'Gravar', foto: 'Foto', edicao: 'Edição', 'edição': 'Edição', dado: 'Dado seu', aprovacao: 'Sua aprovação', 'aprovação': 'Sua aprovação', arte: 'Arte' };
const FORMATOS = ['reel', 'carrossel', 'post', 'story'];
const TITULO_BASE = document.title;
const prod = { itens: [], hoje: chaveDia(new Date().toISOString()), avisou: false };
const tipoTxt = t => TIPOS_FALTA[String(t).toLowerCase()] || t;
const ehDono = r => /^(eu|voc[eê])$/i.test(String(r || '').trim());
const diaMes = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) : '';
const urgencia = prazo => !prazo ? '' : prazo < prod.hoje ? 'vencido' : prazo === prod.hoje ? 'hoje' : '';

function pendenciasDono() {
  const l = [];
  prod.itens.forEach((it, n) => it.status !== 'pronto' && it.falta.forEach(f => { if (!f.resolvida && ehDono(f.resp)) l.push({ it, n, f }); }));
  return l.sort((a, b) => (a.f.prazo || '9999').localeCompare(b.f.prazo || '9999'));
}

async function carregarProducao() {
  try { const d = await api('/api/producao'); prod.itens = d.itens; prod.hoje = d.hoje || prod.hoje; }
  catch (e) { return toast(e.message, true); }
  renderPendencias(); renderQuadro();
}

function renderPendencias() {
  const l = pendenciasDono(), urg = l.filter(p => urgencia(p.f.prazo));
  document.title = (l.length ? `(${l.length}) ` : '') + TITULO_BASE;
  const box = $('#pendencias'); box.hidden = !l.length;
  box.innerHTML = l.length ? `<div class="pend-tit"><b>Depende de você</b> <span class="sub">${l.length} pendência${l.length > 1 ? 's' : ''}${urg.length ? ` · <b class="pend-urg">${urg.length} para hoje ou atrasada${urg.length > 1 ? 's' : ''}</b>` : ''}</span></div>
    <div class="pend-lista">${l.map(({ it, n, f }) => `<div class="pend ${urgencia(f.prazo)}">
      <a href="#producao"><b>${esc(f.nota || tipoTxt(f.tipo))}</b> · ${esc(it.titulo)}${f.prazo ? ` · <span class="pend-prazo">${urgencia(f.prazo) === 'vencido' ? 'atrasado, era ' : urgencia(f.prazo) === 'hoje' ? 'hoje, ' : 'até '}${diaMes(f.prazo)}</span>` : ''}</a>
      <button class="ghost" data-resolver="${n}:${f.idx}" title="Marcar como resolvida">✓ Feito</button></div>`).join('')}</div>` : '';
  if (!prod.avisou && urg.length && 'Notification' in window) {
    prod.avisou = true;
    const avisar = () => new Notification('Gestor de Posts: ' + urg.length + ' pendência(s) para hoje', { body: urg.map(p => (p.f.nota || tipoTxt(p.f.tipo)) + ' · ' + p.it.titulo).join('\n'), icon: 'icon.png' });
    if (Notification.permission === 'granted') avisar();
    else if (Notification.permission === 'default') Notification.requestPermission().then(r => r === 'granted' && avisar());
  }
}

// Card: faixa de urgência, data/formato/rede, título + nota em 1 linha, próximo passo em destaque,
// demais faltas e legenda recolhidas, ações secundárias no menu ⋯.
const DIAS_SEM = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const ICONE_FMT = { reel: '🎬', carrossel: '🖼', post: '📷', story: '📱' };
const NOME_FMT = { reel: 'Reel', carrossel: 'Carrossel', post: 'Post', story: 'Story' };
prod.filtro = 'tudo'; prod.abertos = new Set();
const diaUTC = d => new Date(d + 'T12:00:00Z');
const somaDias = (d, n) => { const t = diaUTC(d); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const chipData = d => DIAS_SEM[diaUTC(d).getUTCDay()] + ' ' + diaMes(d);
const redeTxt = r => String(r || 'ig').split(/[\/,]/).map(x => ({ instagram: 'IG', ig: 'IG', tiktok: 'TikTok', tt: 'TikTok' }[x.trim().toLowerCase()] || x.trim())).join(' · ');
const abertasDe = it => it.falta.filter(f => !f.resolvida);
// data de referência = a mais cedo entre a data do post e os prazos abertos
const dataRef = it => [it.data, ...abertasDe(it).map(f => f.prazo)].filter(Boolean).sort()[0] || null;
function urgCard(it) {
  const d = dataRef(it);
  if (!d) return 'depois';
  return d < prod.hoje ? 'atrasado' : d <= somaDias(prod.hoje, 3) ? 'breve' : 'depois';
}
function prazoTxt(p) {
  if (!p) return '';
  if (p < prod.hoje) return `<span class="pp-prazo atrasado">ATRASADO · ${diaMes(p)}</span>`;
  if (p === prod.hoje) return '<span class="pp-prazo breve">HOJE</span>';
  return `<span class="pp-prazo${p <= somaDias(prod.hoje, 3) ? ' breve' : ''}">até ${diaMes(p)}</span>`;
}
const selo = r => ehDono(r) ? '<b class="selo voce">VOCÊ</b>' : `<b class="selo">${esc(r || '—')}</b>`;
const det = (k, cls, resumo, corpo) => `<details class="${cls}" data-k="${esc(k)}"${prod.abertos.has(k) ? ' open' : ''}><summary>${resumo}</summary>${corpo}</details>`;

function cardProd(it, n) {
  const abertas = abertasDe(it), feitas = it.falta.length - abertas.length, [prox, ...resto] = abertas;
  const fmtK = String(it.formato || '').toLowerCase();
  const passo = prox ? `<div class="pp">
      <div class="pp-tit">PRÓXIMO PASSO</div>
      <div class="pp-linha">${selo(prox.resp)}<span class="pp-txt">${esc(prox.nota || tipoTxt(prox.tipo))}</span>${prazoTxt(prox.prazo)}</div>
      <div class="pp-acao"><span class="etq">${esc(tipoTxt(prox.tipo))}</span><button class="feito" data-resolver="${n}:${prox.idx}">✓ Feito</button></div>
      ${resto.length ? det(it.id + ':resto', 'pp-resto', `+${resto.length} tarefa${resto.length > 1 ? 's' : ''} ▾`, `<ul>${resto.map(f => `<li>${selo(f.resp)}<span class="pp-txt">${esc(f.nota || tipoTxt(f.tipo))}</span>${prazoTxt(f.prazo)}<button class="ghost" data-resolver="${n}:${f.idx}" title="Marcar como feito">✓</button></li>`).join('')}</ul>`) : ''}
    </div>` : '';
  const mover = it.status === 'ideia' ? '<button data-pr="mover" data-para="producao">→ Falta material</button>' : it.status === 'producao' ? '<button data-pr="mover" data-para="ideia">← Voltar para Ideia</button>' : '<button data-pr="mover" data-para="producao">Reabrir</button>';
  return `<article class="pcard u-${urgCard(it)}" data-prod="${n}">
    ${it.capa ? `<img class="pcapa" src="${arq(it.capa)}" loading="lazy" alt="">` : ''}
    <div class="ptopo">${it.data ? `<b class="chip-data">${chipData(it.data)}</b>` : '<b class="chip-data sem">Sem data</b>'}<span class="pfmt">${ICONE_FMT[fmtK] || '📝'} ${esc(NOME_FMT[fmtK] || it.formato || 'Post')} · ${esc(redeTxt(it.rede))}</span>
      <details class="pmenu"><summary title="Mais ações">⋯</summary><div class="pmenu-lista">${mover}<button data-pr="falta">+ Falta</button><button data-pr="nota">Editar nota</button></div></details></div>
    <b class="ptit">${esc(it.titulo)}</b>
    ${it.nota ? `<p class="pnota" title="${esc(it.nota)}">${esc(it.nota)}</p>` : ''}
    ${it.pasta ? `<small class="ppasta">📁 ${esc(it.pasta)}</small>` : ''}
    ${passo}
    ${(it.legenda || feitas) ? `<div class="prodape">${it.legenda ? det(it.id + ':leg', 'pleg', 'ver legenda ▾', `<p>${esc(it.legenda)}</p><button class="ghost" data-copiar="${n}">Copiar legenda</button>`) : '<span></span>'}${feitas ? `<small class="sub">✓ ${feitas} feita${feitas > 1 ? 's' : ''}</small>` : ''}</div>` : ''}
  </article>`;
}

// Grupos dentro da coluna: Atrasados · Esta semana · Próxima semana · <mês> · Sem data (semana começa na segunda)
function grupoSemana(d) {
  if (!d) return 'Sem data';
  if (d < prod.hoje) return 'Atrasados';
  const dow = (diaUTC(prod.hoje).getUTCDay() + 6) % 7, fimSemana = somaDias(prod.hoje, 6 - dow);
  if (d <= fimSemana) return 'Esta semana';
  if (d <= somaDias(fimSemana, 7)) return 'Próxima semana';
  return MESES[+d.slice(5, 7) - 1] + (d.slice(0, 4) !== prod.hoje.slice(0, 4) ? ' ' + d.slice(0, 4) : '');
}
const passaFiltro = it => prod.filtro === 'tudo' ? true
  : prod.filtro === 'eu' ? abertasDe(it).some(f => ehDono(f.resp))
  : abertasDe(it).some(f => !ehDono(f.resp));

function renderQuadro() {
  const n = prod.itens.filter(i => i.status !== 'pronto').length;
  $('#nProd').textContent = n; $('#nProd').hidden = !n;
  $$('#prodFiltro button').forEach(b => b.classList.toggle('on', b.dataset.pf === prod.filtro));
  const col = (st_, tit, sub) => {
    const l = prod.itens.map((it, i) => [it, i]).filter(([it]) => it.status === st_ && passaFiltro(it))
      .sort(([a], [b]) => (a.data || '9999').localeCompare(b.data || '9999') || (dataRef(a) || '9999').localeCompare(dataRef(b) || '9999'));
    let html = '', atual = null;
    for (const [it, i] of l) {
      const g = grupoSemana(it.data);
      if (g !== atual) { html += `<div class="grupo">${g}</div>`; atual = g; }
      html += cardProd(it, i);
    }
    return `<div class="col"><div class="col-tit"><h3>${tit} <i>${l.length}</i></h3><small class="sub">${sub}</small></div>
      ${html || '<div class="col-vazia">Nada aqui.</div>'}</div>`;
  };
  const completos = prod.itens.some(i => i.status === 'pronto');
  const nPend = st.posts.filter(p => grupo(p) === 'pendente').length, nAg = st.posts.filter(p => grupo(p) === 'scheduled').length;
  $('#quadro').innerHTML = col('ideia', '💡 Ideia', 'Título e nota.') + col('producao', '🧩 Falta material', 'O que falta, quem resolve e até quando.')
    + (completos ? col('pronto', '✅ Material completo', 'Aguardando o agente montar a pasta.') : '')
    + `<div class="col col-seg"><div class="col-tit"><h3>Depois</h3><small class="sub">O fluxo de sempre.</small></div>
      <a class="seg" href="#prontos">Prontos <i>${st.prontos ? st.prontos.length : '–'}</i></a>
      <a class="seg" href="#aprovacao">Aprovação <i>${nPend}</i></a><a class="seg" href="#aprovacao" data-ag>Agendado <i>${nAg}</i></a></div>`;
}
// Lembra o que está aberto (legenda, +tarefas) entre as atualizações automáticas; o menu ⋯ recarrega fechado.
$('#quadro').addEventListener('toggle', e => {
  const d = e.target;
  if (d.classList.contains('pmenu')) { if (d.open) $$('#quadro .pmenu[open]').forEach(x => x !== d && (x.open = false)); return; }
  if (d.dataset.k) d.open ? prod.abertos.add(d.dataset.k) : prod.abertos.delete(d.dataset.k);
}, true);
document.addEventListener('click', e => { if (!e.target.closest('.pmenu')) $$('#quadro .pmenu[open]').forEach(d => d.open = false); });
$('#prodFiltro').addEventListener('click', e => { const b = e.target.closest('[data-pf]'); if (!b) return; prod.filtro = b.dataset.pf; renderQuadro(); });

async function acaoProd(corpo, msg) {
  try { const r = await api('/api/producao', { method: 'POST', body: corpo }); toast(r.pronto ? 'Tudo resolvido — o post foi para Prontos.' : msg); await carregarProducao(); if (r.pronto) carregarProntos(); return true; }
  catch (e) { toast(e.message, true); return false; }
}

document.addEventListener('click', e => {
  const r = e.target.closest('[data-resolver]'); if (!r) return;
  const [n, idx] = r.dataset.resolver.split(':').map(Number), it = prod.itens[n];
  r.disabled = true; acaoProd({ acao: 'resolver', id: it.id, idx }, 'Falta resolvida.');
});
$('#quadro').addEventListener('click', e => {
  if (e.target.closest('[data-ag]')) { setTimeout(() => $('#abasAprov [data-f=scheduled]').click(), 0); return; }
  const cp = e.target.closest('[data-copiar]');
  if (cp) { navigator.clipboard.writeText(prod.itens[+cp.dataset.copiar].legenda).then(() => toast('Legenda copiada.'), () => toast('Não deu para copiar.', true)); return; }
  const b = e.target.closest('[data-pr]'); if (!b) return;
  const menu = b.closest('.pmenu'); if (menu) menu.open = false;
  const it = prod.itens[+b.closest('[data-prod]').dataset.prod];
  if (b.dataset.pr === 'mover') return acaoProd({ acao: 'mover', id: it.id, status: b.dataset.para }, 'Movido.');
  if (b.dataset.pr === 'nota') {
    abrirModal(`<h2>Nota</h2><p class="sub">${esc(it.titulo)}</p><textarea id="prNota">${esc(it.nota)}</textarea>
      <div class="row"><button class="btn brand" id="prNotaOk">Salvar</button></div>`);
    $('#prNotaOk').onclick = async () => { if (await acaoProd({ acao: 'nota', id: it.id, nota: $('#prNota').value }, 'Nota salva.')) fecharModal(); };
    return;
  }
  abrirModal(`<h2>O que falta</h2><p class="sub">${esc(it.titulo)}</p>
    <div class="form-prod"><label>Tipo<select id="fTipo">${['gravar', 'foto', 'edicao', 'dado', 'aprovacao', 'arte'].map(t => `<option value="${t}">${tipoTxt(t)}</option>`).join('')}</select></label>
    <label>Responsável<input id="fResp" value="eu" placeholder="eu ou nome do agente"></label>
    <label>Prazo (opcional)<input id="fPrazo" type="date"></label>
    <label>Detalhe<input id="fNota" placeholder="ex.: escolher o vídeo"></label></div>
    <div class="row"><button class="btn brand" id="fOk">Adicionar</button></div>`);
  $('#fOk').onclick = async () => { if (await acaoProd({ acao: 'falta', id: it.id, tipo: $('#fTipo').value, resp: $('#fResp').value, prazo: $('#fPrazo').value, nota: $('#fNota').value }, 'Falta adicionada.')) fecharModal(); };
});
$('#prodNova').onclick = () => {
  abrirModal(`<h2>Nova ideia</h2><div class="form-prod"><label>Título<input id="iTit"></label>
    <label>Formato<select id="iFmt"><option value="">—</option>${FORMATOS.map(f => `<option>${f}</option>`).join('')}</select></label></div>
    <label class="sub">Nota</label><textarea id="iNota"></textarea>
    <div class="row"><button class="btn brand" id="iOk">Criar</button></div>`);
  $('#iTit').focus();
  $('#iOk').onclick = async () => { if (await acaoProd({ acao: 'criar', titulo: $('#iTit').value, formato: $('#iFmt').value, nota: $('#iNota').value }, 'Ideia criada.')) fecharModal(); };
};
$('#prodRecarregar').onclick = carregarProducao;

// ---------- anúncios (dados/anuncios.json, escrito pelo agente de tráfego)
const brl = v => v == null ? '—' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const adsSt = { d: null, filtro: 'tudo' };

// Estado de uma decisão: pendente → aprovada (aguardando o agente) → executada; ou recusada.
function estadoDec(x, resp) {
  const r = resp[x.id];
  if (x.executada) return { cls: 'published', txt: 'Executada ' + quandoTxt(x.executada.em) };
  if (!r) return { cls: 'pendente', txt: 'Esperando você' };
  if (r.acao === 'recusado') return { cls: 'recusado', txt: 'Recusada ' + quandoTxt(r.em) };
  return { cls: 'scheduled', txt: 'Aprovada ' + quandoTxt(r.em) + ' · aguardando o agente' };
}

function eventosAds(d) {
  const resp = d.respostas || {}, tit = Object.fromEntries((d.decisoes || []).map(x => [x.id, x.titulo]));
  const ev = [];
  (d.historico || []).forEach(h => ev.push({ em: h.em, tipo: 'leituras', cls: 'scheduled', rot: 'Leitura',
    txt: `${brl(h.gastoMes)} gastos · ${h.leads ?? '—'} leads · ${brl(h.cpl)} por lead · saldo ${brl(h.saldo)}`, sub: h.nota }));
  (d.decisoes || []).forEach(x => x.criadaEm && ev.push({ em: x.criadaEm, tipo: 'decisoes', cls: 'pendente', rot: 'Proposta do agente', txt: x.titulo, sub: x.detalhe }));
  Object.entries(resp).forEach(([id, r]) => ev.push({ em: r.em, tipo: 'decisoes', cls: r.acao === 'aprovado' ? 'published' : 'recusado',
    rot: r.acao === 'aprovado' ? 'Você aprovou' : 'Você recusou', txt: tit[id] || id, sub: r.obs }));
  (d.acoes || []).forEach(a => ev.push({ em: a.em, tipo: 'acoes', cls: 'published', rot: 'Agente executou', txt: a.texto,
    sub: a.decisaoId && tit[a.decisaoId] ? 'Decisão: ' + tit[a.decisaoId] : '' }));
  return ev.filter(e => e.em).sort((a, b) => new Date(b.em) - new Date(a.em));
}

function renderHistAds() {
  const ev = eventosAds(adsSt.d).filter(e => adsSt.filtro === 'tudo' || e.tipo === adsSt.filtro);
  let dia = '', h = '';
  for (const e of ev) {
    const k = fmt(e.em, { weekday: 'long', day: '2-digit', month: 'long' });
    if (k !== dia) { dia = k; h += `<div class="hist-dia">${esc(k)}</div>`; }
    h += `<div class="hist-ev"><span class="hist-hora">${fmt(e.em, { hour: '2-digit', minute: '2-digit' })}</span>
      <span class="pill ${e.cls}">${esc(e.rot)}</span><div><b>${esc(e.txt)}</b>${e.sub ? `<br><small class="sub">${esc(e.sub)}</small>` : ''}</div></div>`;
  }
  $('#adsHist').innerHTML = h || '<div class="empty">Nada aqui ainda.</div>';
}

async function carregarAds() {
  let d; try { d = await api('/api/anuncios'); } catch (e) { return toast(e.message, true); }
  adsSt.d = d;
  const resp = d.respostas || {}, decs = d.decisoes || [];
  const pend = decs.filter(x => !resp[x.id] && !x.executada);
  const aguard = decs.filter(x => resp[x.id]?.acao === 'aprovado' && !x.executada);
  $('#nAds').textContent = pend.length; $('#nAds').hidden = !pend.length;
  if (!d.atualizadoEm) { $('#adsCorpo').innerHTML = '<div class="empty">O agente de tráfego ainda não mandou o primeiro relatório.</div>'; return; }
  $('#adsSub').textContent = 'Última leitura ' + quandoTxt(d.atualizadoEm) + (d.campanha ? ' · ' + d.campanha : '');

  const k = d.kpis || {}, hist = d.historico || [], ant = hist.length > 1 ? hist[hist.length - 2] : null;
  const delta = ant ? `<p class="sub">Desde a leitura anterior (${esc(quandoTxt(ant.em))}): +${brl((k.gastoMes ?? 0) - (ant.gastoMes ?? 0))} gastos, +${(k.leads ?? 0) - (ant.leads ?? 0)} leads.</p>` : '';
  const tiles = [['Gasto no mês', brl(k.gastoMes) + (k.tetoMes ? ' de ' + brl(k.tetoMes) : '')], ['Leads (entradas no grupo)', k.leads ?? '—'],
    ['Custo por lead', brl(k.cpl) + (k.cplMax ? ' · máx. ' + brl(k.cplMax) : '')], ['Saldo na conta', brl(k.saldo) + (k.diasSaldo != null ? ' · ~' + k.diasSaldo + ' dias' : '')]];
  const linha = a => `<tr><td><b>${esc(a.nome)}</b><br><small class="sub">${esc(a.status || '')}</small></td><td>${brl(a.gasto)}</td><td>${a.leads ?? '—'}</td>
    <td style="color:${a.cpl != null && k.cplMax && a.cpl > k.cplMax ? 'var(--red)' : 'var(--green)'}">${brl(a.cpl)}</td><td>${a.ctr != null ? a.ctr.toFixed(1) + '%' : '—'}</td><td>${esc(a.veredito || '')}</td></tr>`;
  const dec = (x, botoes) => {
    const s = estadoDec(x, resp), r = resp[x.id];
    return `<article class="panel" data-dec="${esc(x.id)}"><span class="pill ${s.cls}">${esc(s.txt)}</span><h3>${esc(x.titulo)}</h3><p class="sub">${esc(x.detalhe || '')}</p>
      ${r?.obs ? `<p class="sub">Sua observação: ${esc(r.obs)}</p>` : ''}${x.executada ? `<p class="sub">O que foi feito: ${esc(x.executada.texto)}</p>` : ''}
      ${botoes ? `<div class="row"><button class="btn good" data-ads="aprovado">✓ Aprovar</button><button class="btn bad" data-ads="recusado">✕ Recusar</button></div>` : ''}</article>`;
  };
  const sec = (t, itens, f) => itens.length ? `<h2>${t}</h2>${itens.map(f).join('')}` : '';

  const mensalList = d.mensal || [];
  const blocoMensal = mensalList.length ? `
    <div class="panel" style="overflow-x:auto">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;flex-wrap:wrap;gap:8px">
        <div>
          <h3 style="margin:0">Investimento e retorno do mês</h3>
          <p class="sub" style="margin:2px 0 0">Gasto consolidado nas 2 contas Meta (Gerenciador 1751 + Turbinar 749), membros no WhatsApp, leads, seguidores e retorno em comissões.</p>
        </div>
      </div>
      <table class="ads-tab">
        <thead>
          <tr>
            <th>Mês</th>
            <th>Gerenciador (1751)</th>
            <th>Turbinar (749)</th>
            <th>Total Investido</th>
            <th>Membros WhatsApp</th>
            <th>Custo / membro</th>
            <th>Leads (1751)</th>
            <th>Seguidores IG</th>
            <th>Comissão</th>
            <th>ROAS</th>
            <th>Saldo</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          ${mensalList.map(m => {
            const roasColor = m.roas != null ? (m.roas >= 1.0 ? 'var(--green)' : 'var(--red)') : 'inherit';
            const saldoColor = m.saldo != null ? (m.saldo >= 0 ? 'var(--green)' : 'var(--red)') : 'inherit';
            return `<tr>
              <td><b>${esc(m.rotulo || m.mes)}</b></td>
              <td>${brl(m.gasto1751)}</td>
              <td>${brl(m.gasto749)}</td>
              <td><b>${brl(m.total)}</b></td>
              <td>${m.membros != null ? `+${m.membros}` : '—'}${m.membrosDetalhe ? `<br><small class="sub">${esc(m.membrosDetalhe)}</small>` : ''}</td>
              <td style="color:${m.custoPorMembro != null && m.custoPorMembro <= 2.16 ? 'var(--green)' : 'inherit'}">${m.custoPorMembro != null ? brl(m.custoPorMembro) : '—'}</td>
              <td>${m.leads != null ? `${m.leads} <small class="sub">(${m.cpl != null ? brl(m.cpl) + '/lead' : ''})</small>` : '—'}</td>
              <td>${m.seguidores != null ? `${m.seguidores.toLocaleString('pt-BR')}` : '—'}</td>
              <td>${m.comissao != null ? brl(m.comissao) + (m.comissaoOrigem === 'financeiro' ? ' <small class="sub">(Financeiro)</small>' : '') : '<span class="sub">Não informada</span>'}</td>
              <td style="color:${roasColor};font-weight:600">${m.roas != null ? `${m.roas.toFixed(2)}x` : '—'}</td>
              <td style="color:${saldoColor};font-weight:600">${m.saldo != null ? (m.saldo >= 0 ? '+' : '') + brl(m.saldo) : '—'}</td>
              <td><button class="btn sm ghost" data-edit-comissao="${esc(m.mes)}" data-val="${m.comissao ?? ''}" title="Preencher ou alterar a comissão do mês">✏️ Comissão</button></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>` : '';

  $('#adsCorpo').innerHTML = `
    <div class="cards" style="grid-template-columns:repeat(auto-fit,minmax(180px,1fr))">${tiles.map(([t, v]) => `<div class="panel"><small class="sub">${t}</small><h2 style="margin:4px 0 0">${v}</h2></div>`).join('')}</div>
    ${delta}
    ${blocoMensal}
    ${pend.length ? sec(`Precisa de você (${pend.length})`, pend, x => dec(x, true)) : '<p class="sub">Nenhuma decisão esperando você.</p>'}
    ${sec(`Aprovadas, aguardando o agente (${aguard.length})`, aguard, x => dec(x, false))}
    ${d.resumo ? `<div class="panel"><h3>Leitura do agente</h3><pre class="txt" style="white-space:pre-wrap">${esc(d.resumo)}</pre></div>` : ''}
    <div class="panel" style="overflow-x:auto"><h3>Criativos</h3><table class="ads-tab">
      <thead><tr><th>Anúncio</th><th>Gasto</th><th>Leads</th><th>Custo/lead</th><th>CTR</th><th>Veredito</th></tr></thead>
      <tbody>${(d.anuncios || []).map(linha).join('')}</tbody></table></div>
    <div class="panel"><h3>Histórico</h3>
      <div class="tabs" id="adsAbas">${[['tudo', 'Tudo'], ['leituras', 'Leituras'], ['decisoes', 'Decisões'], ['acoes', 'Ações executadas']]
        .map(([f, t]) => `<button data-hf="${f}" class="${adsSt.filtro === f ? 'on' : ''}">${t}</button>`).join('')}</div>
      <div id="adsHist"></div></div>`;
  renderHistAds();
}
$('#adsRecarregar').onclick = carregarAds;
$('#adsCorpo').addEventListener('click', async e => {
  const f = e.target.closest('[data-hf]');
  if (f) { adsSt.filtro = f.dataset.hf; $$('#adsAbas button').forEach(x => x.classList.toggle('on', x === f)); return renderHistAds(); }
  const btnComissao = e.target.closest('[data-edit-comissao]');
  if (btnComissao) {
    const mes = btnComissao.dataset.editComissao;
    const atual = btnComissao.dataset.val;
    const resposta = prompt(`Informe a comissão de afiliado (R$) para o mês ${mes}:`, atual ? brl(Number(atual)).replace('R$', '').trim() : '');
    if (resposta === null) return;
    btnComissao.disabled = true;
    try {
      await api('/api/anuncios/comissao', { method: 'POST', body: { mes, comissao: resposta } });
      toast('Comissão atualizada com sucesso.');
      carregarAds();
    } catch (err) {
      toast(err.message, true);
      btnComissao.disabled = false;
    }
    return;
  }
  const b = e.target.closest('[data-ads]'); if (!b) return;
  const id = b.closest('[data-dec]').dataset.dec;
  const obs = prompt(b.dataset.ads === 'recusado' ? 'Motivo da recusa (opcional):' : 'Observação para o agente (opcional):', '');
  if (obs === null) return;
  b.disabled = true;
  try { await api('/api/anuncios/responder', { method: 'POST', body: { id, acao: b.dataset.ads, obs } }); toast('Resposta registrada. O agente executa na próxima leitura.'); carregarAds(); }
  catch (err) { toast(err.message, true); b.disabled = false; }
});
window.addEventListener('hashchange', ir);

// ---------- status
async function carregarStatus() {
  try { st.status = await api('/api/status'); } catch (e) { st.status = { erro: e.message }; }
  const s = st.status, c = $('#conn');
  const ig = (s.contas || []).filter(x => x.plataforma === 'instagram');
  let cls = 'dot', linha;
  if (!s.temChave) { cls += ' off'; linha = 'sem chave — vá em Ajustes'; }
  else if (s.erro) { cls += ' bad'; linha = s.erro; }
  else linha = ig.length ? ig.map(x => '@' + x.usuario).join(', ') : 'nenhum Instagram conectado';
  c.innerHTML = `<span class="${cls}"></span><div><b>Zernio</b><small>${esc(linha)}</small></div>`;
}

// ---------- posts
async function carregarPosts(forcar) {
  if (!st.status?.temChave) { st.posts = []; renderAprov(); return; }
  if (st.carregado && !forcar) return;
  const ini = new Date(); ini.setMonth(ini.getMonth() - 3);
  const fim = new Date(); fim.setMonth(fim.getMonth() + 6);
  try {
    const d = await api(`/api/posts?de=${ini.toISOString().slice(0, 10)}&ate=${fim.toISOString().slice(0, 10)}`);
    st.posts = d.posts; st.carregado = true;
  } catch (e) { toast(e.message, true); st.posts = []; }
  renderAprov();
}

function grupo(p) {
  if (p.estado === 'publishing') return 'scheduled';
  if (p.estado === 'partial') return 'failed';
  if (p.estado === 'cancelled') return 'recusado';
  return p.estado;
}

function midiaHtml(p) {
  if (!p.midias.length) return '<div class="vazio">sem mídia</div>';
  return p.midias.map(m => m.tipo === 'video'
    ? `<video src="${esc(m.url)}" controls preload="metadata" playsinline></video>`
    : `<img src="${esc(m.url)}" loading="lazy" alt="">`).join('');
}

function cardHtml(p) {
  const g = grupo(p);
  const tipo = p.plataformas.find(x => x.tipo)?.tipo || (p.midias.length > 1 ? 'carrossel' : p.midias[0]?.tipo === 'video' ? 'reel' : 'post');
  const link = p.plataformas.find(x => x.url)?.url;
  let acts = '';
  // espelho no TikTok: só post do Instagram; marcado por padrão, desmarcado em post de trabalho
  const soIg = !redesDe(p).includes('tiktok') && (!redesDe(p).length || redesDe(p).includes('instagram'));
  const marcaTt = g === 'scheduled' ? !!p.espelho : !p.tags.includes('trabalho');
  const ttBox = soIg ? `<label class="sub" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-tiktok ${marcaTt ? 'checked' : ''}> também no TikTok${p.espelho ? ' · ' + esc(quandoTxt(p.espelho.quando)) : ''}</label>` : '';
  if (g === 'pendente' || g === 'failed') {
    acts = `<label class="sub">Publicar em</label>
      <input type="datetime-local" data-quando value="${esc((p.quando && new Date(p.quando) > new Date() && paraInput(p.quando)) || sugestao())}">
      ${ttBox}
      <div class="row"><button class="btn good" data-act="aprovar" style="flex:1">✓ Aprovar e agendar</button><button class="btn bad" data-act="recusar">✕ Recusar</button></div>
      <div class="row"><button class="btn" data-act="editar" style="flex:1">Editar legenda</button><button class="btn" data-act="agora">Publicar agora</button></div>`;
  } else if (g === 'scheduled') {
    acts = `<div class="row"><input type="datetime-local" data-quando value="${esc(paraInput(p.quando))}" style="flex:1"><button class="btn" data-act="aprovar">Mudar horário</button></div>
      ${ttBox}
      <button class="btn bad" data-act="recusar">Cancelar agendamento (volta p/ recusados)</button>`;
  } else if (g === 'recusado') {
    acts = `<button class="btn" data-act="reabrir">Reabrir para aprovação</button>`;
  } else if (g === 'published' && link) {
    acts = `<a class="btn" href="${esc(link)}" target="_blank" rel="noopener" style="display:grid;place-items:center;text-decoration:none">Ver no ${esc(nomeRedes(p))} ↗</a>`;
  }
  const motivo = p.decisao?.acao === 'recusado' && p.decisao.motivo ? `<div class="motivo">Motivo: ${esc(p.decisao.motivo)}</div>` : '';
  return `<article class="card" data-id="${esc(p.id)}">
    <div class="strip">${midiaHtml(p)}</div>
    <div class="meta"><span class="pill ${esc(g)}">${NOMES_EST[g] || g}</span><span class="rede">${esc(nomeRedes(p))}</span><span>${esc(tipo)}${p.midias.length > 1 ? ' · ' + p.midias.length + ' slides' : ''}</span><span>· ${esc(quandoTxt(p.quando))}</span></div>
    ${p.titulo ? `<div class="cap"><b>${esc(p.titulo)}</b></div>` : ''}
    <div class="cap">${esc(p.legenda) || '<i style="color:var(--muted)">sem legenda</i>'}</div>
    ${motivo}
    ${acts ? `<div class="acts">${acts}</div>` : ''}
  </article>`;
}

// rede do post: posts sem plataforma (ou com outra) só aparecem em Geral
const NOMES_REDE = { instagram: 'Instagram', tiktok: 'TikTok' };
const redesDe = p => p.plataformas.map(x => x.plataforma);
const naRede = (p, r) => r === 'geral' || redesDe(p).includes(r);
const nomeRedes = p => redesDe(p).map(r => NOMES_REDE[r] || r).join(' + ') || 'sem rede';

function renderAprov() {
  const cont = { pendente: 0, scheduled: 0, recusado: 0, published: 0, failed: 0 };
  const pendRede = { geral: 0, instagram: 0, tiktok: 0 };
  st.posts.forEach(p => {
    const g = grupo(p);
    if (g === 'pendente') for (const r in pendRede) if (naRede(p, r)) pendRede[r]++;
    if (g in cont && naRede(p, st.rede)) cont[g]++;
  });
  $('#rGeral').textContent = pendRede.geral; $('#rIg').textContent = pendRede.instagram; $('#rTt').textContent = pendRede.tiktok;
  $('#cPend').textContent = cont.pendente; $('#cAg').textContent = cont.scheduled; $('#cRec').textContent = cont.recusado;
  $('#cPub').textContent = cont.published; $('#cErr').textContent = cont.failed;
  $('#nPend').textContent = pendRede.geral; $('#nPend').hidden = !pendRede.geral;
  const lista = $('#listaAprov');
  if (!st.status?.temChave) { lista.innerHTML = `<div class="empty">Conecte o Zernio em <a href="#ajustes">Ajustes</a> para ver as postagens.</div>`; return; }
  const ordenar = st.filtro === 'published' || st.filtro === 'recusado' ? (a, b) => new Date(b.quando || b.criadoEm) - new Date(a.quando || a.criadoEm) : (a, b) => new Date(a.quando || '2999') - new Date(b.quando || '2999');
  const itens = st.posts.filter(p => grupo(p) === st.filtro && naRede(p, st.rede)).sort(ordenar);
  lista.innerHTML = itens.length ? itens.map(cardHtml).join('') : `<div class="empty">${st.filtro === 'pendente' ? 'Nada esperando aprovação. 🎉' : 'Nada aqui.'}</div>`;
}

$('#abasRede').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  $$('#abasRede button').forEach(x => x.classList.toggle('on', x === b));
  st.rede = b.dataset.r; renderAprov();
});

$('#abasAprov').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  $$('#abasAprov button').forEach(x => x.classList.toggle('on', x === b));
  st.filtro = b.dataset.f; renderAprov();
});

async function acao(id, tipo, corpo, botao) {
  if (botao) botao.disabled = true;
  try {
    const r = await api(`/api/posts/${encodeURIComponent(id)}/${tipo}`, { method: 'POST', body: corpo });
    const tt = r && r.tiktok, ttTxt = !tt ? '' : {
      criado: ` TikTok agendado (${quandoTxt(tt.quando)}).`, atualizado: ` TikTok: ${quandoTxt(tt.quando)}.`, apagado: ' Espelho do TikTok apagado.',
      'sem-horario': ' TikTok: sem horário livre nesse dia.', 'ja-publicado': ' O TikTok já saiu.', erro: ' TikTok falhou: ' + tt.motivo,
    }[tt.status] || '';
    toast(({ aprovar: corpo?.agora ? 'Enviado para publicar agora.' : 'Aprovado e agendado.', recusar: 'Recusado.', reabrir: 'Voltou para os pendentes.', legenda: 'Legenda salva.' }[tipo]) + ttTxt, tt?.status === 'erro' || tt?.status === 'sem-horario');
    await carregarPosts(true); renderCal();
  } catch (e) { toast(e.message, true); }
  finally { if (botao) botao.disabled = false; }
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const card = b.closest('[data-id]'); const id = card.dataset.id;
  const p = st.posts.find(x => x.id === id);
  const q = $('[data-quando]', card)?.value;
  const ttEl = $('[data-tiktok]', card), tiktok = ttEl ? ttEl.checked : undefined;
  const t = b.dataset.act;
  if (t === 'aprovar') {
    if (!q) return toast('Escolha data e hora.', true);
    acao(id, 'aprovar', { quando: deInput(q), tiktok }, b);
  } else if (t === 'agora') {
    if (confirm(`Publicar este post no ${nomeRedes(p)} agora?`)) acao(id, 'aprovar', { agora: true, tiktok }, b);
  } else if (t === 'recusar') {
    const motivo = prompt('Motivo da recusa (opcional — fica registrado aqui):', '');
    if (motivo !== null) acao(id, 'recusar', { motivo }, b);
  } else if (t === 'reabrir') {
    acao(id, 'reabrir', {}, b);
  } else if (t === 'editar') {
    abrirModal(`<h2>Editar legenda</h2><textarea id="novaLeg" style="min-height:260px">${esc(p.legenda)}</textarea>
      <p class="sub"><span id="nChars">${p.legenda.length}</span>/2200</p>
      <div class="row"><button class="btn brand" id="salvaLeg">Salvar</button></div>`);
    $('#novaLeg').addEventListener('input', ev => $('#nChars').textContent = ev.target.value.length);
    $('#salvaLeg').onclick = async ev => { await acao(id, 'legenda', { legenda: $('#novaLeg').value }, ev.target); fecharModal(); };
  }
});

$$('[data-recarregar]').forEach(b => b.addEventListener('click', async () => {
  await carregarStatus(); await carregarPosts(true); renderCal(); if (!$('[data-sec=biblioteca]').hidden) carregarBib(true);
}));

// ---------- calendário
function renderCal() {
  const m = st.mes, ano = m.getFullYear(), mes = m.getMonth();
  $('#calTitulo').textContent = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(m).replace(/^./, c => c.toUpperCase());
  const porDia = {};
  const { hoje, pubAntigos, atrasados } = passados();
  st.posts.forEach(p => { if (p.quando && !pubAntigos.includes(p) && !atrasados.includes(p)) (porDia[chaveDia(p.quando)] ||= []).push(p); });
  const primeiro = new Date(ano, mes, 1), inicio = new Date(primeiro); inicio.setDate(1 - primeiro.getDay());
  let h = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(d => `<div class="dow">${d}</div>`).join('');
  const semanas = Math.ceil((primeiro.getDay() + new Date(ano, mes + 1, 0).getDate()) / 7);
  for (let i = 0; i < semanas * 7; i++) {
    const d = new Date(inicio); d.setDate(inicio.getDate() + i);
    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const evs = (porDia[k] || []).sort((a, b) => new Date(a.quando) - new Date(b.quando));
    h += `<div class="dia${d.getMonth() !== mes ? ' fora' : ''}${k === hoje ? ' hoje' : ''}"><span class="num">${d.getDate()}</span>
      ${evs.map(p => { const img = p.midias.find(x => x.tipo !== 'video'); return `<div class="ev ${esc(grupo(p))}" data-ver="${esc(p.id)}" title="${esc(NOMES_EST[grupo(p)] + ' · ' + p.legenda.slice(0, 120))}">${img ? `<img src="${esc(img.url)}" alt="">` : ''}<span>${fmt(p.quando, { hour: '2-digit', minute: '2-digit' })} ${esc((p.titulo || p.legenda).slice(0, 40))}</span></div>`; }).join('')}</div>`;
  }
  $('#cal').innerHTML = st.status?.temChave ? h : `<div class="empty" style="background:var(--surface)">Conecte o Zernio em <a href="#ajustes">Ajustes</a>.</div>`;
  const semData = st.posts.filter(p => !p.quando && grupo(p) === 'pendente');
  let box = $('#semData'); if (!box) { box = document.createElement('div'); box.id = 'semData'; box.className = 'sem-data'; $('#cal').after(box); }
  box.innerHTML = (semData.length ? `<h3>Pendentes sem data (${semData.length})</h3><p class="sub">Defina o horário na aba Aprovação.</p>` : '')
    + (pubAntigos.length ? `<p class="sub">${pubAntigos.length} publicado${pubAntigos.length > 1 ? 's' : ''} de dias anteriores fora do calendário — veja em <a href="#aprovacao" data-ver-pub>Aprovação › Publicados</a>.</p>` : '')
    + (atrasados.length ? `<p class="sub">${atrasados.length} post${atrasados.length > 1 ? 's' : ''} de data passada sem publicar — ${atrasados.length > 1 ? 'estão' : 'está'} em <a href="#prontos">Prontos</a>.</p>` : '');
  renderAtrasados();
}

// posts de dias anteriores (fuso de SP): publicados saem do calendário (seguem em Aprovação › Publicados);
// os que não saíram (pendente, agendado vencido, erro) vão para Prontos. Recusados/cancelados ficam como estão.
function passados() {
  const hoje = chaveDia(new Date().toISOString());
  const antes = st.posts.filter(p => p.quando && chaveDia(p.quando) < hoje);
  return { hoje,
    pubAntigos: antes.filter(p => p.estado === 'published' || p.estado === 'partial'),
    atrasados: antes.filter(p => ['pendente', 'scheduled', 'publishing', 'failed'].includes(p.estado)) };
}
function renderAtrasados() {
  const { atrasados } = passados();
  let box = $('#prontosAtrasados'); if (!box) { box = document.createElement('div'); box.id = 'prontosAtrasados'; $('#listaProntos').after(box); }
  box.innerHTML = atrasados.length ? `<h3 style="margin-top:22px">Data passada, não publicados (${atrasados.length})</h3><p class="sub">Estão no Zernio mas a data já passou. Escolha uma nova data e aprove.</p>
    <div class="cards">${atrasados.sort((a, b) => new Date(a.quando) - new Date(b.quando)).map(cardHtml).join('')}</div>` : '';
  contarProntos();
}
function contarProntos() {
  const n = (st.prontos ? st.prontos.length : 0) + passados().atrasados.length;
  $('#nProntos').textContent = n; $('#nProntos').hidden = !n;
}
document.addEventListener('click', e => {
  if (!e.target.closest('[data-ver-pub]')) return;
  setTimeout(() => $('#abasAprov [data-f=published]').click(), 0);
});
$('#cal').addEventListener('click', e => {
  const ev = e.target.closest('[data-ver]'); if (!ev) return;
  const p = st.posts.find(x => x.id === ev.dataset.ver);
  abrirModal(`<div style="max-width:420px;margin:auto">${cardHtml(p)}</div>`);
});
$('#calAnt').onclick = () => { st.mes = new Date(st.mes.getFullYear(), st.mes.getMonth() - 1, 1); renderCal(); };
$('#calProx').onclick = () => { st.mes = new Date(st.mes.getFullYear(), st.mes.getMonth() + 1, 1); renderCal(); };
$('#calHoje').onclick = () => { st.mes = new Date(); renderCal(); };

// ---------- biblioteca
async function carregarBib(forcar) {
  if (st.bib.length && !forcar) return renderBib();
  try { st.bib = (await api('/api/biblioteca')).itens; } catch (e) { toast(e.message, true); }
  renderBib();
}
function renderBib() {
  const q = $('#busca').value.trim().toLowerCase();
  const itens = st.bib.filter(i => (st.filtroBib === 'todos' || i.tipo === st.filtroBib || (st.filtroBib === 'pdf' && i.pdfs?.length)) && (!q || i.nome.toLowerCase().includes(q)));
  $('#listaBib').innerHTML = itens.length ? itens.map((i, n) => {
    const capa = i.tipo === 'projeto' ? i.versoes[0]?.imagens[0] : i.tipo === 'imagem' ? i.caminho : null;
    const icone = i.tipo === 'pdf' || (i.tipo === 'projeto' && !capa && i.pdfs.length) ? 'PDF' : i.tipo === 'texto' ? 'TXT' : '—';
    const det = i.tipo === 'projeto' ? [i.versoes.length && `${i.versoes.length} versão(ões)`, i.pdfs.length && `${i.pdfs.length} PDF`].filter(Boolean).join(' · ') : i.tipo.toUpperCase();
    return `<div class="item" data-bib="${st.bib.indexOf(i)}"><div class="thumb">${capa ? `<img src="${arq(capa)}" loading="lazy" alt="">` : `<span class="doc ${icone.toLowerCase()}"><b>${icone}</b></span>`}</div>
      <div class="info"><b>${esc(i.nome)}</b>${i.sync ? (i.sync.erro ? `<small class="sync erro">⚠︎ ${esc(i.sync.erro)}</small>` : i.sync.producao ? '<small class="sync">Em produção</small>' : i.sync.pronto ? '<small class="sync">Pronto, sem data</small>' : i.sync.zernioId ? '<small class="sync ok">✓ Na aprovação</small>' : '<small class="sync">Enviando para aprovação…</small>') : ''}<small>${esc(i.origem)} · ${det} · ${new Date(i.modificado).toLocaleDateString('pt-BR')}</small></div></div>`;
  }).join('') : `<div class="empty">Nada encontrado nas pastas da biblioteca.</div>`;
}
$('#busca').addEventListener('input', renderBib);
$('#abasBib').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  $$('#abasBib button').forEach(x => x.classList.toggle('on', x === b)); st.filtroBib = b.dataset.b; renderBib();
});
$('#listaBib').addEventListener('click', e => {
  const el = e.target.closest('[data-bib]'); if (!el) return;
  abrirItem(st.bib[+el.dataset.bib]);
});

async function textoDe(p) { try { return await (await fetch(arq(p))).text(); } catch { return ''; } }

async function abrirItem(i) {
  if (i.tipo === 'pdf') return abrirModal(`<h2>${esc(i.nome)}</h2><iframe class="pdfview" src="${arq(i.caminho)}"></iframe><p><a class="btn" href="${arq(i.caminho)}" target="_blank">Abrir em nova aba ↗</a></p>`);
  if (i.tipo === 'texto') return abrirModal(`<h2>${esc(i.nome)}</h2><pre class="txt">${esc(await textoDe(i.caminho))}</pre>`);
  if (i.tipo === 'imagem') return abrirModal(`<h2>${esc(i.nome)}</h2><img src="${arq(i.caminho)}" style="max-width:100%;border-radius:10px">`);
  // projeto (carrossel)
  let legendaArq = i.textos.find(t => /legenda|caption/i.test(t)) || null;
  const legenda = legendaArq ? await textoDe(legendaArq) : '';
  const versoesSel = i.versoes.map((v, n) => `<option value="${n}">${esc(v.nome)} (${v.imagens.length})</option>`).join('');
  abrirModal(`<h2>${esc(i.nome)}</h2><p class="sub">${esc(i.caminho)}</p>
    ${i.versoes.length ? `<div class="row" style="margin-top:10px"><label>Versão</label><select id="ver">${versoesSel}</select><span class="sub">Marque os slides na ordem do carrossel.</span></div><div class="grade" id="grade"></div>` : ''}
    ${i.pdfs.map(p => `<h3>${esc(p.split(/[\\/]/).pop())}</h3><iframe class="pdfview" src="${arq(p)}"></iframe>`).join('')}
    ${i.textos.filter(t => t !== legendaArq).map(t => `<p><a href="${arq(t)}" target="_blank">${esc(t.split(/[\\/]/).pop())}</a></p>`).join('')}
    ${i.versoes.length ? `<div class="envio"><h3>Mandar para aprovação</h3>
      ${st.status?.temChave ? '' : '<div class="aviso">Conecte o Zernio em Ajustes para enviar.</div>'}
      <p class="sub">Cria um rascunho no Zernio com os slides marcados. Ele aparece em Aprovação — nada é publicado sem você aprovar.</p>
      <textarea id="envLeg" placeholder="Legenda">${esc(legenda)}</textarea>
      <div class="row"><label>Sugestão de data</label><input type="datetime-local" id="envQuando" value="${sugestao()}"><button class="btn brand" id="envBtn" ${st.status?.temChave ? '' : 'disabled'}>Enviar para aprovação</button></div></div>` : ''}`);
  if (!i.versoes.length) return;
  const desenhar = () => {
    const v = i.versoes[+$('#ver').value];
    $('#grade').innerHTML = v.imagens.map((f, n) => `<label><input type="checkbox" value="${esc(f)}" checked><img src="${arq(f)}" loading="lazy" alt=""><span class="ord">${n + 1}</span></label>`).join('');
  };
  $('#ver').onchange = desenhar; desenhar();
  $('#envBtn').onclick = async ev => {
    const arquivos = $$('#grade input:checked').map(x => x.value);
    if (!arquivos.length) return toast('Marque pelo menos um slide.', true);
    ev.target.disabled = true; ev.target.textContent = 'Enviando…';
    try {
      await api('/api/biblioteca/enviar', { method: 'POST', body: { arquivos, legenda: $('#envLeg').value, quando: deInput($('#envQuando').value) } });
      toast('Rascunho criado — está em Aprovação.'); fecharModal(); await carregarPosts(true); location.hash = '#aprovacao';
    } catch (e) { toast(e.message, true); ev.target.disabled = false; ev.target.textContent = 'Enviar para aprovação'; }
  };
}

// ---------- ajustes
function renderAjustes() {
  const s = st.status || {};
  $('#chave').placeholder = s.temChave ? '•••••••• (já configurada — cole outra para trocar)' : 'cole a chave aqui';
  $('#horario').value = s.horarioPadrao || '19:00';
  $('#contasInfo').textContent = s.erro ? 'Erro: ' + s.erro : s.contas ? 'Contas conectadas: ' + (s.contas.map(c => `${c.plataforma} @${c.usuario}`).join(', ') || 'nenhuma') : '';
  $('#pastas').innerHTML = (s.pastas || []).map((p, n) => `<div class="pasta"><b>${esc(p.nome)}</b><code>${esc(p.caminho)}</code>${p.existe ? '' : '<span class="pill failed">não existe</span>'}<button class="ghost" data-rm="${n}">remover</button></div>`).join('');
}
async function salvarConfig(corpo, msg) {
  try { await api('/api/config', { method: 'POST', body: corpo }); toast(msg); await carregarStatus(); renderAjustes(); st.carregado = false; st.bib = []; await carregarPosts(true); }
  catch (e) { toast(e.message, true); }
}
$('#salvarChave').onclick = () => { const v = $('#chave').value.trim(); if (!v) return; $('#chave').value = ''; salvarConfig({ zernioKey: v }, 'Chave salva.'); };
$('#salvarHorario').onclick = () => salvarConfig({ horarioPadrao: $('#horario').value }, 'Horário salvo.');
$('#addPasta').onclick = () => {
  const nome = $('#novaNome').value.trim(), caminho = $('#novaCaminho').value.trim();
  if (!nome || !caminho) return toast('Preencha nome e caminho.', true);
  salvarConfig({ pastas: [...st.status.pastas.map(({ nome, caminho }) => ({ nome, caminho })), { nome, caminho }] }, 'Pasta adicionada.');
  $('#novaNome').value = $('#novaCaminho').value = '';
};
$('#pastas').addEventListener('click', e => {
  const b = e.target.closest('[data-rm]'); if (!b) return;
  const pastas = st.status.pastas.map(({ nome, caminho }) => ({ nome, caminho })); pastas.splice(+b.dataset.rm, 1);
  salvarConfig({ pastas }, 'Pasta removida.');
});
$('#encerrar').onclick = async () => { if (confirm('Encerrar o servidor do Gestor de Posts?')) { await api('/api/encerrar', { method: 'POST' }).catch(() => {}); document.body.innerHTML = '<p style="padding:40px">Servidor encerrado. Use "Iniciar Gestor de Posts" para abrir de novo.</p>'; } };

// ---------- modal / tema
function abrirModal(html) { $('#modalCorpo').innerHTML = html; $('#modal').hidden = false; }
function fecharModal() { $('#modal').hidden = true; $('#modalCorpo').innerHTML = ''; }
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' || e.target.closest('[data-fechar]')) fecharModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharModal(); });
function tema(t) { document.documentElement.dataset.theme = t; temaSalvo = t; try { localStorage.setItem('aparencia', t); } catch {} }
const temaSistema = () => matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
let temaSalvo = null; try { temaSalvo = localStorage.getItem('aparencia'); } catch {}
document.documentElement.dataset.theme = temaSalvo || temaSistema();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!temaSalvo) document.documentElement.dataset.theme = temaSistema(); });
$('#tema').onclick = () => tema(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');

// ---------- início
(async () => {
  carregarProducao(); setInterval(carregarProducao, 60e3);
  await carregarStatus(); ir(); carregarAds(); carregarProntos(); await carregarPosts(); renderCal(); renderQuadro();
  setInterval(() => carregarPosts(true).then(renderCal), 5 * 60e3);
})();
