import { describe, expect, it } from 'vitest'
import { chaveForte, mesmoComIniciais, padronizarCliente, sugerirGrupos, type ClienteVendas } from './clientes'

const c = (cliente: string, vendas = 1, codigos: string[] = [], faturamento = 100): ClienteVendas => ({ cliente, vendas, faturamento, ultima: null, codigos })
const nomes = (gs: ReturnType<typeof sugerirGrupos>) => gs.map(g => g.clientes.map(x => x.cliente))

describe('chaveForte', () => {
  it('ignora acento, pontuação, DA/DE/DO, LTDA e expande abreviações', () => {
    expect(chaveForte('Faz. São José  da Mata')).toBe('FAZENDA SAO JOSE MATA')
    expect(chaveForte('FAZENDA SAO JOSE DA MATA')).toBe('FAZENDA SAO JOSE MATA')
    expect(chaveForte('Agropec. Boa Vista Ltda.')).toBe('AGROPECUARIA BOA VISTA')
  })
})

describe('mesmoComIniciais', () => {
  it('aceita inicial no lugar do nome do meio', () => {
    expect(mesmoComIniciais(['JOSE', 'C', 'SILVA'], ['JOSE', 'CARLOS', 'SILVA'])).toBe(true)
  })
  it('não junta primeiro nome diferente nem quantidade diferente de palavras', () => {
    expect(mesmoComIniciais(['J', 'CARLOS', 'SILVA'], ['JOSE', 'CARLOS', 'SILVA'])).toBe(false)
    expect(mesmoComIniciais(['JOSE', 'SILVA'], ['JOSE', 'CARLOS', 'SILVA'])).toBe(false)
    expect(mesmoComIniciais(['JOSE', 'M', 'SILVA'], ['JOSE', 'CARLOS', 'SILVA'])).toBe(false)
  })
})

describe('sugerirGrupos', () => {
  it('junta as três grafias do mesmo cliente e deixa o mais usado primeiro', () => {
    const gs = sugerirGrupos([c('JOSE CARLOS DA SILVA', 2), c('José Carlos Silva', 5), c('JOSE C. DA SILVA', 1), c('MARIA APARECIDA SOUZA')])
    expect(nomes(gs)).toEqual([['José Carlos Silva', 'JOSE CARLOS DA SILVA', 'JOSE C. DA SILVA']])
    expect(gs[0].motivos).toEqual(['grafia'])
  })

  it('junta pelo código do ERP mesmo com nome bem diferente', () => {
    const gs = sugerirGrupos([c('AGRO BOA VISTA', 1, ['123']), c('JOAO PEREIRA (BOA VISTA)', 1, ['123']), c('OUTRO', 1, ['999'])])
    expect(nomes(gs)).toEqual([['AGRO BOA VISTA', 'JOAO PEREIRA (BOA VISTA)']])
    expect(gs[0].motivos).toEqual(['codigo'])
  })

  it('pega erro de digitação, mas não nomes só parecidos', () => {
    expect(nomes(sugerirGrupos([c('FAZENDA SANTA LUZIA'), c('FAZENDA SANTA LUIZA')]))).toHaveLength(1)
    expect(sugerirGrupos([c('JOAO PEREIRA'), c('JOAO PEREIRA FILHO')])).toEqual([])
    expect(sugerirGrupos([c('ANA'), c('ANA')]).length).toBe(1) // mesma chave
  })

  it('cliente sem par não vira grupo', () => {
    expect(sugerirGrupos([c('A'), c('B')])).toEqual([])
  })
})

describe('padronizarCliente', () => {
  it('troca pela grafia oficial do mapeamento', () => {
    const m = [{ tipo: 'cliente' as const, texto_original: 'JOSE C. DA SILVA', valor: 'José Carlos Silva' }]
    expect(padronizarCliente('  josé c.  da silva ', m)).toBe('José Carlos Silva')
    expect(padronizarCliente('Outro', m)).toBe('Outro')
  })
})

describe('falsos parecidos', () => {
  it('não junta sobrenomes diferentes', () => {
    expect(sugerirGrupos([c('JOAO PEREIRA'), c('JOAO FERREIRA')])).toEqual([])
    expect(sugerirGrupos([c('FAZENDA SANTA RITA'), c('FAZENDA SANTA ROSA')])).toEqual([])
  })
})
