'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import ConfirmDialog from '@/app/admin/_ui/ConfirmDialog'
import { brl } from '@/lib/cotacao'
import { dataBR } from '@/lib/csv'
import { normalizar } from '@/lib/metas/nomes'
import { assinatura, maisUsadoPrimeiro, MOTIVO_ROTULO, sugerirGrupos, type ClienteVendas, type GrupoSugerido } from '@/lib/metas/clientes'

// Padronizar clientes: o mesmo cliente aparece com nomes diferentes nas vendas (ERP, planilha de
// cada consultor). Junta os nomes num só: as vendas antigas mudam e as próximas importações já
// entram com o nome oficial (trigger no banco). Pode desfazer.

const CHAVE_IGNORADOS = 'metas.clientes.naoSaoOMesmo'
type Mapa = { texto_original: string; valor: string }

export default function PadronizarClientesPage() {
  const supabase = useMemo(() => createClient(), [])
  const [clientes, setClientes] = useState<ClienteVendas[] | null>(null)
  const [mapas, setMapas] = useState<Mapa[]>([])
  const [ignorados, setIgnorados] = useState<string[]>([])
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [desfazer, setDesfazer] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  const [selecionados, setSelecionados] = useState<string[]>([])
  const [nomeManual, setNomeManual] = useState('')

  const carregar = useCallback(async () => {
    const [c, m] = await Promise.all([
      supabase.rpc('clientes_das_vendas'),
      supabase.from('mapeamento_nomes').select('texto_original, valor').eq('tipo', 'cliente'),
    ])
    if (c.error || m.error) {
      setErro('Não foi possível carregar os clientes. Se a tela é nova, falta rodar a migration 20261211090000_padronizar_clientes.sql no Supabase.')
      return
    }
    setClientes((c.data ?? []).map((x: Record<string, unknown>) => ({
      cliente: String(x.cliente), vendas: Number(x.vendas), faturamento: Number(x.faturamento), ultima: (x.ultima as string | null) ?? null, codigos: (x.codigos as string[]) ?? [],
    })))
    setMapas((m.data ?? []) as Mapa[])
  }, [supabase])

  useEffect(() => {
    const t = setTimeout(() => {
      carregar()
      try { setIgnorados(JSON.parse(localStorage.getItem(CHAVE_IGNORADOS) ?? '[]')) } catch { /* ignora */ }
    }, 0)
    return () => clearTimeout(t)
  }, [carregar])

  const grupos = useMemo(() => (clientes ? sugerirGrupos(clientes).filter(g => !ignorados.includes(g.chave)) : []), [clientes, ignorados])

  function ignorar(g: GrupoSugerido) {
    const novos = [...ignorados, g.chave]
    setIgnorados(novos)
    localStorage.setItem(CHAVE_IGNORADOS, JSON.stringify(novos))
  }

  async function juntar(nomes: string[], oficial: string) {
    if (nomes.length < 1 || !oficial.trim()) return false
    setSalvando(true); setErro(''); setAviso('')
    const { data, error } = await supabase.rpc('padronizar_clientes', { nomes, oficial: oficial.trim() })
    setSalvando(false)
    if (error) { setErro(`Não foi possível juntar os clientes. (${error.message})`); return false }
    setAviso(`${nomes.length} nome(s) agora são "${oficial.trim()}". ${data ?? 0} venda(s) atualizada(s). As próximas importações já entram com esse nome.`)
    await carregar()
    return true
  }

  async function confirmarDesfazer() {
    if (!desfazer) return
    setSalvando(true); setErro(''); setAviso('')
    const { data, error } = await supabase.rpc('desfazer_padronizacao_cliente', { oficial: desfazer })
    setSalvando(false)
    if (error) { setErro(`Não foi possível desfazer. (${error.message})`); return }
    setAviso(`"${desfazer}" desfeito: ${data ?? 0} venda(s) voltaram ao nome original.`)
    setDesfazer(null)
    await carregar()
  }

  // Nomes já padronizados, agrupados pelo nome oficial
  const padronizados = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const x of mapas) if (x.texto_original !== normalizar(x.valor)) m.set(x.valor, [...(m.get(x.valor) ?? []), x.texto_original])
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
  }, [mapas])

  const termo = normalizar(busca)
  const lista = useMemo(() => (clientes ?? []).filter(c => !termo || normalizar(c.cliente).includes(termo) || c.codigos.some(x => x.includes(busca.trim()))), [clientes, termo, busca])
  const selecao = (clientes ?? []).filter(c => selecionados.includes(c.cliente)).sort(maisUsadoPrimeiro)

  function alternar(nome: string) {
    if (!selecionados.length) setNomeManual(nome)
    setSelecionados(selecionados.includes(nome) ? selecionados.filter(x => x !== nome) : [...selecionados, nome])
  }

  return (
    <>
      <div className="ui-page-header">
        <div>
          <div className="ui-title">Padronizar clientes</div>
          <div className="ui-sub">Junte os nomes diferentes do mesmo cliente num nome só. As vendas já lançadas mudam e as próximas importações entram com o nome certo.</div>
        </div>
        <div className="ui-header-actions">
          <Link href="/admin/metas/vendas" className="ui-btn ui-btn-secondary">Voltar para vendas</Link>
        </div>
      </div>

      {erro && <div className="ui-alert ui-alert-erro">{erro}</div>}
      {aviso && <div className="ui-alert ui-alert-ok">{aviso}</div>}

      {!clientes ? (!erro && <div className="ui-skeleton" style={{ height: 360 }} />) : (
        <>
          <div className="ui-card ui-card-pad" style={{ marginBottom: '1.25rem' }}>
            <div className="ui-card-title">Parecem ser o mesmo cliente ({grupos.length})</div>
            <div className="ui-hint" style={{ marginBottom: '.75rem' }}>
              Sugestões pelo código do cliente no ERP e por nomes quase iguais. Marque o nome que fica (ou digite outro), desmarque quem não é o mesmo e clique em Juntar.
            </div>
            {!grupos.length && <div className="ui-hint">Nenhuma sugestão. Se ainda tiver cliente repetido, junte na lista de baixo.</div>}
            {grupos.map(g => <GrupoCard key={g.chave} grupo={g} salvando={salvando} onJuntar={juntar} onIgnorar={() => ignorar(g)} />)}
            {ignorados.length > 0 && (
              <button type="button" className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => { setIgnorados([]); localStorage.removeItem(CHAVE_IGNORADOS) }}>
                Mostrar de novo as {ignorados.length} sugestão(ões) marcadas como “não são o mesmo”
              </button>
            )}
          </div>

          <div className="ui-card ui-card-pad" style={{ marginBottom: '1.25rem' }}>
            <div className="ui-card-title">Todos os clientes ({clientes.length})</div>
            <div className="ui-hint" style={{ marginBottom: '.75rem' }}>Para juntar à mão: busque, marque os nomes do mesmo cliente e escolha o nome oficial.</div>
            <input className="ui-input ui-input-sm" style={{ maxWidth: 320, marginBottom: '.75rem' }} placeholder="Buscar cliente ou código" value={busca} onChange={e => setBusca(e.target.value)} />

            {selecao.length > 0 && (
              <div className="pc-barra">
                <span><b>{selecao.length}</b> marcado(s): {selecao.map(c => c.cliente).join(' · ')}</span>
                <NomeOficial valor={nomeManual} onMudar={setNomeManual} opcoes={selecao.map(c => c.cliente)} />
                <button className="ui-btn ui-btn-primary ui-btn-sm" disabled={salvando || selecao.length < 2 || !nomeManual.trim()}
                  onClick={async () => { if (await juntar(selecao.map(c => c.cliente), nomeManual)) { setSelecionados([]); setNomeManual('') } }}>
                  Juntar
                </button>
                <button className="ui-btn ui-btn-ghost ui-btn-sm" onClick={() => { setSelecionados([]); setNomeManual('') }}>Limpar</button>
              </div>
            )}

            <div className="pc-lista">
              <table className="pc-tab">
                <thead><tr><th /><th>Cliente</th><th>Código ERP</th><th className="dir">Vendas</th><th className="dir">Faturamento</th><th>Última</th></tr></thead>
                <tbody>
                  {lista.slice(0, 300).map(c => (
                    <tr key={c.cliente} className={selecionados.includes(c.cliente) ? 'sel' : ''} onClick={() => alternar(c.cliente)}>
                      <td><input type="checkbox" checked={selecionados.includes(c.cliente)} onChange={() => alternar(c.cliente)} onClick={e => e.stopPropagation()} aria-label={`Marcar ${c.cliente}`} /></td>
                      <td>{c.cliente}</td>
                      <td>{c.codigos.join(', ') || '—'}</td>
                      <td className="dir">{c.vendas}</td>
                      <td className="dir">{brl(c.faturamento)}</td>
                      <td>{c.ultima ? dataBR(c.ultima) : '—'}</td>
                    </tr>
                  ))}
                  {!lista.length && <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--texto-3)' }}>Nenhum cliente.</td></tr>}
                </tbody>
              </table>
            </div>
            {lista.length > 300 && <div className="ui-hint">Mostrando 300 de {lista.length}. Use a busca para achar os outros.</div>}
          </div>

          <div className="ui-card ui-card-pad">
            <div className="ui-card-title">Já padronizados ({padronizados.length})</div>
            <div className="ui-hint" style={{ marginBottom: '.75rem' }}>Quando chega uma venda com um desses nomes, ela entra com o nome oficial.</div>
            {!padronizados.length && <div className="ui-hint">Nenhum ainda.</div>}
            {padronizados.map(([oficial, grafias]) => (
              <div key={oficial} className="pc-pad">
                <div><b>{oficial}</b><div className="ui-cel-sub">também chega como: {grafias.join(' · ')}</div></div>
                <button className="ui-btn ui-btn-ghost ui-btn-sm" disabled={salvando} onClick={() => setDesfazer(oficial)}>Desfazer</button>
              </div>
            ))}
          </div>
        </>
      )}

      <ConfirmDialog
        aberto={!!desfazer}
        titulo="Desfazer esta padronização?"
        confirmarTexto="Desfazer"
        carregando={salvando}
        onConfirmar={confirmarDesfazer}
        onCancelar={() => setDesfazer(null)}
      >
        As vendas de “{desfazer}” voltam ao nome com que foram lançadas, e as próximas importações deixam de trocar o nome.
      </ConfirmDialog>

      <style>{`
        .pc-grupo { border: 1px solid var(--borda, #e3e6e3); border-radius: 10px; padding: .75rem .9rem; margin-bottom: .75rem; }
        .pc-grupo table, .pc-tab { width: 100%; border-collapse: collapse; font-size: .82rem; }
        .pc-grupo td, .pc-tab td, .pc-tab th { padding: .35rem .5rem; border-bottom: 1px solid var(--borda, #eef0ee); text-align: left; }
        .pc-tab th { font-size: .72rem; text-transform: uppercase; color: var(--texto-3, #8f978f); position: sticky; top: 0; background: var(--fundo-card, #fff); }
        .pc-grupo .dir, .pc-tab .dir { text-align: right; }
        .pc-grupo tr.fora td { opacity: .45; }
        .pc-motivos { display: flex; gap: .4rem; flex-wrap: wrap; margin-bottom: .4rem; }
        .pc-acoes, .pc-barra { display: flex; gap: .6rem; align-items: center; flex-wrap: wrap; margin-top: .6rem; }
        .pc-barra { background: var(--fundo-2, #f5f7f5); border-radius: 8px; padding: .6rem .75rem; margin: 0 0 .75rem; font-size: .82rem; }
        .pc-lista { max-height: 480px; overflow: auto; }
        .pc-tab tbody tr { cursor: pointer; }
        .pc-tab tbody tr:hover, .pc-tab tr.sel { background: var(--fundo-2, #f5f7f5); }
        .pc-pad { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: .5rem 0; border-bottom: 1px solid var(--borda, #eef0ee); font-size: .85rem; }
      `}</style>
    </>
  )
}

function NomeOficial({ valor, onMudar, opcoes }: { valor: string; onMudar: (s: string) => void; opcoes: string[] }) {
  const id = 'nomes-' + assinatura(opcoes).replace(/[^A-Z0-9]/g, '').slice(0, 40)
  return (
    <label style={{ display: 'flex', gap: '.4rem', alignItems: 'center', fontSize: '.8rem' }}>
      Nome oficial:
      <input className="ui-input ui-input-sm" style={{ width: 280 }} value={valor} onChange={e => onMudar(e.target.value)} list={id} />
      <datalist id={id}>{opcoes.map(o => <option key={o} value={o} />)}</datalist>
    </label>
  )
}

function GrupoCard({ grupo, salvando, onJuntar, onIgnorar }: {
  grupo: GrupoSugerido
  salvando: boolean
  onJuntar: (nomes: string[], oficial: string) => Promise<boolean>
  onIgnorar: () => void
}) {
  const [fora, setFora] = useState<string[]>([])
  const [oficial, setOficial] = useState(grupo.clientes[0].cliente)
  const dentro = grupo.clientes.filter(c => !fora.includes(c.cliente))
  const total = dentro.reduce((s, c) => s + c.faturamento, 0)

  return (
    <div className="pc-grupo">
      <div className="pc-motivos">{grupo.motivos.map(m => <span key={m} className="ui-badge ui-badge-neutro">{MOTIVO_ROTULO[m]}</span>)}</div>
      <table>
        <tbody>
          {grupo.clientes.map(c => {
            const incluido = !fora.includes(c.cliente)
            return (
              <tr key={c.cliente} className={incluido ? '' : 'fora'}>
                <td style={{ width: 28 }}>
                  <input type="checkbox" checked={incluido} title="É o mesmo cliente" aria-label={`${c.cliente} é o mesmo cliente`}
                    onChange={() => setFora(f => (incluido ? [...f, c.cliente] : f.filter(x => x !== c.cliente)))} />
                </td>
                <td style={{ width: 28 }}>
                  <input type="radio" name={`oficial-${grupo.chave}`} checked={oficial === c.cliente} disabled={!incluido} title="Usar este nome" aria-label={`Usar o nome ${c.cliente}`} onChange={() => setOficial(c.cliente)} />
                </td>
                <td>{c.cliente}</td>
                <td>{c.codigos.length ? `cód. ${c.codigos.join(', ')}` : ''}</td>
                <td className="dir">{c.vendas} venda(s)</td>
                <td className="dir">{brl(c.faturamento)}</td>
                <td className="dir">{c.ultima ? dataBR(c.ultima) : ''}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <div className="pc-acoes">
        <NomeOficial valor={oficial} onMudar={setOficial} opcoes={grupo.clientes.map(c => c.cliente)} />
        <button className="ui-btn ui-btn-primary ui-btn-sm" disabled={salvando || dentro.length < 2 || !oficial.trim()} onClick={() => onJuntar(dentro.map(c => c.cliente), oficial)}>
          Juntar {dentro.length} nomes ({brl(total)})
        </button>
        <button className="ui-btn ui-btn-ghost ui-btn-sm" disabled={salvando} onClick={onIgnorar}>Não são o mesmo cliente</button>
      </div>
    </div>
  )
}
