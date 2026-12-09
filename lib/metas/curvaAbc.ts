// Curva ABC de clientes: ranking por faturamento no período, com o que cada cliente
// comprou por grupo (defensivos, foliares, fertilizantes...) e por produto.
//
// Classes pelo faturamento acumulado (regra usual de Pareto):
//   A = clientes que somam os primeiros 80% do faturamento
//   B = os seguintes, até 95%
//   C = o restante
// O cliente que "cruza" a fronteira fica na classe de cima (ex.: acumulado vai de 78% a 83% → A).

export type ClasseAbc = 'A' | 'B' | 'C'

export const LIMITE_A = 0.8
export const LIMITE_B = 0.95

export type VendaAbc = {
  cliente: string
  grupo_id: number | null
  produto: string
  quantidade: number
  faturamento: number
  data: string
  consultor_id: string | null
}

export type ProdutoCliente = { produto: string; quantidade: number; valor: number }
export type GrupoCliente = { grupo_id: number | null; valor: number; participacao: number; produtos: ProdutoCliente[] }

export type ClienteAbc = {
  chave: string
  cliente: string
  posicao: number
  classe: ClasseAbc
  valor: number
  participacao: number   // valor ÷ total do período
  acumulado: number      // participação acumulada até este cliente
  vendas: number
  ultima: string
  consultores: string[]
  grupos: GrupoCliente[] // do maior para o menor
}

export type ResumoClasse = { classe: ClasseAbc; clientes: number; valor: number; participacao: number }

export const chaveCliente = (nome: string) => nome.trim().replace(/\s+/g, ' ').toUpperCase()

export function curvaAbc(vendas: VendaAbc[]): { clientes: ClienteAbc[]; total: number; classes: ResumoClasse[] } {
  type Acum = { cliente: string; valor: number; vendas: number; ultima: string; consultores: Set<string>; grupos: Map<number | null, { valor: number; produtos: Map<string, ProdutoCliente> }> }
  const porCliente = new Map<string, Acum>()
  for (const v of vendas) {
    const k = chaveCliente(v.cliente)
    if (!k) continue
    const c = porCliente.get(k) ?? { cliente: v.cliente.trim(), valor: 0, vendas: 0, ultima: '', consultores: new Set<string>(), grupos: new Map() }
    c.valor += v.faturamento
    c.vendas++
    if (v.data > c.ultima) c.ultima = v.data
    if (v.consultor_id) c.consultores.add(v.consultor_id)
    const g = c.grupos.get(v.grupo_id) ?? { valor: 0, produtos: new Map<string, ProdutoCliente>() }
    g.valor += v.faturamento
    const pk = v.produto.trim().toUpperCase()
    const p = g.produtos.get(pk) ?? { produto: v.produto.trim(), quantidade: 0, valor: 0 }
    p.quantidade += v.quantidade || 0
    p.valor += v.faturamento
    g.produtos.set(pk, p)
    c.grupos.set(v.grupo_id, g)
    porCliente.set(k, c)
  }

  const ordenados = [...porCliente.entries()].sort((a, b) => b[1].valor - a[1].valor || a[1].cliente.localeCompare(b[1].cliente, 'pt-BR'))
  const total = ordenados.reduce((s, [, c]) => s + c.valor, 0)
  let antes = 0
  const clientes: ClienteAbc[] = ordenados.map(([chave, c], i) => {
    const participacao = total > 0 ? c.valor / total : 0
    // classe pela fatia acumulada ANTES deste cliente: quem começa abaixo de 80% é A
    const classe: ClasseAbc = antes < LIMITE_A - 1e-9 ? 'A' : antes < LIMITE_B - 1e-9 ? 'B' : 'C'
    antes += participacao
    return {
      chave, cliente: c.cliente, posicao: i + 1, classe, valor: c.valor, participacao, acumulado: antes,
      vendas: c.vendas, ultima: c.ultima, consultores: [...c.consultores],
      grupos: [...c.grupos.entries()]
        .map(([grupo_id, g]) => ({
          grupo_id, valor: g.valor, participacao: c.valor ? g.valor / c.valor : 0,
          produtos: [...g.produtos.values()].sort((a, b) => b.valor - a.valor),
        }))
        .sort((a, b) => b.valor - a.valor),
    }
  })

  const classes = (['A', 'B', 'C'] as const).map(classe => {
    const xs = clientes.filter(c => c.classe === classe)
    const valor = xs.reduce((s, c) => s + c.valor, 0)
    return { classe, clientes: xs.length, valor, participacao: total > 0 ? valor / total : 0 }
  })
  return { clientes, total, classes }
}
