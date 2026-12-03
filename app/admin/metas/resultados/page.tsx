'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { brl } from '@/lib/cotacao'
import { baixarArquivo, elementoParaPdf } from '@/lib/pdf'
import { baixarXlsx, type AbaExcel, type ColunaExcel } from '@/lib/metas/excel'
import { carregarCadastros, type DadosCadastro } from '@/lib/metas/cadastros'
import { periodoBR } from '@/lib/metas/comissoes'
import { montarResultados, type LinhaResultado, type ResumoResultado } from '@/lib/metas/resultados'
import { buscarVendas, competenciaBR, type VendaRow } from '@/lib/metas/vendas'
import { Kpi, pct } from '../Comum'

const hojeSP = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })

type Visao = 'consultor' | 'mes'

// Colunas da DRE, na ordem em que o valor vai sendo descontado
const COLUNAS: { chave: keyof ResumoResultado; titulo: string; desconto?: boolean }[] = [
  { chave: 'faturamento', titulo: 'Faturamento' },
  { chave: 'lucro_bruto', titulo: 'Lucro bruto' },
  { chave: 'impostos', titulo: 'Impostos', desconto: true },
  { chave: 'financeiro', titulo: 'Financeiro', desconto: true },
  { chave: 'comissao', titulo: 'Comissão', desconto: true },
  { chave: 'resultado_liquido', titulo: 'Resultado líquido' },
]

const negativo = (n: number) => (n < 0 ? { color: '#9a2525' } : undefined)

export default function ResultadosPage() {
  const supabase = createClient()
  const [dados, setDados] = useState<DadosCadastro | null>(null)
  const [de, setDe] = useState(`${hojeSP().slice(0, 4)}-01`)
  const [ate, setAte] = useState(hojeSP().slice(0, 7))
  const [unidade, setUnidade] = useState('')
  const [consultor, setConsultor] = useState('')
  const [visao, setVisao] = useState<Visao>('consultor')
  const [vendas, setVendas] = useState<VendaRow[]>([])
  const [carregando, setCarregando] = useState(true)
  const [exportando, setExportando] = useState<'' | 'pdf' | 'excel'>('')
  const [erro, setErro] = useState('')
  const conteudoRef = useRef<HTMLDivElement>(null)

  useEffect(() => { carregarCadastros(supabase).then(setDados).catch(() => setErro('Não foi possível carregar os cadastros.')) }, [])

  useEffect(() => {
    if (!de || !ate) return
    let vivo = true
    buscarVendas(supabase, { de, ate, unidade: '', grupo: '', modalidade: '', tipo: '', cliente: '', custoPendente: false, aCompletar: false, canceladas: false })
      .then(v => { if (vivo) { setVendas(v); setErro('') } })
      .catch(() => vivo && setErro('Não foi possível carregar as vendas.'))
      .finally(() => vivo && setCarregando(false))
    return () => { vivo = false }
  }, [de, ate])

  const consultores = useMemo(() => (dados?.consultores ?? []).filter(c => !unidade || c.unidade_id === Number(unidade)), [dados, unidade])
  const rel = useMemo(() => montarResultados(vendas, dados?.consultores ?? [], { consultor, unidade }), [vendas, dados, consultor, unidade])
  const t = rel.total
  const periodo = de && ate ? periodoBR(de, ate) : ''
  const linhas: LinhaResultado[] = visao === 'consultor' ? rel.porConsultor : rel.porMes.map(m => ({ ...m, nome: competenciaBR(`${m.id}-01`) }))
  const maiorResultado = Math.max(0, ...rel.porConsultor.map(c => Math.abs(c.resumo.resultado_liquido)))

  function mudarPeriodo(novoDe: string, novoAte: string) {
    if (novoDe && novoAte && novoDe > novoAte) { if (novoDe !== de) novoAte = novoDe; else novoDe = novoAte }
    if (novoDe && novoAte) setCarregando(true)
    setDe(novoDe)
    setAte(novoAte)
  }

  const sufixo = de === ate ? de : `${de}-a-${ate}`
  async function exportarPdf() {
    if (!conteudoRef.current) return
    setExportando('pdf')
    try { baixarArquivo(await elementoParaPdf(conteudoRef.current, `resultados-${sufixo}.pdf`)) } finally { setExportando('') }
  }
  async function exportarExcel() {
    setExportando('excel')
    const colunas: ColunaExcel[] = [...COLUNAS.map(c => ({ titulo: c.titulo, formato: 'brl' as const })), { titulo: 'Margem líquida', formato: 'pct' }, { titulo: 'Vendas', formato: 'num' }, { titulo: 'Sem custo', formato: 'num' }]
    const valores = (r: ResumoResultado) => [...COLUNAS.map(c => r[c.chave] as number), r.margem_liquida, r.qtd_vendas, r.qtd_sem_custo]
    const abas: AbaExcel[] = [
      { nome: 'Por consultor', colunas: [{ titulo: `Consultor (${periodo})` }, ...colunas], linhas: rel.porConsultor.map(l => [l.nome, ...valores(l.resumo)]), total: ['Total', ...valores(t)] },
      { nome: 'Por mês', colunas: [{ titulo: 'Mês ref.' }, ...colunas], linhas: rel.porMes.map(l => [competenciaBR(`${l.id}-01`), ...valores(l.resumo)]), total: ['Total', ...valores(t)] },
    ]
    try { await baixarXlsx(`resultados-${sufixo}`, abas) } finally { setExportando('') }
  }

  const pronto = !carregando && !!dados
  return (
    <>
      <style>{`
        .rs-tabela{width:100%;border-collapse:collapse;font-size:.78rem}
        .rs-tabela th{text-align:right;font-size:.62rem;font-weight:600;color:#8f978f;text-transform:uppercase;letter-spacing:.06em;padding:.55rem .6rem;border-bottom:1px solid #f2efea;white-space:nowrap}
        .rs-tabela td{text-align:right;padding:.55rem .6rem;border-bottom:1px solid #f7f5f1;color:#162a1e;font-variant-numeric:tabular-nums;white-space:nowrap}
        .rs-tabela th:first-child,.rs-tabela td:first-child{text-align:left}
        .rs-tabela tfoot td{font-weight:700;border-top:1px solid #eae5de;border-bottom:none}
        .rs-dre td{padding:.5rem .6rem}
        .rs-dre tr.sub td{font-weight:600;border-top:1px solid #eae5de}
        .rs-dre tr.final td{font-weight:700;font-size:.85rem;border-top:2px solid #162a1e;border-bottom:none}
        .rs-dre td.menos{color:#5b6660;padding-left:1.4rem}
        .rs-grade{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:1.25rem;margin-bottom:1.25rem}
        .rs-rank{display:grid;grid-template-columns:minmax(110px,1.2fr) 2fr minmax(110px,auto);gap:.75rem;align-items:center;padding:.5rem 0;border-bottom:1px solid #f7f5f1;font-size:.78rem}
        .rs-barra{height:8px;border-radius:4px;background:#f2efea;overflow:hidden}
        .rs-barra > span{display:block;height:100%;border-radius:4px}
      `}</style>

      <div className="ui-page-header">
        <div>
          <div className="ui-title">Resultados</div>
          <div className="ui-sub">Do faturamento ao resultado líquido: lucro bruto, impostos, financeiro e comissão, pelo mês de referência da venda.</div>
        </div>
        <div className="ui-header-actions">
          <button className="ui-btn ui-btn-ghost" onClick={exportarExcel} disabled={!pronto || !!exportando}>{exportando === 'excel' ? 'Gerando...' : 'Excel'}</button>
          <button className="ui-btn ui-btn-ghost" onClick={exportarPdf} disabled={!pronto || !!exportando}>{exportando === 'pdf' ? 'Gerando...' : 'PDF'}</button>
        </div>
      </div>

      {erro && <div className="ui-alert ui-alert-erro">{erro}</div>}

      {!carregando && t.qtd_sem_custo > 0 && (
        <div className="ui-alert ui-alert-erro">
          {t.qtd_sem_custo} venda(s) somando {brl(t.faturado_sem_custo)} estão sem custo e ficam fora do resultado até o custo ser informado.{' '}
          <Link href={`/admin/metas/lancamentos?mes=${ate}&filtro=custo`} style={{ textDecoration: 'underline' }}>Ver lançamentos de {competenciaBR(`${ate}-01`)}</Link>
        </div>
      )}
      {!carregando && rel.aCompletar.qtd > 0 && (
        <div className="ui-alert ui-alert-erro">
          {rel.aCompletar.qtd} venda(s) somando {brl(rel.aCompletar.valor)} estão a completar e ficam fora do relatório.{' '}
          {rel.aCompletar.competencias.map(c => (
            <Link key={c} href={`/admin/metas/lancamentos?mes=${c.slice(0, 7)}&filtro=completar`} style={{ marginRight: '.5rem', textDecoration: 'underline' }}>{competenciaBR(c)}</Link>
          ))}
        </div>
      )}

      <div className="ui-card ui-card-pad" style={{ marginBottom: '1.25rem', paddingBottom: '.25rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '0 .75rem' }}>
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
              {consultores.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </div>
        </div>
      </div>

      {!pronto ? <div className="ui-skeleton" style={{ height: 420 }} /> : (
        <div ref={conteudoRef} style={{ background: 'var(--fundo)' }}>
          <div className="ui-hint" style={{ margin: '0 0 .75rem' }}>
            Aderi Agro · Resultados · {periodo}
            {unidade && ` · unidade ${dados?.unidades.find(u => u.id === Number(unidade))?.codigo}`}
            {consultor && ` · ${dados?.consultores.find(c => c.id === consultor)?.nome}`}
            {' · gerado em '}{new Date().toLocaleDateString('pt-BR')}
          </div>

          <div className="ui-kpis">
            <Kpi rotulo="Lucro bruto" valor={brl(t.lucro_bruto)} sub={`${pct(t.margem_bruta)} de ${brl(t.faturamento)} faturados`} />
            <Kpi rotulo="Impostos" valor={brl(t.impostos)} sub={`${pct(t.faturamento ? t.impostos / t.faturamento : null)} do faturamento`} />
            <Kpi rotulo="Financeiro" valor={brl(t.financeiro)} sub="custo do prazo de recebimento" />
            <Kpi rotulo="Comissão" valor={brl(t.comissao)} sub={`${pct(t.faturamento ? t.comissao / t.faturamento : null, 2)} do faturamento`} />
            <Kpi rotulo="Resultado líquido" valor={brl(t.resultado_liquido)} sub={`margem líquida ${pct(t.margem_liquida)}`} cor={t.resultado_liquido < 0 ? '#d03b3b' : '#1a7f4b'} />
          </div>

          <div className="rs-grade">
            <div className="ui-card ui-card-pad">
              <div className="ui-card-title" style={{ marginBottom: '.6rem' }}>Geral · {periodo}</div>
              <table className="rs-tabela rs-dre">
                <tbody>
                  <tr><td>Faturamento com custo</td><td>{brl(t.faturamento)}</td><td>100%</td></tr>
                  <tr><td className="menos">(−) Custo da mercadoria</td><td>{brl(t.custo_mercadoria)}</td><td>{pct(t.faturamento ? t.custo_mercadoria / t.faturamento : null)}</td></tr>
                  <tr className="sub"><td>Lucro bruto</td><td style={negativo(t.lucro_bruto)}>{brl(t.lucro_bruto)}</td><td>{pct(t.margem_bruta)}</td></tr>
                  <tr><td className="menos">(−) Imposto sobre o lucro</td><td>{brl(t.imposto_lucro)}</td><td>{pct(t.faturamento ? t.imposto_lucro / t.faturamento : null)}</td></tr>
                  <tr><td className="menos">(−) Imposto sobre a venda</td><td>{brl(t.imposto_venda)}</td><td>{pct(t.faturamento ? t.imposto_venda / t.faturamento : null)}</td></tr>
                  <tr><td className="menos">(−) Financeiro</td><td>{brl(t.financeiro)}</td><td>{pct(t.faturamento ? t.financeiro / t.faturamento : null)}</td></tr>
                  <tr><td className="menos">(−) Comissão</td><td>{brl(t.comissao)}</td><td>{pct(t.faturamento ? t.comissao / t.faturamento : null)}</td></tr>
                  <tr className="final"><td>Resultado líquido</td><td style={negativo(t.resultado_liquido)}>{brl(t.resultado_liquido)}</td><td>{pct(t.margem_liquida)}</td></tr>
                </tbody>
              </table>
              <div className="ui-hint" style={{ marginTop: '.6rem' }}>
                {t.qtd_vendas} venda(s) no período, {brl(t.faturado)} faturados
                {t.qtd_sem_custo > 0 && `; ${t.qtd_sem_custo} sem custo (${brl(t.faturado_sem_custo)}) fora do resultado`}.
              </div>
            </div>

            <div className="ui-card ui-card-pad">
              <div className="ui-card-title" style={{ marginBottom: '.6rem' }}>Ranking de resultados por consultor</div>
              {rel.porConsultor.length === 0 && <div className="ui-hint">Nenhuma venda nesse período.</div>}
              {rel.porConsultor.map((c, i) => {
                const v = c.resumo.resultado_liquido
                return (
                  <div key={c.id} className="rs-rank">
                    <span><strong>{i + 1}.</strong> {c.nome}</span>
                    <div className="rs-barra"><span style={{ width: `${maiorResultado ? (Math.abs(v) / maiorResultado) * 100 : 0}%`, background: v < 0 ? '#d03b3b' : '#1a7f4b' }} /></div>
                    <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                      <strong style={negativo(v)}>{brl(v)}</strong>
                      <span style={{ color: '#8f978f', fontSize: '.7rem', marginLeft: '.35rem' }}>{pct(c.resumo.margem_liquida)}</span>
                    </span>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="ui-card" style={{ marginBottom: '1.25rem' }}>
            <div className="ui-card-header" style={{ flexWrap: 'wrap' }}>
              <div className="ui-card-title">Resultado {visao === 'consultor' ? 'por consultor' : 'por mês'}</div>
              <div className="ui-segmented">
                {([['consultor', 'Por consultor'], ['mes', 'Por período (mês)']] as [Visao, string][]).map(([v, r]) => (
                  <button key={v} type="button" className={v === visao ? 'ativo' : ''} onClick={() => setVisao(v)}>{r}</button>
                ))}
              </div>
            </div>
            <div style={{ overflowX: 'auto', padding: '0 .8rem .4rem' }}>
              <table className="rs-tabela">
                <thead>
                  <tr>
                    <th>{visao === 'consultor' ? 'Consultor' : 'Mês ref.'}</th>
                    {COLUNAS.map(c => <th key={c.chave}>{c.titulo}</th>)}
                    <th>Margem líq.</th>
                    <th>Sem custo</th>
                  </tr>
                </thead>
                <tbody>
                  {linhas.length === 0 && <tr><td colSpan={COLUNAS.length + 3} style={{ textAlign: 'center', color: '#8f978f' }}>Nenhuma venda nesse período.</td></tr>}
                  {linhas.map(l => <LinhaTabela key={l.id} nome={l.nome} r={l.resumo} />)}
                </tbody>
                <tfoot><LinhaTabela nome="Total" r={t} /></tfoot>
              </table>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

function LinhaTabela({ nome, r }: { nome: string; r: ResumoResultado }) {
  return (
    <tr>
      <td>{nome}</td>
      {COLUNAS.map(c => {
        const v = r[c.chave] as number
        return <td key={c.chave} style={c.desconto ? undefined : negativo(v)}>{brl(v)}</td>
      })}
      <td>{pct(r.margem_liquida)}</td>
      <td>{r.qtd_sem_custo || '—'}</td>
    </tr>
  )
}
