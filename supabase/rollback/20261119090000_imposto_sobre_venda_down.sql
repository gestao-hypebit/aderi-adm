-- Desfaz 20261119090000_imposto_sobre_venda.sql (as alíquotas sobre a venda gravadas são perdidas)

CREATE OR REPLACE FUNCTION public.cotacao_margem_minima(cot uuid)
  RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT min(public.margem_liquida_item(i.preco_cliente, i.preco_tabela, i.desconto, i.frete + i.descarga, i.margem, i.comissao,
                                        i.data_inicial, i.data_final, c.ptax, c.juros_mes, c.aliquota_icms, c.aliquota_ir))
  FROM public.cotacao_itens i JOIN public.cotacoes c ON c.id = i.cotacao_id
  WHERE i.cotacao_id = cot AND i.preco_cliente > 0;
$$;

DROP FUNCTION IF EXISTS public.margem_liquida_item(numeric, numeric, numeric, numeric, numeric, numeric, date, date, numeric, numeric, numeric, numeric, numeric);

CREATE OR REPLACE FUNCTION public.vendas_preencher()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  cfg public.configuracoes%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO cfg FROM public.configuracoes WHERE id = 1;
    NEW.taxa_juros_mensal := coalesce(NEW.taxa_juros_mensal, cfg.meta_juros_mes, 0.022);
    NEW.aliquota_imposto  := coalesce(NEW.aliquota_imposto, cfg.meta_aliquota_imposto, 0.30);
    NEW.fator_comissao    := coalesce(NEW.fator_comissao, cfg.meta_fator_comissao, 0.10);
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

ALTER TABLE public.vendas DROP COLUMN IF EXISTS aliquota_imposto_venda;
ALTER TABLE public.cotacoes DROP COLUMN IF EXISTS aliquota_venda;
ALTER TABLE public.configuracoes DROP COLUMN IF EXISTS aliquota_imposto_venda;
