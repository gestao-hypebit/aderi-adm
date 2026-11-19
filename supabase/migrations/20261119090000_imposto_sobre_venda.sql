-- ============================================================
-- Imposto sobre a venda (faturamento): 1% sobre o total da venda, além do imposto sobre o lucro.
--  · configuracoes.aliquota_imposto_venda: valor padrão (tela Configurações de metas). Vale para
--    novas cotações e novos lançamentos; cada cotação/venda grava a sua alíquota.
--  · Cotações e vendas que já existem ficam com 0%, para não mudar margem/comissão já calculada.
--    Para aplicar 1% a um mês já lançado, ver o UPDATE comentado no fim.
-- Rollback: supabase/rollback/20261119090000_imposto_sobre_venda_down.sql
-- ============================================================

ALTER TABLE public.configuracoes
  ADD COLUMN IF NOT EXISTS aliquota_imposto_venda numeric NOT NULL DEFAULT 0.01;

-- ── Cotações ────────────────────────────────────────────────
ALTER TABLE public.cotacoes ADD COLUMN IF NOT EXISTS aliquota_venda numeric NOT NULL DEFAULT 0;
ALTER TABLE public.cotacoes ALTER COLUMN aliquota_venda SET DEFAULT 0.01;

-- Margem líquida do item com o imposto sobre a venda (mesma conta de lib/cotacao.ts)
CREATE OR REPLACE FUNCTION public.margem_liquida_item(
  preco_cliente numeric, preco_tabela numeric, desconto numeric, frete numeric, margem numeric, comissao numeric,
  data_inicial date, data_final date, ptax numeric, juros_mes numeric, icms numeric, ir numeric, imp_venda numeric)
  RETURNS numeric LANGUAGE sql IMMUTABLE
AS $$
  WITH b AS (
    SELECT preco_cliente AS r, (preco_tabela - desconto) * ptax AS h, frete AS i, comissao AS com,
           1 - (margem + comissao) AS div, coalesce(data_final - data_inicial, 0) AS dias
  ), o AS (
    SELECT b.*, CASE WHEN b.div <> 0 THEN (b.h + b.i) / b.div ELSE 0 END * b.dias * (juros_mes / 30) AS fin FROM b
  )
  SELECT CASE WHEN r > 0 THEN (r - h - i - fin - (r * icms - h * icms) - (r - h - i) * ir - r * imp_venda - r * com) / r END FROM o;
$$;

CREATE OR REPLACE FUNCTION public.cotacao_margem_minima(cot uuid)
  RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT min(public.margem_liquida_item(i.preco_cliente, i.preco_tabela, i.desconto, i.frete + i.descarga, i.margem, i.comissao,
                                        i.data_inicial, i.data_final, c.ptax, c.juros_mes, c.aliquota_icms, c.aliquota_ir, c.aliquota_venda))
  FROM public.cotacao_itens i JOIN public.cotacoes c ON c.id = i.cotacao_id
  WHERE i.cotacao_id = cot AND i.preco_cliente > 0;
$$;

-- ── Vendas (lançamentos) ────────────────────────────────────
ALTER TABLE public.vendas ADD COLUMN IF NOT EXISTS aliquota_imposto_venda numeric;
UPDATE public.vendas SET aliquota_imposto_venda = 0 WHERE aliquota_imposto_venda IS NULL;
ALTER TABLE public.vendas ALTER COLUMN aliquota_imposto_venda SET NOT NULL;

-- Igual a 20261028090000, com a alíquota sobre a venda vinda das configurações
CREATE OR REPLACE FUNCTION public.vendas_preencher()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  cfg public.configuracoes%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO cfg FROM public.configuracoes WHERE id = 1;
    NEW.taxa_juros_mensal      := coalesce(NEW.taxa_juros_mensal, cfg.meta_juros_mes, 0.022);
    NEW.aliquota_imposto       := coalesce(NEW.aliquota_imposto, cfg.meta_aliquota_imposto, 0.30);
    NEW.aliquota_imposto_venda := coalesce(NEW.aliquota_imposto_venda, cfg.aliquota_imposto_venda, 0.01);
    NEW.fator_comissao         := coalesce(NEW.fator_comissao, cfg.meta_fator_comissao, 0.10);
  END IF;
  NEW.faturamento := coalesce(NEW.faturamento, NEW.quantidade * NEW.preco_unitario);
  NEW.competencia := date_trunc('month', coalesce(NEW.competencia, NEW.data))::date;
  IF NEW.consultor_id IS NULL THEN
    NEW.unidade_id := NULL;
  ELSIF NEW.unidade_id IS NULL OR (TG_OP = 'UPDATE' AND NEW.consultor_id IS DISTINCT FROM OLD.consultor_id) THEN
    SELECT unidade_id INTO NEW.unidade_id FROM public.consultores_comerciais WHERE id = NEW.consultor_id;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Para aplicar 1% em vendas já lançadas (ex.: a partir de novembro/2026), rode à parte:
-- UPDATE public.vendas SET aliquota_imposto_venda = 0.01 WHERE competencia >= '2026-11-01';
