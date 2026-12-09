'use client'

import { Fragment, useMemo, useState } from 'react'
import { brl } from '@/lib/cotacao'
import { dataBR } from '@/lib/csv'
import { LIMITE_A, LIMITE_B, type ClasseAbc, type ClienteAbc, type ResumoClasse } from '@/lib/metas/curvaAbc'
import { pct } from './Comum'

// Ranking dos maiores clientes do período em curva ABC. Clicar no cliente abre o que ele
// comprou por grupo (defensivos, foliares, fertilizantes...) e, dentro do grupo, por produto.

const CLASSE: Record<ClasseAbc, { cor: string; fundo: string; texto: string; desc: string }> = {
  A: { cor: '#1a7f4b', fundo: '#e5f2ea', texto: '#14633a', desc: `primeiros ${LIMITE_A * 100}% do faturamento` },
  B: { cor: '#E67E22', fundo: '#fdf0e3', texto: '#a3530d', desc: `de ${LIMITE_A * 100}% a ${LIMITE_B * 100}%` },
  C: { cor: '#8f978f', fundo: '#f2f1ee', texto: '#5d655d', desc: `últimos ${Math.round((1 - LIMITE_B) * 100)}%` },
}
const POR_VEZ = 30

function IconChevron({ aberto }: { aberto: boolean }) {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" style={{ transform: aberto ? 'rotate(90deg)' : undefined, transition: 'transform .15s' }}><polyline points="9 18 15 12 9 6" /></svg>
}

function SeloClasse({ classe }: { classe: ClasseAbc }) {
  const c = CLASSE[classe]
  return <span className="abc-selo" style={{ background: c.fundo, color: c.texto }}>{classe}</span>
}

// Filtros do painel mudaram: quem usa troca a key e a lista volta ao começo
export default function CurvaAbcClientes({ curva, periodo, nomeGrupo, nomeConsultor }: {
  curva: { clientes: ClienteAbc[]; total: number; classes: ResumoClasse[] }
  periodo: string
  nomeGrupo: (id: number | null) => string
  nomeConsultor: (id: string) => string
}) {
  const [classe, setClasse] = useState<ClasseAbc | ''>('')
  const [busca, setBusca] = useState('')
  const [aberto, setAberto] = useState<string | null>(null)
  const [limite, setLimite] = useState(POR_VEZ)

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase('pt-BR')
    return curva.clientes.filter(c => (!classe || c.classe === classe) && (!termo || c.cliente.toLocaleLowerCase('pt-BR').includes(termo)))
  }, [curva, classe, busca])
  const mostrados = visiveis.slice(0, limite)

  return (
    <div className="ui-card" style={{ marginBottom: '1.25rem' }}>
      <style>{`
        .abc-classes{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:.6rem;padding:0 1rem .8rem}
        .abc-classe{text-align:left;background:#fff;border:1px solid #eae5de;border-radius:10px;padding:.6rem .75rem;cursor:pointer;font:inherit;color:#162a1e}
        .abc-classe:hover{border-color:#cfc8bd}
        .abc-classe.ativo{border-color:var(--laranja);box-shadow:0 0 0 2px var(--laranja-suave)}
        .abc-classe .t{display:flex;align-items:center;gap:.4rem;font-size:.74rem;font-weight:600}
        .abc-classe .v{font-size:1rem;font-weight:700;margin-top:.2rem}
        .abc-classe .s{font-size:.68rem;color:#8f978f}
        .abc-selo{display:inline-flex;align-items:center;justify-content:center;min-width:1.35rem;height:1.35rem;border-radius:6px;font-size:.7rem;font-weight:700}
        .abc-linha{cursor:pointer}
        .abc-linha:hover td{background:#faf8f5}
        .abc-linha.aberta td{background:#f7f4ef}
        .abc-cli{display:inline-flex;align-items:center;gap:.45rem;white-space:normal;text-align:left}
        .abc-acum{display:inline-flex;align-items:center;gap:.45rem}
        .abc-acum .b{width:60px;height:6px;border-radius:3px;background:#f2efea;overflow:hidden}
        .abc-acum .b span{display:block;height:100%}
        .abc-det td{background:#fbfaf7;padding:.2rem .6rem .9rem 2.2rem !important;text-align:left !important;white-space:normal !important}
        .abc-det-sub{font-size:.7rem;color:#8f978f;margin:.35rem 0 .6rem}
        .abc-grupo{margin-bottom:.7rem}
        .abc-grupo-top{display:grid;grid-template-columns:minmax(120px,200px) 1fr auto auto;gap:.75rem;align-items:center;font-size:.76rem;font-weight:600}
        .abc-grupo-top .b{height:8px;border-radius:4px;background:#f2efea;overflow:hidden}
        .abc-grupo-top .b span{display:block;height:100%;background:#1a7f4b;border-radius:4px}
        .abc-prod{display:grid;grid-template-columns:1fr auto auto;gap:.75rem;font-size:.72rem;color:#4b544b;padding:.15rem 0 .15rem 1rem;border-bottom:1px dashed #efebe4;max-width:720px}
        .abc-prod span:not(:first-child){text-align:right;font-variant-numeric:tabular-nums}
      `}</style>
      <div className="ui-card-header" style={{ flexWrap: 'wrap' }}>
        <div>
          <div className="ui-card-title">Curva ABC de clientes</div>
          <div className="ui-hint">Maiores clientes por valor em {periodo}. Clique no cliente para ver o que ele comprou por grupo.</div>
        </div>
        <input className="ui-input ui-input-sm" style={{ width: 200 }} placeholder="Buscar cliente" value={busca} onChange={e => setBusca(e.target.value)} />
      </div>

      <div className="abc-classes">
        {curva.classes.map(r => (
          <button key={r.classe} type="button" className={`abc-classe${classe === r.classe ? ' ativo' : ''}`} onClick={() => setClasse(c => (c === r.classe ? '' : r.classe))} title={classe === r.classe ? 'Mostrar todas as classes' : `Mostrar só a classe ${r.classe}`}>
            <div className="t"><SeloClasse classe={r.classe} /> Classe {r.classe} · {r.clientes} cliente(s)</div>
            <div className="v">{brl(r.valor)}</div>
            <div className="s">{pct(r.participacao)} do total · {CLASSE[r.classe].desc}</div>
          </button>
        ))}
      </div>

      <div style={{ overflowX: 'auto', padding: '0 .8rem .4rem' }}>
        <table className="mt-tabela">
          <thead>
            <tr><th>#</th><th style={{ textAlign: 'left' }}>Cliente</th><th>Classe</th><th>Valor</th><th>% do total</th><th>% acumulado</th><th>Vendas</th></tr>
          </thead>
          <tbody>
            {mostrados.map(c => {
              const ab = aberto === c.chave
              return (
                <Fragment key={c.chave}>
                  <tr className={`abc-linha${ab ? ' aberta' : ''}`} onClick={() => setAberto(ab ? null : c.chave)} aria-expanded={ab}>
                    <td>{c.posicao}</td>
                    <td style={{ textAlign: 'left' }}><span className="abc-cli"><IconChevron aberto={ab} /> {c.cliente}</span></td>
                    <td style={{ textAlign: 'center' }}><SeloClasse classe={c.classe} /></td>
                    <td><strong>{brl(c.valor)}</strong></td>
                    <td>{pct(c.participacao, 2)}</td>
                    <td><span className="abc-acum"><span className="b"><span style={{ width: `${Math.min(100, c.acumulado * 100)}%`, background: CLASSE[c.classe].cor }} /></span>{pct(c.acumulado)}</span></td>
                    <td>{c.vendas}</td>
                  </tr>
                  {ab && (
                    <tr className="abc-det">
                      <td colSpan={7}>
                        <div className="abc-det-sub">
                          {c.consultores.length > 0 && <>Consultor: {c.consultores.map(nomeConsultor).join(', ')} · </>}
                          Última venda {dataBR(c.ultima)}
                        </div>
                        {c.grupos.map(g => (
                          <div key={String(g.grupo_id)} className="abc-grupo">
                            <div className="abc-grupo-top">
                              <span>{nomeGrupo(g.grupo_id)}</span>
                              <span className="b"><span style={{ width: `${g.participacao * 100}%` }} /></span>
                              <span>{brl(g.valor)}</span>
                              <span style={{ minWidth: 48, textAlign: 'right' }}>{pct(g.participacao)}</span>
                            </div>
                            {g.produtos.map(p => (
                              <div key={p.produto} className="abc-prod">
                                <span>{p.produto}</span>
                                <span>{p.quantidade.toLocaleString('pt-BR', { maximumFractionDigits: 3 })} un.</span>
                                <span>{brl(p.valor)}</span>
                              </div>
                            ))}
                          </div>
                        ))}
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
            {!visiveis.length && <tr><td colSpan={7} style={{ textAlign: 'center', color: '#8f978f' }}>Nenhum cliente nesse período.</td></tr>}
          </tbody>
          {curva.clientes.length > 0 && (
            <tfoot><tr><td /><td style={{ textAlign: 'left' }}>Total ({curva.clientes.length} clientes)</td><td /><td>{brl(curva.total)}</td><td>{pct(1)}</td><td /><td>{curva.clientes.reduce((s, c) => s + c.vendas, 0)}</td></tr></tfoot>
          )}
        </table>
      </div>
      {visiveis.length > limite && (
        <div style={{ textAlign: 'center', padding: '0 0 1rem' }}>
          <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => setLimite(l => l + POR_VEZ)}>
            Mostrar mais ({visiveis.length - limite} restantes)
          </button>
        </div>
      )}
    </div>
  )
}
