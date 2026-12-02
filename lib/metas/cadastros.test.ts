import { describe, expect, it } from 'vitest'
import { PARAMETROS_VENDA_PADRAO } from './calculo'
import { aliquotaVendaEm, type ConfigMetas } from './cadastros'

const cfg: ConfigMetas = { ...PARAMETROS_VENDA_PADRAO, limite_amarelo: 0.7, limite_verde: 1, imposto_venda_desde: '2026-11-01' }

describe('imposto sobre a venda por mês', () => {
  it('0% antes de novembro/2026, como nas planilhas AD', () => {
    expect(aliquotaVendaEm(cfg, '2026-01-01')).toBe(0)
    expect(aliquotaVendaEm(cfg, '2026-10-01')).toBe(0)
  })
  it('alíquota da configuração a partir do mês de início', () => {
    expect(aliquotaVendaEm(cfg, '2026-11-01')).toBe(0.01)
    expect(aliquotaVendaEm(cfg, '2027-02-01')).toBe(0.01)
  })
})
