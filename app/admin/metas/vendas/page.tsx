'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import GradeVendas from './GradeVendas'
import { createClient } from '@/lib/supabase/client'
import Tabela from '@/app/components/Tabela'
import { brl } from '@/lib/cotacao'
import { dataBR } from '@/lib/csv'
import { baixarXlsx, type ColunaExcel } from '@/lib/metas/excel'
import { calcularVenda, resumirVendas } from '@/lib/metas/calculo'
import { carregarCadastros, type DadosCadastro } from '@/lib/metas/cadastros'
import { MODALIDADES, TIPOS } from '@/lib/metas/nomes'
import { Kpi, pct } from '../Comum'
import { buscarVendas, competenciaBR, faltandoNaVenda, MODALIDADE_ROTULO, type FiltrosVendas, type VendaRow } from '@/lib/metas/vendas'

function IconPlus() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
}
function IconUpload() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
}
function IconDownload() {
  return <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
}

const mesAtual = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(0, 7)

const mesValido = (s: string | null) => (s && /^\d{4}-\d{2}$/.test(s) ? s : null)

export default function VendasPage() {
  return (
    <Suspense fallback={<div className="ui-skeleton" style={{ height: 420 }} />}>
      <Conteudo />
    </Suspense>
  )
}

function Conteudo() {
  const supabase = createClient()
  const params = useSearchParams()
  const [dados, setDados] = useState<DadosCadastro | null>(null)
  // Planilha: todas as colunas da importação, editável. Lista: o resumo de sempre.
  const [visao, setVisao] = useState<'lista' | 'planilha'>(params.get('visao') === 'lista' ? 'lista' : 'planilha')
  const [filtros, setFiltros] = useState<FiltrosVendas>(() => ({
    de: mesValido(params.get('de')) ?? mesAtual().slice(0, 4) + '-01', ate: mesValido(params.get('ate')) ?? mesAtual(), unidade: '', grupo: '', modalidade: '', tipo: '', cliente: '', custoPendente: false, aCompletar: false, canceladas: false,
  }))
  const [vendas, setVendas] = useState<VendaRow[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')

  useEffect(() => { carregarCadastros(supabase).then(setDados).catch(() => setErro('Não foi possível carregar os cadastros.')) }, [])

  useEffect(() => {
    // espera a digitação do cliente
    const t = setTimeout(() => {
      setCarregando(true)
      buscarVendas(supabase, filtros)
        .then(v => { setVendas(v); setErro('') })
        .catch(() => setErro('Não foi possível carregar as vendas.'))
        .finally(() => setCarregando(false))
    }, 300)
    return () => clearTimeout(t)
  }, [filtros])

  const f = <K extends keyof FiltrosVendas>(k: K, v: FiltrosVendas[K]) => setFiltros(x => ({ ...x, [k]: v }))
  const resumo = useMemo(() => resumirVendas(vendas), [vendas])
  const consultor = (id: string | null) => dados?.consultores.find(c => c.id === id)?.nome ?? ''
  const unidade = (id: number | null) => dados?.unidades.find(u => u.id === id)?.codigo ?? ''
  const grupo = (id: number | null) => dados?.grupos.find(g => g.id === id)?.nome ?? ''

  async function exportar() {
    const col = (titulo: string, formato?: ColunaExcel['formato']): ColunaExcel => ({ titulo, formato })
    await baixarXlsx(`vendas-${filtros.de}-a-${filtros.ate}`, [{
      nome: 'Vendas',
      colunas: [col('Data', 'data'), col('Mês ref.'), col('DAV'), col('Cliente'), col('Produto'), col('Qtd', 'num'), col('Unitário', 'brl'), col('Faturamento', 'brl'),
        col('Grupo'), col('Consultor'), col('Unidade'), col('Modalidade'), col('Tipo'), col('Toneladas', 'num'), col('Custo unit.', 'brl'), col('Frete unit.', 'brl'),
        col('Desc. unit.', 'brl'), col('Custo total', 'brl'), col('Custo financeiro', 'brl'), col('Imposto lucro', 'brl'), col('Imposto venda', 'brl'), col('Comissão', 'brl'), col('Lucro', 'brl'),
        col('Margem líquida', 'pct'), col('Situação')],
      linhas: vendas.map(v => {
        const c = calcularVenda(v)
        return [v.data, competenciaBR(v.competencia), v.dav, v.cliente, v.produto, v.quantidade, v.preco_unitario, v.faturamento,
          grupo(v.grupo_id), consultor(v.consultor_id), unidade(v.unidade_id), MODALIDADE_ROTULO[v.modalidade ?? ''] ?? '', v.tipo, v.toneladas,
          v.custo_unitario, v.frete_unitario, v.desconto_unitario, c.custo_total, c.custo_financeiro, c.imposto, c.imposto_venda, c.comissao, c.lucro,
          c.margem_liquida, v.cancelada ? 'Cancelada' : faltandoNaVenda(v).length ? `A completar: ${faltandoNaVenda(v).join(', ')}` : c.custo_pendente ? 'Custo pendente' : '']
      }),
      total: ['Total', null, null, null, null, null, null, resumo.realizado, null, null, null, null, null, null, null, null, null, null, null, resumo.imposto, resumo.imposto_venda, resumo.comissao, resumo.lucro, resumo.margem_liquida, null],
    }])
  }

  return (
    <>
      <div className="ui-page-header">
        <div>
          <div className="ui-title">Vendas</div>
          <div className="ui-sub">Vendas faturadas, um registro por item. É o realizado das metas.</div>
        </div>
        <div className="ui-header-actions">
          <button className="ui-btn ui-btn-ghost" onClick={exportar} disabled={!vendas.length}><IconDownload /> Excel</button>
          <Link href="/admin/metas/vendas/clientes" className="ui-btn ui-btn-secondary">Padronizar clientes</Link>
          <Link href="/admin/metas/importar" className="ui-btn ui-btn-secondary"><IconUpload /> Importar</Link>
          <Link href={`/admin/metas/lancamentos?mes=${filtros.ate || mesAtual()}`} className="ui-btn ui-btn-secondary">Lançamentos do mês</Link>
          <Link href="/admin/metas/vendas/nova" className="ui-btn ui-btn-primary"><IconPlus /> Nova venda</Link>
        </div>
      </div>

      {erro && <div className="ui-alert ui-alert-erro">{erro}</div>}

      <div className="ui-card ui-card-pad" style={{ marginBottom: '1.25rem' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '0 .75rem' }}>
          <div className="ui-field">
            <label className="ui-label">De (mês ref.)</label>
            <input type="month" className="ui-input ui-input-sm" value={filtros.de} onChange={e => f('de', e.target.value)} />
          </div>
          <div className="ui-field">
            <label className="ui-label">Até</label>
            <input type="month" className="ui-input ui-input-sm" value={filtros.ate} onChange={e => f('ate', e.target.value)} />
          </div>
          <div className="ui-field">
            <label className="ui-label">Unidade</label>
            <select className="ui-select ui-select-sm" value={filtros.unidade} onChange={e => f('unidade', e.target.value)}>
              <option value="">Todas</option>
              {dados?.unidades.map(u => <option key={u.id} value={u.id}>{u.codigo} · {u.nome}</option>)}
            </select>
          </div>
          <div className="ui-field">
            <label className="ui-label">Grupo</label>
            <select className="ui-select ui-select-sm" value={filtros.grupo} onChange={e => f('grupo', e.target.value)}>
              <option value="">Todos</option>
              {dados?.grupos.map(g => <option key={g.id} value={g.id}>{g.nome}</option>)}
            </select>
          </div>
          <div className="ui-field">
            <label className="ui-label">Modalidade</label>
            <select className="ui-select ui-select-sm" value={filtros.modalidade} onChange={e => f('modalidade', e.target.value)}>
              <option value="">Todas</option>
              {MODALIDADES.map(m => <option key={m.valor} value={m.valor}>{m.rotulo}</option>)}
            </select>
          </div>
          <div className="ui-field">
            <label className="ui-label">Tipo</label>
            <select className="ui-select ui-select-sm" value={filtros.tipo} onChange={e => f('tipo', e.target.value)}>
              <option value="">Todos</option>
              {TIPOS.map(t => <option key={t.valor} value={t.valor}>{t.rotulo}</option>)}
            </select>
          </div>
          <div className="ui-field">
            <label className="ui-label">Cliente</label>
            <input className="ui-input ui-input-sm" value={filtros.cliente} onChange={e => f('cliente', e.target.value)} placeholder="Buscar..." />
          </div>
        </div>
        <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', fontSize: '.8rem' }}>
          <label style={{ display: 'flex', gap: '.4rem', alignItems: 'center' }}>
            <input type="checkbox" checked={filtros.custoPendente} onChange={e => f('custoPendente', e.target.checked)} /> Só custo pendente
          </label>
          <label style={{ display: 'flex', gap: '.4rem', alignItems: 'center' }}>
            <input type="checkbox" checked={filtros.aCompletar} onChange={e => f('aCompletar', e.target.checked)} /> Só a completar
          </label>
          <label style={{ display: 'flex', gap: '.4rem', alignItems: 'center' }}>
            <input type="checkbox" checked={filtros.canceladas} onChange={e => f('canceladas', e.target.checked)} /> Mostrar canceladas
          </label>
        </div>
      </div>

      <div className="ui-kpis">
        <Kpi rotulo="Realizado" valor={brl(resumo.realizado)} sub={`${resumo.qtd_vendas} vendas`} />
        <Kpi rotulo="Custo pendente" valor={String(resumo.qtd_custo_pendente)} sub={brl(resumo.realizado - resumo.faturamento_com_custo)} />
        <Kpi rotulo="Lucro" valor={brl(resumo.lucro)} sub={`${pct(resumo.lucro_pct)} sobre ${brl(resumo.faturamento_com_custo)} com custo`} />
        <Kpi rotulo="Comissão" valor={brl(resumo.comissao)} sub={`margem líquida ${pct(resumo.margem_liquida)}`} />
      </div>

      <div className="ui-segmented" style={{ marginBottom: '.75rem' }}>
        <button type="button" className={visao === 'planilha' ? 'ativo' : ''} onClick={() => setVisao('planilha')}>Planilha completa (editar, margem, comissão, imposto...)</button>
        <button type="button" className={visao === 'lista' ? 'ativo' : ''} onClick={() => setVisao('lista')}>Lista</button>
      </div>

      {visao === 'planilha' ? (
        !dados || carregando ? <div className="ui-skeleton" style={{ height: 360 }} /> : (
          <GradeVendas dados={dados} vendas={vendas} setVendas={setVendas} voltar={`/admin/metas/vendas?visao=planilha&de=${filtros.de}&ate=${filtros.ate}`} />
        )
      ) : (
      <Tabela
        linhas={vendas}
        chave={v => v.id}
        href={v => `/admin/metas/vendas/${v.id}`}
        carregando={carregando}
        reiniciar={filtros}
        rotulo="vendas"
        porPagina={50}
        vazio="Nenhuma venda com esses filtros."
        colunas={[
          { id: 'data', titulo: 'Data', celula: v => <>{dataBR(v.data)}{v.data.slice(0, 7) !== v.competencia.slice(0, 7) && <div className="ui-cel-sub">ref. {competenciaBR(v.competencia)}</div>}</>, largura: '100px', ordenar: (a, b) => a.data.localeCompare(b.data) },
          { id: 'dav', titulo: 'DAV', celula: v => v.dav ?? '—', ocultar: 'celular', largura: '100px' },
          { id: 'cliente', titulo: 'Cliente', celula: v => <span className="ui-cel-txt">{v.cliente}</span>, ocultar: 'tablet', ordenar: (a, b) => a.cliente.localeCompare(b.cliente) },
          { id: 'produto', titulo: 'Produto', celula: v => <><span className="ui-cel-txt">{v.produto}</span><div className="ui-cel-sub">{[grupo(v.grupo_id), v.tipo, v.modalidade && MODALIDADE_ROTULO[v.modalidade]].filter(Boolean).join(' · ') || '—'}</div></> },
          { id: 'consultor', titulo: 'Consultor', celula: v => (v.consultor_id ? <>{consultor(v.consultor_id)}<div className="ui-cel-sub">Unidade {unidade(v.unidade_id)}</div></> : <span className="ui-cel-mudo">—</span>), ocultar: 'celular' },
          { id: 'qtd', titulo: 'Qtd', celula: v => v.quantidade.toLocaleString('pt-BR'), alinhar: 'dir', ocultar: 'tablet' },
          { id: 'fat', titulo: 'Faturamento', celula: v => brl(v.faturamento), alinhar: 'dir', ordenar: (a, b) => a.faturamento - b.faturamento },
          { id: 'lucro', titulo: 'Lucro', alinhar: 'dir', ocultar: 'celular', celula: v => {
            const c = calcularVenda(v)
            if (v.cancelada) return <span className="ui-badge ui-badge-cancelada">Cancelada</span>
            if (faltandoNaVenda(v).length) return <span className="ui-badge ui-badge-agendada" title={`Falta: ${faltandoNaVenda(v).join(', ')}`}>A completar</span>
            if (c.custo_pendente) return <span className="ui-badge ui-badge-aguardando">Custo pendente</span>
            return <>{brl(c.lucro ?? 0)}<div className="ui-cel-sub">{pct(c.lucro_pct)}</div></>
          } },
        ]}
      />
      )}
    </>
  )
}
