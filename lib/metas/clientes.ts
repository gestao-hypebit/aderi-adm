// Padronização dos nomes de cliente nas vendas: o mesmo cliente chega com grafias diferentes
// (ERP, planilha de cada consultor). Aqui ficam as sugestões de nomes que parecem ser o mesmo
// cliente; quem decide é o operador, na tela /admin/metas/vendas/clientes.

import { normalizar, type Mapeamento } from './nomes'

export type ClienteVendas = { cliente: string; vendas: number; faturamento: number; ultima: string | null; codigos: string[] }
export type MotivoGrupo = 'codigo' | 'grafia' | 'parecido'
export type GrupoSugerido = { chave: string; clientes: ClienteVendas[]; motivos: MotivoGrupo[] }

export const MOTIVO_ROTULO: Record<MotivoGrupo, string> = {
  codigo: 'mesmo código no ERP',
  grafia: 'só muda pontuação ou abreviação',
  parecido: 'nome muito parecido',
}

// Palavras que não distinguem um cliente de outro
const IGNORAR = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E', 'LTDA', 'ME', 'EPP', 'EIRELI', 'SA', 'S/A', 'CIA'])
const ABREVIACOES: Record<string, string> = { FAZ: 'FAZENDA', FZ: 'FAZENDA', FAZEN: 'FAZENDA', STA: 'SANTA', STO: 'SANTO', SR: 'SENHOR', AGROPEC: 'AGROPECUARIA', AGROP: 'AGROPECUARIA', COM: 'COMERCIO', IND: 'INDUSTRIA' }

export function palavrasCliente(nome: string): string[] {
  return normalizar(nome)
    .replace(/[^A-Z0-9/ ]+/g, ' ')
    .split(' ')
    .filter(p => p && !IGNORAR.has(p))
    .map(p => ABREVIACOES[p] ?? p)
}

// Igual depois de tirar acento, pontuação, "DA/DE/DO", LTDA e expandir abreviações
export const chaveForte = (nome: string) => palavrasCliente(nome).join(' ')

function bigramas(s: string): Map<string, number> {
  const m = new Map<string, number>()
  for (let i = 0; i < s.length - 1; i++) { const b = s.slice(i, i + 2); m.set(b, (m.get(b) ?? 0) + 1) }
  return m
}

export const LIMITE_PARECIDO = 0.88
const LIMITE_PRE_FILTRO = 0.7

// Distância de edição com troca de letras vizinhas ("LUZIA" × "LUIZA" = 1)
export function distanciaEdicao(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const custo = a[i - 1] === b[j - 1] ? 0 : 1
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + custo)
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
  }
  return d[a.length][b.length]
}
// Erros aceitos: 1 a partir de 8 letras, 2 a partir de 24
const errosAceitos = (tamanho: number) => (tamanho >= 24 ? 2 : tamanho >= 8 ? 1 : 0)

// "JOSE C SILVA" × "JOSE CARLOS SILVA": mesmas palavras, mesmo primeiro nome, iniciais no lugar de palavras
export function mesmoComIniciais(a: string[], b: string[]): boolean {
  if (a.length !== b.length || a.length < 2 || a[0] !== b[0]) return false
  let abreviou = false
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue
    const [curta, longa] = a[i].length <= b[i].length ? [a[i], b[i]] : [b[i], a[i]]
    if (curta.length !== 1 || !longa.startsWith(curta)) return false
    abreviou = true
  }
  return abreviou
}

// Junta em grupos os nomes que parecem ser o mesmo cliente. Grupos com um nome só ficam de fora.
export function sugerirGrupos(clientes: ClienteVendas[]): GrupoSugerido[] {
  const n = clientes.length
  const pai = clientes.map((_, i) => i)
  const raiz = (i: number): number => (pai[i] === i ? i : (pai[i] = raiz(pai[i])))
  const motivos = new Map<string, Set<MotivoGrupo>>() // por par i|j; consolidado por grupo no fim
  const unir = (i: number, j: number, m: MotivoGrupo) => {
    pai[raiz(i)] = raiz(j)
    const k = Math.min(i, j) + '|' + Math.max(i, j)
    motivos.set(k, (motivos.get(k) ?? new Set()).add(m))
  }

  // 1. mesmo código de cliente no ERP
  const porCodigo = new Map<string, number>()
  clientes.forEach((c, i) => c.codigos.forEach(cod => {
    const j = porCodigo.get(cod)
    if (j === undefined) porCodigo.set(cod, i); else unir(i, j, 'codigo')
  }))

  // 2. mesma chave forte
  const palavras = clientes.map(c => palavrasCliente(c.cliente))
  const chaves = palavras.map(p => p.join(' '))
  const porChave = new Map<string, number>()
  chaves.forEach((k, i) => {
    if (!k) return
    const j = porChave.get(k)
    if (j === undefined) porChave.set(k, i); else unir(i, j, 'grafia')
  })

  // 3. parecidos (erro de digitação, iniciais). Ordena pelo tamanho para parar cedo.
  const compactas = chaves.map(k => k.replace(/ /g, ''))
  const bi = compactas.map(bigramas)
  const tam = compactas.map(s => Math.max(s.length - 1, 0))
  const ordem = clientes.map((_, i) => i).filter(i => tam[i] >= 4).sort((a, b) => tam[a] - tam[b])
  for (let x = 0; x < ordem.length; x++) {
    const i = ordem[x]
    for (let y = x + 1; y < ordem.length; y++) {
      const j = ordem[y]
      if ((2 * tam[i]) / (tam[i] + tam[j]) < LIMITE_PRE_FILTRO) break // daqui pra frente só fica mais longe
      if (chaves[i] === chaves[j]) continue
      let comum = 0
      for (const [b, q] of bi[i]) comum += Math.min(q, bi[j].get(b) ?? 0)
      const dice = (2 * comum) / (tam[i] + tam[j])
      if (dice >= LIMITE_PARECIDO) unir(i, j, 'parecido')
      else if (dice >= LIMITE_PRE_FILTRO) {
        const aceitos = errosAceitos(Math.min(compactas[i].length, compactas[j].length))
        if (aceitos && Math.abs(compactas[i].length - compactas[j].length) <= aceitos && distanciaEdicao(compactas[i], compactas[j]) <= aceitos) unir(i, j, 'parecido')
      }
    }
  }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (chaves[i] !== chaves[j] && mesmoComIniciais(palavras[i], palavras[j])) unir(i, j, 'grafia')
  }

  const grupos = new Map<number, number[]>()
  for (let i = 0; i < n; i++) { const r = raiz(i); grupos.set(r, [...(grupos.get(r) ?? []), i]) }
  const out: GrupoSugerido[] = []
  for (const membros of grupos.values()) {
    if (membros.length < 2) continue
    const set = new Set(membros)
    const ms = new Set<MotivoGrupo>()
    for (const [k, m] of motivos) { const [a] = k.split('|').map(Number); if (set.has(a)) m.forEach(x => ms.add(x)) }
    const cs = membros.map(i => clientes[i]).sort(maisUsadoPrimeiro)
    out.push({ chave: assinatura(cs.map(c => c.cliente)), clientes: cs, motivos: (['codigo', 'grafia', 'parecido'] as const).filter(m => ms.has(m)) })
  }
  return out.sort((a, b) => soma(b) - soma(a))
}

const soma = (g: GrupoSugerido) => g.clientes.reduce((s, c) => s + c.faturamento, 0)
export const maisUsadoPrimeiro = (a: ClienteVendas, b: ClienteVendas) => b.vendas - a.vendas || b.faturamento - a.faturamento || a.cliente.localeCompare(b.cliente, 'pt-BR')
// Identifica um grupo para "não são o mesmo cliente" (se entrar nome novo, a sugestão volta)
export const assinatura = (nomes: string[]) => [...nomes].map(normalizar).sort().join(' | ')

// Nome oficial de um cliente pelo mapeamento salvo (o banco faz o mesmo ao gravar a venda)
export function padronizarCliente(nome: string, mapeamentos: Mapeamento[]): string {
  const n = normalizar(nome)
  return mapeamentos.find(m => m.tipo === 'cliente' && m.texto_original === n)?.valor ?? nome
}
