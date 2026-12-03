'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import ConfirmDialog from '@/app/admin/_ui/ConfirmDialog'
import { brl } from '@/lib/cotacao'
import { calcularVenda } from '@/lib/metas/calculo'
import type { DadosCadastro } from '@/lib/metas/cadastros'
import { completarEdicao, type CamposEditaveis } from '@/lib/metas/lancamento'
import { MODALIDADES, TIPOS, normalizar } from '@/lib/metas/nomes'
import { vendaDoBanco, type VendaRow } from '@/lib/metas/vendas'
import { classeColuna, copiaDaVenda, CSS_PLANILHA, Linha, montarColunas, num, RolagemLateral, SEM_VALOR, type Opcoes } from '../lancamentos/Planilha'

// A mesma planilha de Lançamentos (todas as colunas da importação, editável na célula e salva
// sozinha), mas sobre as vendas filtradas na tela de Vendas, de qualquer período.

type Status = 'salvando' | 'erro'
const SALVAR_APOS_MS = 700
const POR_VEZ = 200

export default function GradeVendas({ dados, vendas, setVendas, voltar }: {
  dados: DadosCadastro
  vendas: VendaRow[]
  setVendas: React.Dispatch<React.SetStateAction<VendaRow[]>>
  voltar: string
}) {
  const supabase = useMemo(() => createClient(), [])
  const [calculos, setCalculos] = useState(true)
  const [filtrosColuna, setFiltrosColuna] = useState<Record<string, string>>({})
  const [status, setStatus] = useState<Record<string, Status>>({})
  const [limite, setLimite] = useState(POR_VEZ)
  const [excluir, setExcluir] = useState<VendaRow | null>(null)
  const [excluindo, setExcluindo] = useState(false)
  const [erro, setErro] = useState('')
  const gradeRef = useRef<HTMLDivElement>(null)

  const vendasRef = useRef(vendas)
  useEffect(() => { vendasRef.current = vendas }, [vendas])
  const pendentes = useRef(new Map<string, Partial<CamposEditaveis>>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const fertilizantesId = dados.grupos.find(g => normalizar(g.nome) === 'FERTILIZANTES')?.id ?? null
  const opcoes = useMemo<Opcoes>(() => ({
    grupos: dados.grupos.filter(g => g.ativo).map(g => ({ valor: String(g.id), rotulo: g.nome })),
    consultores: dados.consultores.filter(c => c.ativo).map(c => ({ valor: c.id, rotulo: c.nome })),
    modalidades: MODALIDADES.map(m => ({ valor: m.valor, rotulo: m.rotulo })),
    tipos: TIPOS.map(t => ({ valor: t.valor, rotulo: t.rotulo })),
  }), [dados])
  const unidadeDe = useCallback((consultorId: string | null) => dados.consultores.find(c => c.id === consultorId)?.unidade_id ?? null, [dados])

  // Salva o que mudou, agrupado por linha, depois de uma pausa na digitação (igual aos Lançamentos)
  const salvarPendentes = useCallback(async () => {
    timer.current = null
    const fila = [...pendentes.current.entries()]
    pendentes.current.clear()
    if (!fila.length) return
    setStatus(s => ({ ...s, ...Object.fromEntries(fila.map(([id]) => [id, 'salvando' as Status])) }))
    await Promise.all(fila.map(async ([id, campos]) => {
      const { error } = await supabase.from('vendas').update(campos).eq('id', id)
      setStatus(s => {
        const n = { ...s }
        if (error) n[id] = 'erro'
        else if (!pendentes.current.has(id)) delete n[id]
        return n
      })
      if (error) pendentes.current.set(id, { ...campos, ...pendentes.current.get(id) })
    }))
  }, [supabase])

  useEffect(() => {
    const aviso = (e: BeforeUnloadEvent) => { if (pendentes.current.size) e.preventDefault() }
    window.addEventListener('beforeunload', aviso)
    return () => { window.removeEventListener('beforeunload', aviso); if (timer.current) { clearTimeout(timer.current); salvarPendentes() } }
  }, [salvarPendentes])

  const editar = useCallback((id: string, campos: Partial<CamposEditaveis>) => {
    const v = vendasRef.current.find(x => x.id === id)
    if (!v) return
    const patch = completarEdicao(v, campos, fertilizantesId)
    pendentes.current.set(id, { ...pendentes.current.get(id), ...patch })
    setVendas(vs => vs.map(x => {
      if (x.id !== id) return x
      const novo = { ...x, ...patch }
      if ('consultor_id' in patch) novo.unidade_id = unidadeDe(novo.consultor_id) // o trigger faz o mesmo no banco
      return novo
    }))
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(salvarPendentes, SALVAR_APOS_MS)
  }, [fertilizantesId, unidadeDe, salvarPendentes, setVendas])

  const duplicar = useCallback(async (base: VendaRow) => {
    setErro('')
    const { data, error } = await supabase.from('vendas').insert(copiaDaVenda(base)).select('*').single()
    if (error || !data) { setErro(`Não foi possível duplicar a linha. (${error?.message ?? ''})`); return }
    const nova = vendaDoBanco(data)
    setVendas(vs => { const i = vs.findIndex(v => v.id === base.id); return [...vs.slice(0, i + 1), nova, ...vs.slice(i + 1)] })
  }, [supabase, setVendas])
  const pedirExclusao = useCallback((v: VendaRow) => setExcluir(v), [])
  const semSelecao = useCallback(() => {}, [])

  async function confirmarExclusao() {
    if (!excluir) return
    setExcluindo(true)
    const { error } = await supabase.from('vendas').delete().eq('id', excluir.id)
    setExcluindo(false)
    if (error) { setErro('Não foi possível excluir.'); return }
    pendentes.current.delete(excluir.id)
    setVendas(vs => vs.filter(v => v.id !== excluir.id))
    setExcluir(null)
  }

  const colunas = useMemo(() => montarColunas(dados, opcoes), [dados, opcoes])
  const colunasVisiveis = useMemo(() => (calculos ? colunas : colunas.filter(c => !c.calculada)), [colunas, calculos])
  const colunasFiltradas = useMemo(() => colunasVisiveis.filter(c => filtrosColuna[c.id]?.trim()), [colunasVisiveis, filtrosColuna])
  const visiveis = useMemo(() => {
    if (!colunasFiltradas.length) return vendas
    return vendas.filter(v => { const c = calcularVenda(v); return colunasFiltradas.every(col => col.casa(v, c, filtrosColuna[col.id])) })
  }, [vendas, colunasFiltradas, filtrosColuna])
  const mostradas = visiveis.slice(0, limite)

  const t = useMemo(() => {
    const r = { qtd: 0, fat: 0, compra: 0, fin: 0, custo: 0, imposto: 0, impostoVenda: 0, comissao: 0, lucro: 0, ton: 0 }
    for (const v of visiveis) {
      if (v.cancelada) continue
      const c = calcularVenda(v)
      r.qtd += v.quantidade || 0
      r.fat += c.faturamento
      r.ton += v.toneladas ?? 0
      r.compra += c.total_compra ?? 0
      r.fin += c.custo_financeiro ?? 0
      r.custo += c.custo_total ?? 0
      r.imposto += c.imposto ?? 0
      r.impostoVenda += c.imposto_venda ?? 0
      r.comissao += c.comissao ?? 0
      r.lucro += c.lucro ?? 0
    }
    return r
  }, [visiveis])

  // Enter / Shift+Enter: mesma coluna, linha de baixo / de cima (como no Excel)
  function navegar(e: React.KeyboardEvent<HTMLTableSectionElement>) {
    if (e.key !== 'Enter') return
    const alvo = e.target as HTMLElement
    const pos = alvo.dataset.nav
    if (!pos) return
    const [i, col] = pos.split(':').map(Number)
    const prox = gradeRef.current?.querySelector<HTMLElement>(`[data-nav="${i + (e.shiftKey ? -1 : 1)}:${col}"]`)
    if (!prox) return
    e.preventDefault()
    alvo.blur()
    prox.focus()
  }

  const salvando = Object.values(status).includes('salvando')
  const comErro = Object.values(status).filter(s => s === 'erro').length
  const dir = { textAlign: 'right' } as const

  return (
    <>
      <style>{CSS_PLANILHA}</style>
      {erro && <div className="ui-alert ui-alert-erro">{erro}</div>}
      {comErro > 0 && <div className="ui-alert ui-alert-erro">{comErro} linha(s) não foram salvas (marcadas em vermelho). Edite de novo para tentar outra vez, ou recarregue a página.</div>}

      <div className="lc-barra" style={{ marginBottom: '.25rem' }}>
        <span className="ui-hint" style={{ margin: 0 }}>{salvando ? 'Salvando...' : 'Edite direto na célula: salva sozinho.'}</span>
        <label style={{ display: 'flex', gap: '.4rem', alignItems: 'center', fontSize: '.76rem' }}>
          <input type="checkbox" checked={calculos} onChange={e => setCalculos(e.target.checked)} /> Mostrar cálculos (margem, imposto, comissão...)
        </label>
      </div>
      <RolagemLateral alvo={gradeRef} colunaCalculos={calculos ? 'custoTotalUnit' : undefined} />

      <div className="lc-wrap" ref={gradeRef}>
        <table className="lc-tab">
          <thead>
            <tr>
              <th className="lc-fixa" />
              {colunasVisiveis.map(c => <th key={c.id} data-col={c.id} className={classeColuna(c)}>{c.titulo}</th>)}
              <th />
            </tr>
            <tr className="lc-filtros">
              <th className="lc-fixa">
                {colunasFiltradas.length > 0 && <button type="button" className="lc-limpar" title="Limpar filtros das colunas" aria-label="Limpar filtros das colunas" onClick={() => setFiltrosColuna({})}>×</button>}
              </th>
              {colunasVisiveis.map(c => {
                const valor = filtrosColuna[c.id] ?? ''
                const mudar = (s: string) => { setFiltrosColuna(f => ({ ...f, [c.id]: s })); setLimite(POR_VEZ) }
                const cls = `lc-filtro${valor.trim() ? ' ativo' : ''}`
                return (
                  <th key={c.id} className={classeColuna(c)}>
                    {c.opcoes ? (
                      <select className={cls} value={valor} onChange={e => mudar(e.target.value)} aria-label={`Filtrar ${c.titulo}`}>
                        <option value="">Todos</option>
                        <option value={SEM_VALOR}>(em branco)</option>
                        {c.opcoes.map(o => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
                      </select>
                    ) : (
                      <input className={cls} size={1} value={valor} onChange={e => mudar(e.target.value)} placeholder="Filtrar" aria-label={`Filtrar ${c.titulo}`}
                        title={c.num ? 'Digite um valor ou use >, <, = (ex.: >1000)' : undefined} />
                    )}
                  </th>
                )
              })}
              <th />
            </tr>
          </thead>
          <tbody onKeyDown={navegar}>
            {mostradas.map((v, i) => (
              <Linha
                key={v.id} v={v} i={i} voltar={voltar} status={status[v.id]} selecionada={false} semSelecao calculos={calculos}
                fertilizantesId={fertilizantesId} opcoes={opcoes} onEditar={editar} onSelecionar={semSelecao} onDuplicar={duplicar} onExcluir={pedirExclusao}
              />
            ))}
            {!visiveis.length && (
              <tr><td colSpan={40} style={{ padding: '2rem', textAlign: 'center', color: 'var(--texto-3)' }}>
                {vendas.length ? 'Nenhuma linha com esse filtro.' : 'Nenhuma venda com esses filtros.'}
              </td></tr>
            )}
          </tbody>
          {visiveis.length > 0 && (
            <tfoot>
              <tr>
                <td className="lc-fixa" /><td colSpan={4}>Total ({visiveis.length} linha(s){visiveis.length !== vendas.length ? ' filtradas' : ''})</td>
                <td style={dir}>{t.qtd.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}</td><td />
                <td style={dir}>{num(t.fat)}</td>
                <td colSpan={11} /><td style={dir}>{t.ton ? t.ton.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) : ''}</td>
                {calculos && <>
                  <td /><td style={dir}>{num(t.compra)}</td><td /><td style={dir}>{num(t.fin)}</td>
                  <td style={dir}>{num(t.custo)}</td><td colSpan={2} /><td style={dir}>{num(t.imposto)}</td><td style={dir}>{num(t.impostoVenda)}</td>
                  <td colSpan={4} /><td style={dir}>{num(t.comissao)}</td><td style={dir}>{num(t.lucro)}</td><td />
                </>}
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {visiveis.length > limite && (
        <div style={{ textAlign: 'center', margin: '.75rem 0' }}>
          <button className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => setLimite(l => l + POR_VEZ)}>
            Mostrar mais {Math.min(POR_VEZ, visiveis.length - limite)} (de {visiveis.length - limite} restantes)
          </button>
        </div>
      )}
      <div className="lc-legenda">
        <span><i className="lc-dot ok" /> completa</span>
        <span><i className="lc-dot falta" /> a completar</span>
        <span><i className="lc-dot custo" /> custo pendente</span>
        <span>Os totais somam todas as linhas filtradas, mesmo as que ainda não apareceram</span>
        <span>Shift + roda do mouse também anda para o lado</span>
      </div>

      <ConfirmDialog
        aberto={!!excluir}
        titulo="Excluir esta linha?"
        confirmarTexto="Excluir"
        perigo
        carregando={excluindo}
        onConfirmar={confirmarExclusao}
        onCancelar={() => setExcluir(null)}
      >
        {excluir && `${excluir.cliente} · ${excluir.produto} (${brl(excluir.faturamento)}) sai do sistema. `}Para manter o histórico, prefira cancelar (o ícone de bloqueio na linha).
      </ConfirmDialog>
    </>
  )
}
