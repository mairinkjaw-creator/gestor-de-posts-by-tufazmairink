"""Atualiza dados/anuncios.json com os números da Meta Ads.

Uso: python scripts/anuncios-meta.py [extra.json]
- Token e conta vêm do env do agente (META_TOKEN, META_AD_ACCOUNT_ID); nada é gravado aqui.
- extra.json (opcional) traz campos escritos pelo agente: resumo, nota (1 linha para o histórico), decisoes (novas),
  acoes [{texto, decisaoId?}] (o que foi executado nesta execução), campanha, tetoMes, cplMax, vereditos {nome: texto},
  mensal (ajustes ou dados mensais adicionais).
- Cada execução grava uma leitura em "historico". Decisões e ações nunca são apagadas.
- Consolida as duas contas de anúncio:
    * META_CONTA_GERENCIADOR: Gerenciador (leads, seguidores)
    * META_CONTA_TURBINAR: Turbinar do Instagram
"""
import json, os, sys, urllib.parse, urllib.request
from datetime import datetime, timezone

DADOS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'dados')
ARQ = os.path.join(DADOS, 'anuncios.json')
API = 'https://graph.facebook.com/v21.0/'

CONTA_GERENCIADOR = os.environ.get('META_CONTA_GERENCIADOR', '')  # act_XXXX
CONTA_TURBINAR = os.environ.get('META_CONTA_TURBINAR', '')        # act_XXXX
IG_PROFILE_ID = os.environ.get('META_IG_PROFILE_ID', '')
if not (CONTA_GERENCIADOR and CONTA_TURBINAR and IG_PROFILE_ID):
    sys.exit('Defina META_CONTA_GERENCIADOR, META_CONTA_TURBINAR e META_IG_PROFILE_ID (veja .env.example).')


def get(caminho, **q):
    q['access_token'] = os.environ['META_TOKEN']
    with urllib.request.urlopen(API + caminho + '?' + urllib.parse.urlencode(q), timeout=30) as r:
        return json.load(r)


def leads(row):
    return int(next((a['value'] for a in row.get('actions', []) if a['action_type'] == 'lead'), 0))


def carregar_mensal(antigo, agora_iso):
    hoje = agora_iso[:10]
    time_range = json.dumps({'since': '2026-10-01', 'until': hoje})

    # Gasto e leads da conta do Gerenciador (1751)
    mensal_1751 = {}
    try:
        r1751 = get(CONTA_GERENCIADOR + '/insights', time_increment='monthly', time_range=time_range, fields='spend,actions')
        for row in r1751.get('data', []):
            m = row['date_start'][:7]
            mensal_1751[m] = {'gasto': float(row.get('spend', 0)), 'leads': leads(row)}
    except Exception as e:
        print(f"aviso mensal 1751: {e}", file=sys.stderr)

    # Gasto da conta de turbinar do Instagram (749)
    mensal_749 = {}
    try:
        r749 = get(CONTA_TURBINAR + '/insights', time_increment='monthly', time_range=time_range, fields='spend')
        for row in r749.get('data', []):
            m = row['date_start'][:7]
            mensal_749[m] = {'gasto': float(row.get('spend', 0))}
    except Exception as e:
        print(f"aviso mensal 749: {e}", file=sys.stderr)

    # Seguidores do Instagram
    seguidores = None
    try:
        ig_data = get(IG_PROFILE_ID, fields='followers_count')
        seguidores = ig_data.get('followers_count')
    except Exception as e:
        print(f"aviso ig seguidores: {e}", file=sys.stderr)

    existentes = {m['mes']: m for m in antigo.get('mensal', [])}
    todos_meses = sorted(set(list(existentes.keys()) + list(mensal_1751.keys()) + list(mensal_749.keys())), reverse=True)

    resultado = []
    for m in todos_meses:
        ex = existentes.get(m, {})
        g1751 = mensal_1751.get(m, {}).get('gasto', ex.get('gasto1751', 0.0))
        g749 = mensal_749.get(m, {}).get('gasto', ex.get('gasto749', 0.0))
        tot = round(g1751 + g749, 2)
        lds = mensal_1751.get(m, {}).get('leads', ex.get('leads', 0))
        membros = ex.get('membros')
        custo_membro = round(tot / membros, 2) if membros and membros > 0 else ex.get('custoPorMembro')
        cpl = round(g1751 / lds, 2) if lds and lds > 0 else None
        comissao = ex.get('comissao')
        roas = round(comissao / tot, 2) if comissao is not None and tot > 0 else None
        saldo = round(comissao - tot, 2) if comissao is not None else None

        item = {
            'mes': m,
            'rotulo': ex.get('rotulo', m),
            'gasto1751': round(g1751, 2),
            'gasto749': round(g749, 2),
            'total': tot,
            'membros': membros,
            'custoPorMembro': custo_membro,
            'membrosDetalhe': ex.get('membrosDetalhe'),
            'leads': lds,
            'cpl': cpl,
            'seguidores': seguidores if m == hoje[:7] else ex.get('seguidores'),
            'comissao': comissao,
            'comissaoOrigem': ex.get('comissaoOrigem'),
            'roas': roas,
            'saldo': saldo
        }
        resultado.append(item)
    return resultado


def main():
    conta = os.environ.get('META_AD_ACCOUNT_ID', CONTA_GERENCIADOR)
    conta = conta if conta.startswith('act_') else 'act_' + conta
    antigo = json.load(open(ARQ, encoding='utf-8')) if os.path.exists(ARQ) else {}
    extra = json.load(open(sys.argv[1], encoding='utf-8-sig')) if len(sys.argv) > 1 else {}
    k_ant = antigo.get('kpis', {})
    teto = extra.get('tetoMes', k_ant.get('tetoMes'))
    cpl_max = extra.get('cplMax', k_ant.get('cplMax'))

    status = {a['id']: a['effective_status'] for a in get(conta + '/ads', fields='effective_status', limit=200)['data']}
    linhas = get(conta + '/insights', level='ad', date_preset='this_month', limit=200,
                 fields='ad_id,ad_name,campaign_name,spend,inline_link_click_ctr,actions')['data']
    hoje = {r['ad_id']: float(r['spend']) for r in get(conta + '/insights', level='ad', date_preset='last_3d', limit=200, fields='ad_id,spend')['data']}
    vered = {**{a['nome']: a.get('veredito') for a in antigo.get('anuncios', [])}, **extra.get('vereditos', {})}

    anuncios = []
    for r in linhas:
        g, l = float(r['spend']), leads(r)
        nome = r['ad_name'] + (' · Black' if 'BLACK' in r.get('campaign_name', '') else '')  # mesmo criativo nas 2 campanhas
        st = status.get(r['ad_id'], '')
        anuncios.append({'nome': nome, 'id': r['ad_id'], 'status': {'ACTIVE': 'no ar', 'PAUSED': 'pausado', 'CAMPAIGN_PAUSED': 'pausado', 'ADSET_PAUSED': 'pausado'}.get(st, st.lower()),
                         'gasto': round(g, 2), 'leads': l, 'cpl': round(g / l, 2) if l else None,
                         'ctr': float(r.get('inline_link_click_ctr') or 0), 'veredito': vered.get(nome)})
    anuncios.sort(key=lambda a: (a['cpl'] is None, a['cpl'] or 0))

    gasto = sum(a['gasto'] for a in anuncios)
    total_leads = sum(a['leads'] for a in anuncios)
    conta_info = get(conta, fields='funding_source_details')
    # shortcut: o saldo pré-pago só vem como texto ("Saldo disponível (R$160,10 BRL)"); trocar se a Meta expor o número.
    txt = conta_info.get('funding_source_details', {}).get('display_string', '')
    saldo = None
    if 'R$' in txt:
        saldo = float(txt.split('R$')[1].split()[0].replace('.', '').replace(',', '.'))
    ritmo = sum(hoje.values()) / 3 if hoje else 0
    agora = datetime.now(timezone.utc).isoformat()
    kpis = {'gastoMes': round(gasto, 2), 'tetoMes': teto, 'leads': total_leads,
            'cpl': round(gasto / total_leads, 2) if total_leads else None, 'cplMax': cpl_max,
            'saldo': saldo, 'diasSaldo': int(saldo // ritmo) if saldo is not None and ritmo else None}

    # Decisões nunca somem: as novas entram/atualizam pelo id; as executadas ganham "executada".
    decisoes = {d['id']: d for d in antigo.get('decisoes', [])}
    for d in extra.get('decisoes', []):
        decisoes[d['id']] = {**decisoes.get(d['id'], {}), **d, 'criadaEm': decisoes.get(d['id'], {}).get('criadaEm', agora)}
    acoes = list(antigo.get('acoes', []))
    for a in extra.get('acoes', []):  # {texto, decisaoId?}
        acoes.append({'em': agora, **a})
        if a.get('decisaoId') in decisoes:
            decisoes[a['decisaoId']]['executada'] = {'em': agora, 'texto': a['texto']}
    historico = antigo.get('historico', []) + [{'em': agora, **{k: kpis[k] for k in ('gastoMes', 'leads', 'cpl', 'saldo')},
                                                 'nota': extra.get('nota', '')}]

    mensal = carregar_mensal(antigo, agora)
    if 'mensal' in extra:
        mensal_map = {m['mes']: m for m in mensal}
        for item in extra['mensal']:
            m = item['mes']
            mensal_map[m] = {**mensal_map.get(m, {}), **item}
        mensal = list(mensal_map.values())
        mensal.sort(key=lambda x: x['mes'], reverse=True)

    dados = {
        **antigo,
        **{c: extra[c] for c in ('resumo', 'campanha') if c in extra},
        'atualizadoEm': agora,
        'kpis': kpis,
        'anuncios': anuncios,
        'decisoes': list(decisoes.values()),
        'acoes': acoes[-300:],
        'historico': historico[-120:],  # ~4 meses de leitura diária
        'mensal': mensal
    }
    os.makedirs(DADOS, exist_ok=True)
    with open(ARQ, 'w', encoding='utf-8') as f:
        json.dump(dados, f, ensure_ascii=False, indent=2)
    print(f'ok: {len(anuncios)} anúncios, gasto R$ {gasto:.2f}, {total_leads} leads, saldo {saldo}')


if __name__ == '__main__':
    main()
