import { describe, expect, it } from 'vitest'
import { curvaAbc, type VendaAbc } from './curvaAbc'

const v = (cliente: string, faturamento: number, grupo_id: number | null = 1, produto = 'P', data = '2026-01-10'): VendaAbc =>
  ({ cliente, faturamento, grupo_id, produto, quantidade: 1, data, consultor_id: 'c1' })

describe('curvaAbc', () => {
  it('ordena por valor e classifica A/B/C pelo acumulado', () => {
    // total 100: X 70 (0→70% A), Y 15 (70→85% A, começa abaixo de 80), Z 10 (85→95% B), W 5 (95→100% C)
    const r = curvaAbc([v('Y', 15), v('X', 50), v('X', 20), v('Z', 10), v('W', 5)])
    expect(r.total).toBe(100)
    expect(r.clientes.map(c => [c.cliente, c.posicao, c.classe])).toEqual([['X', 1, 'A'], ['Y', 2, 'A'], ['Z', 3, 'B'], ['W', 4, 'C']])
    expect(r.clientes[0].vendas).toBe(2)
    expect(r.clientes[1].acumulado).toBeCloseTo(0.85)
    expect(r.classes.map(c => [c.classe, c.clientes, c.valor])).toEqual([['A', 2, 85], ['B', 1, 10], ['C', 1, 5]])
  })

  it('junta o mesmo cliente com grafia diferente e abre por grupo e produto', () => {
    const r = curvaAbc([v('Faz. Boa ', 30, 1, 'Herbicida X'), v('FAZ.  BOA', 10, 2, 'Foliar Y'), v('faz. boa', 20, 1, 'herbicida x', '2026-03-01')])
    expect(r.clientes).toHaveLength(1)
    const c = r.clientes[0]
    expect(c.valor).toBe(60)
    expect(c.ultima).toBe('2026-03-01')
    expect(c.grupos.map(g => [g.grupo_id, g.valor])).toEqual([[1, 50], [2, 10]])
    expect(c.grupos[0].participacao).toBeCloseTo(50 / 60)
    expect(c.grupos[0].produtos).toEqual([{ produto: 'Herbicida X', quantidade: 2, valor: 50 }])
  })

  it('sem vendas não quebra', () => {
    expect(curvaAbc([])).toEqual({ clientes: [], total: 0, classes: [
      { classe: 'A', clientes: 0, valor: 0, participacao: 0 }, { classe: 'B', clientes: 0, valor: 0, participacao: 0 }, { classe: 'C', clientes: 0, valor: 0, participacao: 0 },
    ] })
  })
})
