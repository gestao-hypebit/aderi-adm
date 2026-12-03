import type { Workbook, Worksheet } from 'exceljs'
import { normalizar } from '../nomes'
import { celula, dataISO, numero, texto, valor } from './celulas'
import type { LayoutImportacao, LinhaLida, TotalPlanilha } from './tipos'

// Planilha mensal "00X - MÊS - 26 AD", primeira aba. As colunas são achadas pelo cabeçalho.
// A aba tem um ou mais blocos (Verde Agro, Venda Direta), cada um começando numa linha com
// "Data:" na coluna A e terminando numa linha de total. O último total é o do mês.
const MESES = ['JANEIRO', 'FEVEREIRO', 'MARCO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO']

// "JANEIRO // 2026", "AGOSTO  // 26" ou uma data → AAAA-MM-01
export function competenciaDe(v: unknown): string | null {
  const iso = dataISO(v)
  if (iso) return iso.slice(0, 8) + '01'
  const n = normalizar(v)
  const m = MESES.findIndex(nome => n.startsWith(nome))
  const ano = n.match(/(\d{4}|\d{2})\s*$/)?.[1]
  if (m < 0 || !ano) return null
  return `${ano.length === 2 ? '20' + ano : ano}-${String(m + 1).padStart(2, '0')}-01`
}

// Letras do layout original (jan–set/2026). Usadas só quando o cabeçalho não é encontrado.
const PADRAO = {
  data: 1, dav: 2, cliente: 3, produto: 4, quantidade: 5, preco: 6, faturamento: 7, grupo: 8, consultor: 9,
  modalidade: 10, tipo: 11, custo: 13, frete: 14, desconto: 15, pgto_compra: 18, recebimento: 19, dias_fin: 20, aliquota: 27,
}
type Campo = keyof typeof PADRAO
export type MapaColunas = Record<Campo, number>

// Cabeçalho sem acento, espaço nem pontuação: "CUSTO UNT. :" → "CUSTOUNT"
const chave = (v: unknown) => normalizar(texto(v)).replace(/[^A-Z0-9/%]/g, '')

// Como reconhecer cada coluna pelo cabeçalho (linha do "Data:"). Vale a primeira que bater,
// então "CUSTO UNT." (M) ganha de "CUSTO UNIT:" (custo total unitário, mais à direita).
const CABECALHOS: [Campo, (k: string) => boolean][] = [
  ['data', k => k.startsWith('DATA')],
  ['dav', k => k === 'DAV' || k.startsWith('DAV')],
  ['cliente', k => k.startsWith('CLIENTE')],
  ['produto', k => k.startsWith('PRODUTO')],
  ['quantidade', k => k.startsWith('QTD') || k.startsWith('QUANT')],
  ['preco', k => k.startsWith('UNIT') || k.startsWith('VLRUNIT') || k.startsWith('PRECO')],
  ['faturamento', k => k.startsWith('FATURAMENTO')],
  ['grupo', k => k.startsWith('GRUPO')],
  ['consultor', k => k.startsWith('CONSULTOR')],
  ['modalidade', k => k.startsWith('MODALIDADE')],
  ['tipo', k => k === 'D/C' || k === 'DC' || k.startsWith('TIPO')],
  ['custo', k => k.startsWith('CUSTOUN')],
  ['frete', k => k.startsWith('FRETE')],
  ['desconto', k => k.startsWith('DESC')], // "DESC UNIT." até set/26, "DESCARGA" a partir de nov/26
  ['pgto_compra', k => k.startsWith('PGTCOMP') || k.startsWith('PGTOCOMP')],
  ['recebimento', k => k.startsWith('PGTRECEB') || k.startsWith('PGTORECEB')],
  ['dias_fin', k => k.startsWith('DIASFIN')],
]

// Lê o cabeçalho da linha `r` e devolve a coluna de cada campo. Assim uma coluna inserida
// no meio da planilha (como a do imposto de 1% em nov/26) não desloca a leitura.
export function mapearColunas(ws: Worksheet, r: number): MapaColunas {
  const ultima = Math.max(ws.getRow(r).cellCount, ws.columnCount, 40)
  const cab = Array.from({ length: ultima }, (_, i) => chave(celula(ws, r, i + 1)))
  const mapa = { ...PADRAO }
  for (const [campo, bate] of CABECALHOS) {
    const i = cab.findIndex(bate)
    if (i >= 0) mapa[campo] = i + 1
  }
  // Imposto sobre o lucro: há colunas "IMPOSTO" em pares (alíquota, valor). Desde nov/26 há
  // também o par do imposto sobre a venda (1%), marcado "PIS/CONFIS NA BASE" acima. Esse é
  // calculado pelo sistema e não entra aqui.
  // (rótulo mesclado sobre o par: lê o valor da célula principal)
  const sobreVenda = (c: number) =>
    [r - 1, r - 2].some(l => l >= 1 && /PIS|COFINS|CONFIS|VENDA|FATUR/.test(normalizar(texto(valor(ws.getRow(l).getCell(c).master)))))
  const ehImposto = (i: number) => (cab[i] ?? '').startsWith('IMPOSTO')
  // a alíquota é a primeira coluna do par; a segunda é o valor
  const aliquotas = cab.flatMap((_, i) => (ehImposto(i) && !ehImposto(i - 1) ? [i + 1] : []))
  const doLucro = aliquotas.find(c => !sobreVenda(c))
  if (doLucro) mapa.aliquota = doLucro
  return mapa
}

export const planilhaAd: LayoutImportacao = {
  id: 'planilha-ad',
  nome: 'Planilha mensal AD (colunas pelo cabeçalho)',
  ler(wb, arquivo) {
    const ws = wb.worksheets[0]
    const linhas: LinhaLida[] = []
    const totais: TotalPlanilha[] = []
    let col: MapaColunas | null = null
    let primeiroCabecalho = 0

    for (let r = 1; r <= ws.rowCount; r++) {
      const a = celula(ws, r, 1)
      // Cada bloco começa numa linha "Data:"; o cabeçalho dela diz onde está cada coluna
      if (typeof a === 'string' && normalizar(a).startsWith('DATA')) {
        col = mapearColunas(ws, r)
        primeiroCabecalho ||= r
        continue
      }
      if (!col) continue
      const c = (n: number) => celula(ws, r, n)

      const data = dataISO(c(col.data))
      const produto = texto(c(col.produto))
      const g = numero(c(col.faturamento))
      const rotulo = [c(col.data), c(col.dav), c(col.cliente)].map(texto).join(' ').trim()

      // Linha de total: rótulo "TOTAL..."/"FATURAMENTO..." ou só o valor do faturamento, sem data nem produto
      if (data == null && !produto && g != null && (/TOTAL|FATURAMENTO/.test(normalizar(rotulo)) || !rotulo)) {
        totais.push({ linha: r, rotulo: rotulo.replace(/\.{3,}/g, '').trim(), valor: g })
        continue
      }
      if (!produto && g == null && data == null) continue // linha em branco

      const ateTipo = Math.max(col.tipo, col.modalidade, col.consultor)
      const textos = Array.from({ length: ateTipo }, (_, i) => texto(c(i + 1)))
      const cancelada = textos.some(t => normalizar(t).includes('CANCELAD')) || normalizar(c(col.tipo)) === 'CANC'

      linhas.push({
        linha: r,
        data,
        data_bruta: texto(c(col.data)),
        dav: texto(c(col.dav)),
        cliente: texto(c(col.cliente)),
        produto,
        quantidade: numero(c(col.quantidade)),
        preco_unitario: numero(c(col.preco)),
        faturamento: g,
        grupo: texto(c(col.grupo)),
        consultor: texto(c(col.consultor)),
        modalidade: texto(c(col.modalidade)),
        tipo: texto(c(col.tipo)),
        custo_unitario: numero(c(col.custo)),
        frete_unitario: numero(c(col.frete)),
        desconto_unitario: numero(c(col.desconto)),
        data_pagamento_compra: dataISO(c(col.pgto_compra)),
        data_recebimento: dataISO(c(col.recebimento)),
        aliquota_imposto: numero(c(col.aliquota)),
        ignorada: cancelada ? 'cancelada' : data == null ? 'sem_data' : null,
      })
    }

    const comRotulo = totais.filter(t => /TOTAL/.test(normalizar(t.rotulo)))
    const total_geral = (comRotulo.at(-1) ?? totais.at(-1))?.valor ?? null
    // "REF. MÊS" e a taxa de juros ficam na linha logo acima do primeiro cabeçalho (linha 22)
    const lRef = primeiroCabecalho > 1 ? primeiroCabecalho - 1 : 22
    const colJuros = primeiroCabecalho ? mapearColunas(ws, primeiroCabecalho).dias_fin : PADRAO.dias_fin
    return {
      arquivo,
      aba: ws.name,
      linhas,
      totais,
      total_geral,
      // B22 fica junto do cabeçalho e é a confiável; C1 às vezes ficou com o mês da cópia
      competencia: competenciaDe(celula(ws, lRef, 2)) ?? competenciaDe(celula(ws, 1, 3)),
      taxa_juros_mensal: numero(celula(ws, lRef, colJuros)),
    }
  },
}

export const LAYOUTS: LayoutImportacao[] = [planilhaAd]

// Usado na prévia para a pessoa conferir o layout
export function lerWorkbook(wb: Workbook, arquivo: string, layoutId = 'planilha-ad') {
  const layout = LAYOUTS.find(l => l.id === layoutId)
  if (!layout) throw new Error(`Layout de importação desconhecido: ${layoutId}`)
  return layout.ler(wb, arquivo)
}
