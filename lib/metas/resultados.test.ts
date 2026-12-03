import { describe, expect, it } from 'vitest'
import { calcularVenda } from './calculo'
import { montarResultados, resumirResultado } from './resultados'
import type { VendaRow } from './vendas'

const CONSULTORES = [{ id: 'g', nome: 'Gabriel' }, { id: 'a', nome: 'Aderi Agro' }]

let seq = 0
const venda = (p: Partial<VendaRow> = {}): VendaRow => ({
  id: String(++seq), data: '2026-10-05', competencia: '2026-10-01', dav: 'D1', cliente: 'Cliente', cliente_id: null, produto: 'Produto', produto_id: null,
  quantidade: 10, preco_unitario: 100, faturamento: 1000, grupo_id: 1, consultor_id: 'g', unidade_id: 1, modalidade: 'VERDE_AGRO', tipo: 'CONV', cancelada: false,
  custo_unitario: 70, frete_unitario: 2, desconto_unitario: 0, data_pagamento_compra: '2026-10-01', data_recebimento: '2026-10-31', toneladas: null,
  taxa_juros_mensal: 0.022, aliquota_imposto: 0.3, aliquota_imposto_venda: 0.01, fator_comissao: 0.1, cotacao_id: null, importacao_id: null, linha_origem: null, observacao: null,
  cliente_codigo: null, produto_codigo: null, vendedor_codigo: null, created_at: '', ...p,
})

describe('resumirResultado', () => {
  it('lucro bruto − impostos − financeiro − comissão = resultado líquido (lucro da planilha)', () => {
    const v = venda()
    const c = calcularVenda(v)
    const r = resumirResultado([v])
    expect(r.custo_mercadoria).toBeCloseTo(720, 10)
    expect(r.lucro_bruto).toBeCloseTo(280, 10)
    expect(r.financeiro).toBeCloseTo(720 * 30 * 0.022 / 30, 10)
    expect(r.impostos).toBeCloseTo(c.imposto! + c.imposto_venda!, 10)
    expect(r.lucro_bruto - r.impostos - r.financeiro - r.comissao).toBeCloseTo(r.resultado_liquido, 8)
    expect(r.resultado_liquido).toBeCloseTo(c.lucro!, 10)
  })
  it('sem custo conta no faturado, fora do resultado; cancelada não conta', () => {
    const r = resumirResultado([venda(), venda({ faturamento: 500, custo_unitario: null }), venda({ cancelada: true })])
    expect(r).toMatchObject({ qtd_vendas: 2, faturado: 1500, faturamento: 1000, qtd_sem_custo: 1, faturado_sem_custo: 500 })
  })
})

describe('montarResultados', () => {
  const vendas = [
    venda({ consultor_id: 'g' }),
    venda({ consultor_id: 'a', competencia: '2026-11-01', faturamento: 2000, quantidade: 20 }),
    venda({ consultor_id: null }), // a completar
  ]
  it('ranking por resultado líquido, por mês e total', () => {
    const r = montarResultados(vendas, CONSULTORES)
    expect(r.porConsultor.map(c => c.nome)).toEqual(['Aderi Agro', 'Gabriel'])
    expect(r.porMes.map(m => m.id)).toEqual(['2026-10', '2026-11'])
    expect(r.total.resultado_liquido).toBeCloseTo(r.porMes.reduce((s, m) => s + m.resumo.resultado_liquido, 0), 8)
    expect(r.aCompletar).toEqual({ qtd: 1, valor: 1000, competencias: ['2026-10-01'] })
  })
  it('filtro por consultor e por unidade', () => {
    expect(montarResultados(vendas, CONSULTORES, { consultor: 'g' }).porConsultor.map(c => c.id)).toEqual(['g'])
    expect(montarResultados(vendas, CONSULTORES, { unidade: '2' }).total.qtd_vendas).toBe(0)
  })
})
