import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import fs from 'node:fs'
import path from 'node:path'
import { calcularVenda, PARAMETROS_VENDA_PADRAO } from './calculo'
import { celula, numero } from './importacao/celulas'
import { planilhaAd } from './importacao/planilhaAd'
import { resolverLeitura, type Cadastros } from './importacao/resolver'

// Confere o cálculo de cada venda com as colunas da planilha mensal AD:
// U custo financeiro, AB imposto, AI comissão, AM lucro.
const PASTA = path.resolve(import.meta.dirname, '../../docs/planilhas')
const temPlanilhas = fs.existsSync(path.join(PASTA, '001 - JANEIRO - 2026 AD.xlsx'))

// Linhas com valor digitado à mão por cima da fórmula na planilha
const EXCECOES = new Set([
  '006 L30', // comissão zerada à mão (AI = 0)
  '006 L43', // custo unitário total digitado (P = 158,42 em vez de M + N + O)
])

const NOMES = ['Aderi Agro', 'Gabriel', 'Gilvan', 'João Victor', 'Fabrício']
const CAD: Cadastros = {
  consultores: NOMES.map(n => ({ valor: n, rotulo: n })),
  grupos: ['Defensivos', 'Diversos', 'Fertilizantes', 'Foliares', 'Sementes'].map((g, i) => ({ valor: String(i + 1), rotulo: g })),
  mapeamentos: ([
    ['consultor', 'GILVAM', 'Gilvan'], ['consultor', 'JOAO', 'João Victor'], ['consultor', 'ADERI', 'Aderi Agro'],
    ['consultor', 'ADERI - BALCAO', 'Aderi Agro'], ['consultor', 'FABRICIO', 'Fabrício'],
    ['grupo', 'FOLIAR', '4'], ['modalidade', 'VENDA DIREYA', 'VENDA_DIRETA'], ['tipo', 'CV', 'CONV'],
  ] as const).map(([tipo, texto_original, valor]) => ({ tipo, texto_original, valor })),
}

describe.skipIf(!temPlanilhas)('cálculo × planilhas mensais, linha a linha', () => {
  it('custo financeiro, imposto, comissão e lucro batem ao centavo', async () => {
    const divergentes: string[] = []
    let conferidas = 0
    const arquivos = fs.readdirSync(PASTA).filter(f => /^00\d .*AD\.xlsx$/.test(f) && !f.includes('(1)')).sort()
    for (const f of arquivos) {
      const wb = new ExcelJS.Workbook()
      await wb.xlsx.readFile(path.join(PASTA, f))
      const ws = wb.worksheets[0]
      for (const { venda: v } of resolverLeitura(planilhaAd.ler(wb, f), CAD, { ...PARAMETROS_VENDA_PADRAO, aliquota_imposto_venda: 0 }).validas) {
        const c = calcularVenda(v)
        const id = `${f.slice(0, 3)} L${v.linha_origem}`
        if (c.custo_pendente || EXCECOES.has(id)) continue
        conferidas++
        const pares: [string, number, number][] = [
          ['fin', c.custo_financeiro!, numero(celula(ws, v.linha_origem, 21)) ?? 0],
          ['imp', c.imposto!, numero(celula(ws, v.linha_origem, 28)) ?? 0],
          ['com', c.comissao!, numero(celula(ws, v.linha_origem, 35)) ?? 0],
          ['luc', c.lucro!, numero(celula(ws, v.linha_origem, 39)) ?? 0],
        ]
        const ruins = pares.filter(([, a, b]) => Math.abs(a - b) > 0.01)
        if (ruins.length) divergentes.push(`${id}: ${ruins.map(([k, a, b]) => `${k} ${a.toFixed(2)}≠${b.toFixed(2)}`).join(' ')}`)
      }
    }
    expect(conferidas).toBeGreaterThan(600)
    expect(divergentes).toEqual([])
  }, 120_000)
})

// Nov/26 em diante: coluna P "TOTAL" inserida e o par do imposto sobre a venda (1%) em AB/AC,
// o que desloca tudo à direita. A importação acha as colunas pelo cabeçalho.
// V custo financeiro, AC imposto sobre a venda, AG imposto, AI resultado após impostos, AN comissão.
const NOVEMBRO = '011 - NOVEMBRO - 26 - AD.xlsx'
describe.skipIf(!fs.existsSync(path.join(PASTA, NOVEMBRO)))('cálculo × planilha de novembro/26 (colunas novas)', () => {
  it('lê pelo cabeçalho e bate com a planilha ao centavo', async () => {
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.readFile(path.join(PASTA, NOVEMBRO))
    const ws = wb.worksheets[0]
    const leitura = planilhaAd.ler(wb, NOVEMBRO)
    expect(leitura.competencia).toBe('2026-11-01')
    expect(leitura.taxa_juros_mensal).toBe(0.022)
    const l29 = leitura.linhas.find(l => l.linha === 29)!
    expect([l29.custo_unitario, l29.frete_unitario, l29.data_pagamento_compra, l29.data_recebimento, l29.aliquota_imposto])
      .toEqual([1930, 190, '2026-11-10', '2026-11-30', 0.3])

    const divergentes: string[] = []
    let conferidas = 0
    for (const { venda: v } of resolverLeitura(leitura, CAD, { ...PARAMETROS_VENDA_PADRAO, aliquota_imposto_venda: 0.01 }).validas) {
      const c = calcularVenda(v)
      if (c.custo_pendente) continue
      conferidas++
      const col = (n: number) => numero(celula(ws, v.linha_origem, n)) ?? 0
      const pares: [string, number, number][] = [
        ['fin', c.custo_financeiro!, col(22)],
        ['impVenda', c.imposto_venda!, col(29)],
        ['imp', c.imposto!, col(33)],
        ['res', c.resultado_apos_imposto!, col(35)],
        ['com', c.comissao!, col(40)],
      ]
      const ruins = pares.filter(([, a, b]) => Math.abs(a - b) > 0.01)
      if (ruins.length) divergentes.push(`L${v.linha_origem}: ${ruins.map(([k, a, b]) => `${k} ${a.toFixed(2)}≠${b.toFixed(2)}`).join(' ')}`)
    }
    expect(conferidas).toBeGreaterThan(100)
    expect(divergentes).toEqual([])
  }, 60_000)
})
