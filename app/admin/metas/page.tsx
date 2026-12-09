'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { brl } from '@/lib/cotacao'
import { carregarCadastros, type DadosCadastro } from '@/lib/metas/cadastros'
import { baixarXlsx } from '@/lib/metas/excel'
import { abasPainel } from '@/lib/metas/painelExcel'
import { baixarArquivo, elementoParaPdf } from '@/lib/pdf'
import { faixaAtingimento, montarPainel, type Faixa, type LinhaMeta, type ValorMensal } from '@/lib/metas/painel'
import { buscarTodas, competenciaBR, MESES_CURTOS, MODALIDADE_ROTULO, vendaCompleta, vendaDoBanco, type VendaCompleta, type VendaRow } from '@/lib/metas/vendas'
import { dataBR } from '@/lib/csv'
import Tabela from '@/app/components/Tabela'
import { Kpi, pct } from './Comum'
import { EvolucaoMensal, ToneladasMes } from './GraficosMetas'
import CurvaAbcClientes from './CurvaAbcClientes'
import { curvaAbc } from '@/lib/metas/curvaAbc'

type Visao = 'ano' | 'ciclo' | 'ciclo1'
type EmPedido = { id: string; numero: string; cliente: string; valor: number; unidade_id: number | null; consultor_id: string | null }

// Status reservados (dataviz/palette.md): sempre com rótulo, nunca só a cor
const FAIXA: Record<Faixa, { cor: string; fundo: string; texto: string; rotulo: string }> = {
  vermelho: { cor: '#d03b3b', fundo: '#fbeaea', texto: '#9a2525', rotulo: 'Abaixo' },
  amarelo: { cor: '#fab219', fundo: '#fff4dc', texto: '#7a5200', rotulo: 'Atenção' },
  verde: { cor: '#0ca30c', fundo: '#e5f5e5', texto: '#006300', rotulo: 'Atingida' },
}

const TIPO_ROTULO: Record<string, string> = { DIF: 'Diferenciado', CONV: 'Convencional' }

const hojeSP = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })
const mm = (n: number) => String(n).padStart(2, '0')

export default function PainelMetasPage() {
  const supabase = createClient()
  const anoAtual = Number(hojeSP().slice(0, 4))
  const [dados, setDados] = useState<DadosCadastro | null>(null)
  // Período no padrão das outras telas (De/Até, AAAA-MM). Metas são anuais: os dois ficam no mesmo ano.
  const [de, setDe] = useState(`${anoAtual}-01`)
  const [ate, setAte] = useState(hojeSP().slice(0, 7))
  const ano = Number(ate.slice(0, 4))
  const mesRef = Number(ate.slice(5, 7))
  const mesDe = Math.min(Number(de.slice(5, 7)), mesRef)
  const [unidade, setUnidade] = useState('')
  const [grupo, setGrupo] = useState('')
  const [consultor, setConsultor] = useState('')
  const [buscaCliente, setBuscaCliente] = useState('')
  const [porCliente, setPorCliente] = useState(false)
  const [visao, setVisao] = useState<Visao>('ano')
  const [porUnidade, setPorUnidade] = useState(false)

  const [metas, setMetas] = useState<ValorMensal[]>([])
  const [anterior, setAnterior] = useState<ValorMensal[]>([])
  const [vendas, setVendas] = useState<VendaCompleta[]>([])
  const [aCompletar, setACompletar] = useState<VendaRow[]>([])
  const [pedidos, setPedidos] = useState<EmPedido[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [exportando, setExportando] = useState<'' | 'pdf' | 'excel'>('')
  const conteudoRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    carregarCadastros(supabase).then(setDados).catch(() => setErro('Não foi possível carregar os cadastros.'))
  }, [])

  useEffect(() => {
    let vivo = true
    const num = (xs: Record<string, unknown>[] | null) => (xs ?? []).map(x => ({ unidade_id: Number(x.unidade_id), grupo_id: Number(x.grupo_id), mes: Number(x.mes), valor: Number(x.valor) }))
    const vendasDoAno = (a: number) => buscarTodas<Record<string, unknown>>((de, ate) =>
      supabase.from('vendas').select('*').eq('cancelada', false).gte('competencia', `${a}-01-01`).lte('competencia', `${a}-12-01`).order('id').range(de, ate))
    Promise.all([
      supabase.from('metas').select('unidade_id, grupo_id, mes, valor').eq('ano', ano),
      supabase.from('realizado_historico').select('unidade_id, grupo_id, mes, valor').eq('ano', ano - 1),
      vendasDoAno(ano),
      // "Em pedido": pedido fechado (cotação efetivada) ainda não faturado e sem venda vinculada.
      // TODO(cliente): confirmar se é essa a regra de "pedido fechado".
      supabase.from('cotacoes').select('id, numero, cliente_nome, criado_por, pedido_status, itens:cotacao_itens(quantidade, preco_cliente)')
        .eq('status', 'efetivada').in('pedido_status', ['aguardando', 'parcial']),
      supabase.from('vendas').select('cotacao_id').not('cotacao_id', 'is', null),
    ]).then(async ([m, h, v, c, vinculadas]) => {
      if (!vivo) return
      if (m.error || h.error) { setErro('Não foi possível carregar as metas.'); return }
      setMetas(num(m.data))
      // Ano anterior: totais importados; sem eles, as vendas lançadas daquele ano
      if (h.data?.length) setAnterior(num(h.data))
      else {
        const va = (await vendasDoAno(ano - 1)).map(vendaDoBanco).filter(vendaCompleta)
        if (vivo) setAnterior(va.map(x => ({ unidade_id: x.unidade_id, grupo_id: x.grupo_id, mes: Number(x.competencia.slice(5, 7)), valor: x.faturamento })))
      }
      // Venda sem consultor/grupo/modalidade/D/C (veio do ERP) só conta depois de completada
      const todas = v.map(vendaDoBanco)
      setVendas(todas.filter(vendaCompleta))
      setACompletar(todas.filter(x => !vendaCompleta(x)))
      const usadas = new Set((vinculadas.data ?? []).map(x => x.cotacao_id as string))
      setPedidos((c.data ?? []).filter(p => !usadas.has(p.id)).map(p => ({
        id: p.id, numero: p.numero, cliente: p.cliente_nome ?? '',
        valor: ((p.itens ?? []) as { quantidade: number; preco_cliente: number }[]).reduce((s, i) => s + Number(i.quantidade) * Number(i.preco_cliente), 0),
        unidade_id: null, consultor_id: p.criado_por as string,
      })))
      setErro('')
    }).catch(() => vivo && setErro('Não foi possível carregar o painel.')).finally(() => vivo && setCarregando(false))
    return () => { vivo = false }
  }, [ano])

  const painel = useMemo(() => dados && montarPainel({
    filtro: { ano, mes_ref: mesRef, mes_de: mesDe, unidade: unidade ? Number(unidade) : undefined, consultor: consultor || undefined, grupo: grupo ? Number(grupo) : undefined },
    metas, vendas, anterior,
    grupos: dados.grupos.map(g => ({ id: g.id, nome: g.nome })),
    unidades: dados.unidades.map(u => ({ id: u.id, nome: `${u.codigo} · ${u.nome}` })),
    consultores: dados.consultores.map(c => ({ id: c.id, nome: c.nome, unidade_id: c.unidade_id })),
  }), [dados, ano, mesRef, mesDe, unidade, consultor, grupo, metas, vendas, anterior])

  // Vendas do período com os mesmos filtros do painel (curva ABC e lista por cliente)
  const vendasFiltro = useMemo(() => vendas.filter(v => {
    const m = Number(v.competencia.slice(5, 7))
    return m >= mesDe && m <= mesRef
      && (!unidade || v.unidade_id === Number(unidade))
      && (!consultor || v.consultor_id === consultor)
      && (!grupo || v.grupo_id === Number(grupo))
  }), [vendas, mesDe, mesRef, unidade, consultor, grupo])
  const curva = useMemo(() => curvaAbc(vendasFiltro), [vendasFiltro])
  const vendasPeriodo = useMemo(() => {
    const termo = buscaCliente.trim().toLocaleLowerCase('pt-BR')
    return termo ? vendasFiltro.filter(v => v.cliente.toLocaleLowerCase('pt-BR').includes(termo)) : vendasFiltro
  }, [vendasFiltro, buscaCliente])
  const nomeGrupo = (id: number | null) => (id == null ? 'Sem grupo' : dados?.grupos.find(g => g.id === id)?.nome ?? '—')
  const nomeConsultor = (id: string) => dados?.consultores.find(c => c.id === id)?.nome ?? '—'
  const resumoClientes = useMemo(() => {
    const m = new Map<string, { cliente: string; qtd: number; total: number; consultores: Set<string>; ultima: string }>()
    for (const v of vendasPeriodo) {
      const k = v.cliente.trim().toUpperCase()
      const r = m.get(k) ?? { cliente: v.cliente, qtd: 0, total: 0, consultores: new Set<string>(), ultima: '' }
      r.qtd++
      r.total += v.faturamento
      r.consultores.add(v.consultor_id)
      if (v.data > r.ultima) r.ultima = v.data
      m.set(k, r)
    }
    return [...m.values()].sort((a, b) => b.total - a.total)
  }, [vendasPeriodo])

  // Pedido em aberto → consultor (pelo usuário que criou a cotação) → unidade
  const emPedido = useMemo(() => {
    if (!dados) return { valor: 0, qtd: 0 }
    const lista = pedidos.filter(p => {
      const c = dados.consultores.find(x => x.profile_id === p.consultor_id)
      return (!unidade || c?.unidade_id === Number(unidade)) && (!consultor || c?.id === consultor)
    })
    return { valor: lista.reduce((s, p) => s + p.valor, 0), qtd: lista.length }
  }, [pedidos, dados, unidade, consultor])

  const lim = dados?.config
  const faixa = (p: number | null) => faixaAtingimento(p, lim?.limite_amarelo, lim?.limite_verde)
  const mesNome = MESES_CURTOS[mesRef - 1]
  const deNome = MESES_CURTOS[mesDe - 1]
  const mesSeguinte = MESES_CURTOS[Math.min(12, mesRef + 1) - 1]
  const desdeJan = mesDe === 1
  const umMes = mesDe === mesRef
  const periodo = umMes ? mesNome : `${deNome}–${mesNome}`

  // Mudou o ano de um lado: o outro acompanha; De nunca passa do Até
  function mudarPeriodo(novoDe: string, novoAte: string) {
    if (!novoDe || !novoAte) return
    if (novoAte.slice(0, 4) !== ate.slice(0, 4)) { setCarregando(true); novoDe = `${novoAte.slice(0, 4)}-${novoDe.slice(5, 7)}` }
    else if (novoDe.slice(0, 4) !== de.slice(0, 4)) { setCarregando(true); novoAte = `${novoDe.slice(0, 4)}-${novoAte.slice(5, 7)}` }
    if (novoDe > novoAte) { if (novoDe !== de) novoAte = novoDe; else novoDe = novoAte }
    // Mês/período que não começa em janeiro: a tabela abre na meta do período
    if (!novoDe.endsWith('-01') && visao === 'ano') setVisao('ciclo')
    setDe(novoDe)
    setAte(novoAte)
  }
  function verMes(m: number) { mudarPeriodo(`${ano}-${mm(m)}`, `${ano}-${mm(m)}`) }


  const sufixo = `${ano}-${mm(mesDe)}${umMes ? '' : `-a-${mm(mesRef)}`}`
  async function exportarPdf() {
    if (!conteudoRef.current) return
    setExportando('pdf')
    try { baixarArquivo(await elementoParaPdf(conteudoRef.current, `painel-metas-${sufixo}.pdf`)) } finally { setExportando('') }
  }
  async function exportarExcel() {
    if (!painel) return
    setExportando('excel')
    try {
      await baixarXlsx(`painel-metas-${sufixo}`, [...abasPainel(painel, ano, mesRef, mesDe), {
        nome: 'Curva ABC clientes',
        colunas: [{ titulo: 'Posição', formato: 'num' }, { titulo: 'Cliente', largura: 34 }, { titulo: 'Classe' }, { titulo: 'Valor', formato: 'brl' }, { titulo: '% do total', formato: 'pct' },
          { titulo: '% acumulado', formato: 'pct' }, { titulo: 'Vendas', formato: 'num' },
          ...(dados?.grupos ?? []).map(g => ({ titulo: g.nome, formato: 'brl' as const }))],
        linhas: curva.clientes.map(c => [c.posicao, c.cliente, c.classe, c.valor, c.participacao, c.acumulado, c.vendas,
          ...(dados?.grupos ?? []).map(g => c.grupos.find(x => x.grupo_id === g.id)?.valor ?? null)]),
        total: ['Total', `${curva.clientes.length} cliente(s)`, null, curva.total, curva.total ? 1 : null, null, curva.clientes.reduce((s, c) => s + c.vendas, 0),
          ...(dados?.grupos ?? []).map(g => curva.clientes.reduce((s, c) => s + (c.grupos.find(x => x.grupo_id === g.id)?.valor ?? 0), 0))],
      }, {
        nome: 'Vendas por cliente',
        colunas: [{ titulo: 'Data', formato: 'data' }, { titulo: 'DAV' }, { titulo: 'Cliente', largura: 34 }, { titulo: 'Produto', largura: 28 }, { titulo: 'Qtd.', formato: 'num' },
          { titulo: 'Valor unitário', formato: 'brl' }, { titulo: 'Valor total', formato: 'brl' }, { titulo: 'Consultor' }, { titulo: 'Modalidade' }, { titulo: 'DIF/CONV' }],
        linhas: [...vendasPeriodo].sort((a, b) => a.cliente.localeCompare(b.cliente, 'pt-BR') || a.data.localeCompare(b.data))
          .map(v => [v.data, v.dav, v.cliente, v.produto, v.quantidade, v.preco_unitario, v.faturamento, nomeConsultor(v.consultor_id), MODALIDADE_ROTULO[v.modalidade], TIPO_ROTULO[v.tipo]]),
        total: ['Total', null, `${resumoClientes.length} cliente(s)`, null, null, null, vendasPeriodo.reduce((s, v) => s + v.faturamento, 0), null, null, null],
      }])
    } finally { setExportando('') }
  }

  if (erro) return <div className="ui-alert ui-alert-erro">{erro}</div>

  const t = painel?.total
  const linhasTabela = painel ? (porUnidade ? painel.porUnidade : painel.porGrupo) : []

  return (
    <>
      <style>{`
        .mt-tabela{width:100%;border-collapse:collapse;font-size:.78rem}
        .mt-tabela th{text-align:right;font-size:.62rem;font-weight:600;color:#8f978f;text-transform:uppercase;letter-spacing:.06em;padding:.55rem .6rem;border-bottom:1px solid #f2efea;white-space:nowrap}
        .mt-tabela td{text-align:right;padding:.55rem .6rem;border-bottom:1px solid #f7f5f1;color:#162a1e;font-variant-numeric:tabular-nums;white-space:nowrap}
        .mt-tabela th:first-child,.mt-tabela td:first-child{text-align:left}
        .mt-tabela tfoot td{font-weight:600;border-top:1px solid #eae5de;border-bottom:none}
        .mt-grade{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:1.25rem;margin-bottom:1.25rem}
        .mt-faixa{display:inline-flex;align-items:center;gap:.3rem;font-size:.66rem;font-weight:600;padding:.12rem .45rem;border-radius:999px}
        .mt-barra{height:8px;border-radius:4px;background:#f2efea;overflow:hidden;display:flex;gap:2px}
        .mt-barra > span{display:block;height:100%;border-radius:4px}
        .mt-rank{display:grid;grid-template-columns:minmax(110px,1.3fr) 2fr auto;gap:.75rem;align-items:center;padding:.5rem 0;border-bottom:1px solid #f7f5f1;font-size:.78rem}
        .mt-filtros{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:0 .75rem}
      `}</style>

      <div className="ui-page-header">
        <div>
          <div className="ui-title">Metas comerciais</div>
          <div className="ui-sub">Realizado = vendas faturadas por mês de referência, {umMes ? `em ${mesNome}/${ano}` : `de ${deNome} até ${mesNome}/${ano}`}.</div>
        </div>
        <div className="ui-header-actions">
          <button className="ui-btn ui-btn-ghost" onClick={exportarExcel} disabled={!painel || !!exportando}>{exportando === 'excel' ? 'Gerando...' : 'Excel'}</button>
          <button className="ui-btn ui-btn-ghost" onClick={exportarPdf} disabled={!painel || !!exportando}>{exportando === 'pdf' ? 'Gerando...' : 'PDF'}</button>
          <Link href="/admin/metas/cadastro" className="ui-btn ui-btn-secondary">Cadastrar metas</Link>
        </div>
      </div>

      {aCompletar.length > 0 && (
        <div className="ui-alert ui-alert-erro">
          {aCompletar.length} venda(s) de {ano} somando {brl(aCompletar.reduce((s, v) => s + v.faturamento, 0))} ainda estão a completar (sem consultor, grupo, modalidade ou D/C) e não entram no painel.{' '}
          {[...new Set(aCompletar.map(v => v.competencia))].sort().map(c => (
            <Link key={c} href={`/admin/metas/lancamentos?mes=${c.slice(0, 7)}&filtro=completar`} style={{ marginRight: '.5rem', textDecoration: 'underline' }}>{competenciaBR(c)}</Link>
          ))}
        </div>
      )}

      <div className="ui-card ui-card-pad" style={{ marginBottom: '1.25rem', paddingBottom: '.25rem' }}>
        <div className="mt-filtros">
          <div className="ui-field">
            <label className="ui-label">De (mês ref.)</label>
            <input type="month" className="ui-input ui-input-sm" value={de} onChange={e => mudarPeriodo(e.target.value, ate)} />
          </div>
          <div className="ui-field">
            <label className="ui-label">Até</label>
            <input type="month" className="ui-input ui-input-sm" value={ate} onChange={e => mudarPeriodo(de, e.target.value)} />
          </div>
          <div className="ui-field">
            <label className="ui-label">Unidade</label>
            <select className="ui-select ui-select-sm" value={unidade} onChange={e => { setUnidade(e.target.value); setConsultor('') }}>
              <option value="">Todas</option>
              {dados?.unidades.map(u => <option key={u.id} value={u.id}>{u.codigo} · {u.nome}</option>)}
            </select>
          </div>
          <div className="ui-field">
            <label className="ui-label">Consultor</label>
            <select className="ui-select ui-select-sm" value={consultor} onChange={e => setConsultor(e.target.value)}>
              <option value="">Todos</option>
              {dados?.consultores.filter(c => !unidade || c.unidade_id === Number(unidade)).map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
          <div className="ui-field">
            <label className="ui-label">Grupo</label>
            <select className="ui-select ui-select-sm" value={grupo} onChange={e => setGrupo(e.target.value)}>
              <option value="">Todos</option>
              {dados?.grupos.map(g => <option key={g.id} value={g.id}>{g.nome}</option>)}
            </select>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', alignItems: 'center', margin: '.1rem 0 .75rem' }}>
          <Segmentado
            valor={desdeJan && !umMes ? 'ciclo' : umMes ? 'mes' : 'outro'}
            onChange={v => v === 'ciclo' ? mudarPeriodo(`${ano}-01`, ate) : verMes(mesRef)}
            opcoes={[['ciclo', `Acumulado jan–${mesNome}`], ['mes', `Só ${mesNome}`], ...(!desdeJan && !umMes ? [['outro', `Período ${periodo}`] as ['outro', string]] : [])]}
          />
        </div>
      </div>

      {carregando || !painel || !t ? <div className="ui-skeleton" style={{ height: 420 }} /> : (
        <div ref={conteudoRef} style={{ background: 'var(--fundo)' }}>
          <div className="ui-hint" style={{ margin: '0 0 .75rem' }}>
            Aderi Agro · Metas {ano} · {umMes ? `mês ${mesNome}` : `período ${periodo}`}
            {unidade && ` · unidade ${dados?.unidades.find(u => u.id === Number(unidade))?.codigo}`}
            {consultor && ` · ${nomeConsultor(consultor)}`}
            {grupo && ` · ${dados?.grupos.find(g => g.id === Number(grupo))?.nome}`}
            {' · gerado em '}{new Date().toLocaleDateString('pt-BR')}
          </div>
          <div className="ui-kpis">
            {desdeJan ? (
              <>
                <Kpi rotulo={`Meta ${ano}`} valor={brl(t.meta_ano)} sub={`${umMes ? 'mês' : 'ciclo'} ${periodo}: ${brl(t.meta_ciclo)}`} />
                <Kpi rotulo={umMes ? `Realizado em ${mesNome}` : `Realizado até ${mesNome}`} valor={brl(t.realizado)} sub={`${pct(t.pct)} da meta do ano`} cor={FAIXA[faixa(t.pct) ?? 'vermelho'].cor} />
              </>
            ) : (
              <>
                <Kpi rotulo={umMes ? `Meta de ${mesNome}/${ano}` : `Meta ${periodo}/${ano}`} valor={brl(t.meta_ciclo)} sub={`meta do ano: ${brl(t.meta_ano)}`} />
                <Kpi rotulo={umMes ? `Realizado em ${mesNome}` : `Realizado ${periodo}`} valor={brl(t.realizado)} sub={`${pct(t.pct_ciclo)} da meta ${umMes ? 'do mês' : 'do período'} · ${pct(t.pct)} do ano`} cor={FAIXA[faixa(t.pct_ciclo) ?? 'vermelho'].cor} />
              </>
            )}
            <Kpi rotulo={desdeJan && !umMes ? 'Desvio do ciclo' : umMes ? 'Desvio do mês' : 'Desvio do período'} valor={brl(t.desvio_ciclo)} sub={`${pct(t.pct_desvio_ciclo)} sobre a meta ${periodo}`} />
            <Kpi rotulo={`Para fechar ${deNome}–${mesSeguinte}`} valor={brl(t.precisa_proximo_mes)} sub={`meta acumulada ${brl(t.meta_ciclo_mais_1)}`} />
            <Kpi rotulo="Em pedido" valor={brl(emPedido.valor)} sub={`${emPedido.qtd} pedido(s) fechado(s), fora do realizado`} />
          </div>

          <div className="ui-card ui-card-pad" style={{ marginBottom: '1.25rem' }}>
            <div className="ui-card-title" style={{ marginBottom: '.6rem' }}>Ranking por % da meta {desdeJan ? 'do ano' : umMes ? `de ${mesNome}` : `${periodo}`}</div>
            {painel.ranking.map((r, i) => {
              const p = desdeJan ? r.pct : r.pct_ciclo
              const fx = faixa(p)
              return (
                <div key={r.id} className="mt-rank">
                  <span><strong>{i + 1}.</strong> {r.nome}</span>
                  <div className="mt-barra"><span style={{ width: `${Math.min(100, (p ?? 0) * 100)}%`, background: fx ? FAIXA[fx].cor : '#ccc' }} /></div>
                  <span>{pct(p)} <SeloFaixa faixa={fx} /></span>
                </div>
              )
            })}
            {painel.consultores.length > 0 && (
              <>
                <div className="ui-section-label" style={{ margin: '1rem 0 .4rem' }}>Consultores</div>
                <div style={{ overflowX: 'auto' }}>
                  <TabelaMeta linhas={painel.consultores} visao={desdeJan ? 'ano' : 'ciclo'} faixa={faixa} rotulo="Consultor" totalRealizado={t.realizado} />
                </div>
              </>
            )}
          </div>

          <div className="ui-card" style={{ marginBottom: '1.25rem' }}>
            <div className="ui-card-header" style={{ flexWrap: 'wrap' }}>
              <div className="ui-card-title">Meta × realizado</div>
              <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap' }}>
                <Segmentado valor={visao} onChange={setVisao} opcoes={[['ano', `Ano ${ano}`], ['ciclo', desdeJan && !umMes ? `Ciclo ${periodo}` : umMes ? `Mês ${mesNome}` : `Período ${periodo}`], ['ciclo1', `${desdeJan && !umMes ? 'Ciclo' : umMes ? 'Mês' : 'Período'} + 1 (${deNome}–${mesSeguinte})`]]} />
                <Segmentado valor={porUnidade ? 'u' : 'g'} onChange={v => setPorUnidade(v === 'u')} opcoes={[['g', 'Por grupo'], ['u', 'Por unidade']]} />
              </div>
            </div>
            <div style={{ overflowX: 'auto', padding: '0 .8rem .4rem' }}>
              <TabelaMeta linhas={linhasTabela} total={t} visao={visao} faixa={faixa} rotulo={porUnidade ? 'Unidade' : 'Grupo'} totalRealizado={t.realizado} />
            </div>
          </div>

          <div style={{ marginBottom: '1.25rem' }}><EvolucaoMensal mensal={painel.mensal} ano={ano} periodo={periodo} /></div>

          <div className="mt-grade">
            <Divisao titulo="Mix DIF × CONV" partes={[['DIF (diferenciado)', painel.mix.DIF, '#1a7f4b'], ['CONV (convencional)', painel.mix.CONV, '#E67E22']]} />
            <Divisao titulo="Verde Agro × Venda Direta" partes={[['Verde Agro', painel.modalidade.VERDE_AGRO, '#1a7f4b'], ['Venda Direta', painel.modalidade.VENDA_DIRETA, '#E67E22']]} />
          </div>

          <div style={{ marginBottom: '1.25rem' }}><ToneladasMes toneladas={painel.toneladas} /></div>

          <div className="mt-grade">
            <TabelaResultado titulo="Resultado por consultor" linhas={painel.resultadoPorConsultor} />
            <TabelaResultado titulo="Resultado por grupo" linhas={painel.resultadoPorGrupo} />
          </div>

          <CurvaAbcClientes
            key={`${periodo}|${ano}|${unidade}|${consultor}|${grupo}`}
            curva={curva}
            periodo={`${periodo}/${ano}`}
            nomeGrupo={nomeGrupo}
            nomeConsultor={nomeConsultor}
          />

          <div className="ui-card" style={{ marginBottom: '1.25rem' }}>
            <div className="ui-card-header" style={{ flexWrap: 'wrap' }}>
              <div>
                <div className="ui-card-title">Vendas por cliente</div>
                <div className="ui-hint">{vendasPeriodo.length} venda(s) de {resumoClientes.length} cliente(s) em {periodo}/{ano}{consultor && ` · ${nomeConsultor(consultor)}`}, somando {brl(vendasPeriodo.reduce((s, v) => s + v.faturamento, 0))}</div>
              </div>
              <div style={{ display: 'flex', gap: '.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <input className="ui-input ui-input-sm" style={{ width: 200 }} placeholder="Buscar cliente" value={buscaCliente} onChange={e => setBuscaCliente(e.target.value)} />
                <Segmentado valor={porCliente ? 'c' : 'v'} onChange={v => setPorCliente(v === 'c')} opcoes={[['v', 'Vendas'], ['c', 'Total por cliente']]} />
              </div>
            </div>
            {porCliente ? (
              <Tabela
                embutida
                linhas={resumoClientes}
                chave={r => r.cliente}
                reiniciar={`${periodo}|${unidade}|${consultor}|${grupo}|${buscaCliente}`}
                vazio="Nenhuma venda nesse período."
                colunas={[
                  { id: 'cliente', titulo: 'Cliente', celula: r => r.cliente, ordenar: (a, b) => a.cliente.localeCompare(b.cliente, 'pt-BR') },
                  { id: 'consultor', titulo: 'Consultor', celula: r => [...r.consultores].map(nomeConsultor).join(', '), ocultar: 'celular' },
                  { id: 'qtd', titulo: 'Vendas', celula: r => r.qtd, alinhar: 'dir', ordenar: (a, b) => a.qtd - b.qtd },
                  { id: 'ultima', titulo: 'Última venda', celula: r => dataBR(r.ultima), ordenar: (a, b) => a.ultima.localeCompare(b.ultima), ocultar: 'tablet' },
                  { id: 'total', titulo: 'Valor total', celula: r => <strong>{brl(r.total)}</strong>, alinhar: 'dir', ordenar: (a, b) => a.total - b.total },
                ]}
              />
            ) : (
              <Tabela
                embutida
                linhas={vendasPeriodo}
                chave={v => v.id}
                reiniciar={`${periodo}|${unidade}|${consultor}|${grupo}|${buscaCliente}`}
                ordemInicial={{ coluna: 'cliente', direcao: 'asc' }}
                vazio="Nenhuma venda nesse período."
                colunas={[
                  { id: 'data', titulo: 'Data', celula: v => dataBR(v.data), ordenar: (a, b) => a.data.localeCompare(b.data) },
                  { id: 'dav', titulo: 'DAV', celula: v => v.dav ?? '—', ordenar: (a, b) => (a.dav ?? '').localeCompare(b.dav ?? '', 'pt-BR', { numeric: true }) },
                  { id: 'cliente', titulo: 'Cliente', celula: v => v.cliente, ordenar: (a, b) => a.cliente.localeCompare(b.cliente, 'pt-BR') || a.data.localeCompare(b.data) },
                  { id: 'produto', titulo: 'Produto', celula: v => v.produto, ordenar: (a, b) => a.produto.localeCompare(b.produto, 'pt-BR'), ocultar: 'tablet' },
                  { id: 'unit', titulo: 'Valor unitário', celula: v => brl(v.preco_unitario), alinhar: 'dir', ordenar: (a, b) => a.preco_unitario - b.preco_unitario },
                  { id: 'total', titulo: 'Valor total', celula: v => <strong>{brl(v.faturamento)}</strong>, alinhar: 'dir', ordenar: (a, b) => a.faturamento - b.faturamento },
                  { id: 'consultor', titulo: 'Consultor', celula: v => nomeConsultor(v.consultor_id), ordenar: (a, b) => nomeConsultor(a.consultor_id).localeCompare(nomeConsultor(b.consultor_id), 'pt-BR'), ocultar: 'celular' },
                  { id: 'modalidade', titulo: 'Modalidade', celula: v => MODALIDADE_ROTULO[v.modalidade], ordenar: (a, b) => a.modalidade.localeCompare(b.modalidade), ocultar: 'celular' },
                  { id: 'tipo', titulo: 'DIF/CONV', celula: v => TIPO_ROTULO[v.tipo], ordenar: (a, b) => a.tipo.localeCompare(b.tipo), ocultar: 'celular' },
                ]}
              />
            )}
          </div>
        </div>
      )}
    </>
  )
}

function Segmentado<T extends string>({ valor, onChange, opcoes }: { valor: T; onChange: (v: T) => void; opcoes: [T, string][] }) {
  return (
    <div className="ui-segmented">
      {opcoes.map(([v, r]) => <button key={v} type="button" className={v === valor ? 'ativo' : ''} onClick={() => onChange(v)}>{r}</button>)}
    </div>
  )
}

function SeloFaixa({ faixa }: { faixa: Faixa | null }) {
  if (!faixa) return null
  const f = FAIXA[faixa]
  return <span className="mt-faixa" style={{ background: f.fundo, color: f.texto }}><span className="mt-dot" style={{ background: f.cor, width: 6, height: 6, borderRadius: '50%', display: 'inline-block' }} />{f.rotulo}</span>
}

function TabelaMeta({ linhas, total, visao, faixa, rotulo, totalRealizado }: { linhas: LinhaMeta[]; total?: LinhaMeta; visao: Visao; faixa: (p: number | null) => Faixa | null; rotulo: string; totalRealizado: number }) {
  // Participação: quanto a linha representa do realizado total (ex.: fertilizantes = 60% do faturamento)
  const participacao = { titulo: 'Participação', valor: (l: LinhaMeta) => <span title="Fatia deste item no realizado total do período">{pct(totalRealizado ? l.realizado / totalRealizado : null)}</span> }
  const base: { titulo: string; valor: (l: LinhaMeta) => React.ReactNode }[] =
    visao === 'ano' ? [
      { titulo: 'Meta', valor: l => brl(l.meta_ano) },
      { titulo: 'Realizado', valor: l => brl(l.realizado) },
      { titulo: '% realizado', valor: l => <>{pct(l.pct)} <SeloFaixa faixa={faixa(l.pct)} /></> },
      { titulo: 'Falta', valor: l => brl(l.falta) },
      { titulo: '% falta', valor: l => pct(l.pct_falta) },
    ] : visao === 'ciclo' ? [
      { titulo: 'Meta do período', valor: l => brl(l.meta_ciclo) },
      { titulo: 'Realizado', valor: l => brl(l.realizado) },
      { titulo: 'Desvio', valor: l => brl(l.desvio_ciclo) },
      { titulo: '% desvio', valor: l => pct(l.pct_desvio_ciclo) },
      { titulo: 'Atingimento', valor: l => <>{pct(l.pct_ciclo)} <SeloFaixa faixa={faixa(l.pct_ciclo)} /></> },
    ] : [
      { titulo: 'Meta período + 1', valor: l => brl(l.meta_ciclo_mais_1) },
      { titulo: 'Realizado', valor: l => brl(l.realizado) },
      { titulo: 'Desvio', valor: l => brl(l.desvio_ciclo_mais_1) },
      { titulo: '% desvio', valor: l => pct(l.pct_desvio_ciclo_mais_1) },
      { titulo: 'Precisa vender', valor: l => brl(l.precisa_proximo_mes) },
    ]
  const cols = [...base.slice(0, 2), participacao, ...base.slice(2)]
  return (
    <table className="mt-tabela">
      <thead><tr><th>{rotulo}</th>{cols.map(c => <th key={c.titulo}>{c.titulo}</th>)}</tr></thead>
      <tbody>{linhas.map(l => <tr key={l.id}><td>{l.nome}</td>{cols.map(c => <td key={c.titulo}>{c.valor(l)}</td>)}</tr>)}</tbody>
      {total && <tfoot><tr><td>Total</td>{cols.map(c => <td key={c.titulo}>{c.valor(total)}</td>)}</tr></tfoot>}
    </table>
  )
}

function Divisao({ titulo, partes }: { titulo: string; partes: [string, number, string][] }) {
  const total = partes.reduce((s, p) => s + p[1], 0)
  return (
    <div className="ui-card ui-card-pad">
      <div className="ui-card-title" style={{ marginBottom: '.8rem' }}>{titulo}</div>
      <div className="mt-barra" style={{ height: 12, marginBottom: '.9rem' }}>
        {partes.map(([r, v, cor]) => v > 0 && <span key={r} style={{ width: `${(v / (total || 1)) * 100}%`, background: cor }} title={`${r}: ${brl(v)}`} />)}
      </div>
      <table className="mt-tabela">
        <tbody>
          {partes.map(([r, v, cor]) => (
            <tr key={r}><td><span className="mt-dot" style={{ background: cor, width: 8, height: 8, borderRadius: '50%', display: 'inline-block', marginRight: 6 }} />{r}</td><td>{brl(v)}</td><td>{pct(total ? v / total : null)}</td></tr>
          ))}
        </tbody>
        <tfoot><tr><td>Total</td><td>{brl(total)}</td><td /></tr></tfoot>
      </table>
    </div>
  )
}

function TabelaResultado({ titulo, linhas }: { titulo: string; linhas: { id: string | number; nome: string; resumo: import('@/lib/metas/calculo').ResumoVendas }[] }) {
  return (
    <div className="ui-card ui-card-pad" style={{ overflowX: 'auto' }}>
      <div className="ui-card-title" style={{ marginBottom: '.2rem' }}>{titulo}</div>
      <div className="ui-hint" style={{ marginBottom: '.6rem' }}>Só vendas com custo informado entram em lucro, comissão e margem.</div>
      <table className="mt-tabela">
        <thead><tr><th>Nome</th><th>Com custo</th><th>Lucro</th><th>Lucro %</th><th>Comissão</th><th>Margem líq.</th><th>Pendentes</th></tr></thead>
        <tbody>
          {linhas.map(l => (
            <tr key={l.id}>
              <td>{l.nome}</td><td>{brl(l.resumo.faturamento_com_custo)}</td><td>{brl(l.resumo.lucro)}</td><td>{pct(l.resumo.lucro_pct)}</td>
              <td>{brl(l.resumo.comissao)}</td><td>{pct(l.resumo.margem_liquida)}</td><td>{l.resumo.qtd_custo_pendente}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
