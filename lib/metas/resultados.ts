import { calcularVenda } from './calculo'
import { vendaCompleta, type VendaRow } from './vendas'

// Resultados (DRE simplificada) por período, por consultor e geral.
// Mesmo critério das comissões e do painel: canceladas e vendas a completar ficam fora;
// venda sem custo conta no faturado, mas não entra nas contas de resultado até ter custo.
//
//   Faturamento (com custo)
// − Custo da mercadoria (compra + frete + desconto, como na planilha AD)
// = Lucro bruto
// − Impostos (sobre o lucro + sobre a venda)
// − Financeiro (custo do prazo entre pagar o fornecedor e receber; negativo = ganho)
// − Comissão
// = Resultado líquido  (igual ao "lucro" da planilha)

export type ResumoResultado = {
  qtd_vendas: number
  faturado: number              // tudo, com e sem custo
  qtd_sem_custo: number
  faturado_sem_custo: number
  faturamento: number           // só com custo: base das contas abaixo
  custo_mercadoria: number
  lucro_bruto: number
  imposto_lucro: number
  imposto_venda: number
  impostos: number
  financeiro: number
  comissao: number
  resultado_liquido: number
  margem_bruta: number | null
  margem_liquida: number | null // resultado líquido ÷ faturamento com custo
}

export type LinhaResultado = { id: string; nome: string; resumo: ResumoResultado }

export type Resultados = {
  total: ResumoResultado
  porConsultor: LinhaResultado[]   // ordem do ranking: maior resultado líquido primeiro
  porMes: LinhaResultado[]         // id = AAAA-MM
  aCompletar: { qtd: number; valor: number; competencias: string[] }
}

const div = (a: number, b: number) => (b ? a / b : null)

export function resumirResultado(vendas: VendaRow[]): ResumoResultado {
  const r = { qtd_vendas: 0, faturado: 0, qtd_sem_custo: 0, faturado_sem_custo: 0, faturamento: 0, custo_mercadoria: 0, imposto_lucro: 0, imposto_venda: 0, financeiro: 0, comissao: 0, resultado_liquido: 0 }
  for (const v of vendas) {
    if (v.cancelada) continue
    const c = calcularVenda(v)
    r.qtd_vendas++
    r.faturado += c.faturamento
    if (c.custo_pendente) { r.qtd_sem_custo++; r.faturado_sem_custo += c.faturamento; continue }
    r.faturamento += c.faturamento
    r.custo_mercadoria += c.total_compra ?? 0
    r.imposto_lucro += c.imposto ?? 0
    r.imposto_venda += c.imposto_venda ?? 0
    r.financeiro += c.custo_financeiro ?? 0
    r.comissao += c.comissao ?? 0
    r.resultado_liquido += c.lucro ?? 0
  }
  const lucro_bruto = r.faturamento - r.custo_mercadoria
  return {
    ...r,
    lucro_bruto,
    impostos: r.imposto_lucro + r.imposto_venda,
    margem_bruta: div(lucro_bruto, r.faturamento),
    margem_liquida: div(r.resultado_liquido, r.faturamento),
  }
}

export function montarResultados(vendas: VendaRow[], consultores: { id: string; nome: string }[], f: { consultor?: string; unidade?: string } = {}): Resultados {
  const ativas = vendas.filter(v => !v.cancelada && (!f.unidade || v.unidade_id === Number(f.unidade) || v.unidade_id == null))
  const completas = ativas.filter(v => vendaCompleta(v) && (!f.unidade || v.unidade_id === Number(f.unidade)) && (!f.consultor || v.consultor_id === f.consultor))
  const pendentes = ativas.filter(v => !vendaCompleta(v))

  const agrupar = (chave: (v: VendaRow) => string) => {
    const m = new Map<string, VendaRow[]>()
    for (const v of completas) m.set(chave(v), [...(m.get(chave(v)) ?? []), v])
    return [...m]
  }

  return {
    total: resumirResultado(completas),
    porConsultor: agrupar(v => v.consultor_id!)
      .map(([id, lista]) => ({ id, nome: consultores.find(c => c.id === id)?.nome ?? 'Consultor não cadastrado', resumo: resumirResultado(lista) }))
      .sort((a, b) => b.resumo.resultado_liquido - a.resumo.resultado_liquido || a.nome.localeCompare(b.nome, 'pt-BR')),
    porMes: agrupar(v => v.competencia.slice(0, 7))
      .map(([id, lista]) => ({ id, nome: id, resumo: resumirResultado(lista) }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    aCompletar: {
      qtd: pendentes.length,
      valor: pendentes.reduce((s, v) => s + v.faturamento, 0),
      competencias: [...new Set(pendentes.map(v => v.competencia))].sort(),
    },
  }
}
