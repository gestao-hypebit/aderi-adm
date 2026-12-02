-- ============================================================
-- Imposto sobre a venda só a partir de novembro/2026 (decisão de 2026-12-02).
-- As planilhas AD (jan–out/2026) não têm esse imposto; janeiro e julho tinham sido importados
-- com 1% e fevereiro com 0%, o que deixava o lucro do sistema diferente da planilha.
--  · configuracoes.imposto_venda_desde: primeiro mês com o imposto (tela Configurações de metas)
--  · vendas com competência anterior entram com 0% (trigger e app)
--  · acerta as vendas já gravadas: antes de nov/2026 = 0%; de nov/2026 em diante = alíquota padrão
-- ============================================================

ALTER TABLE public.configuracoes
  ADD COLUMN IF NOT EXISTS imposto_venda_desde date NOT NULL DEFAULT '2026-11-01'
  CHECK (extract(day FROM imposto_venda_desde) = 1);

-- Igual a 20261119090000, mais a regra do mês de início
CREATE OR REPLACE FUNCTION public.vendas_preencher()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  cfg public.configuracoes%ROWTYPE;
BEGIN
  SELECT * INTO cfg FROM public.configuracoes WHERE id = 1;
  IF TG_OP = 'INSERT' THEN
    NEW.taxa_juros_mensal      := coalesce(NEW.taxa_juros_mensal, cfg.meta_juros_mes, 0.022);
    NEW.aliquota_imposto       := coalesce(NEW.aliquota_imposto, cfg.meta_aliquota_imposto, 0.30);
    NEW.aliquota_imposto_venda := coalesce(NEW.aliquota_imposto_venda, cfg.aliquota_imposto_venda, 0.01);
    NEW.fator_comissao         := coalesce(NEW.fator_comissao, cfg.meta_fator_comissao, 0.10);
  END IF;
  NEW.faturamento := coalesce(NEW.faturamento, NEW.quantidade * NEW.preco_unitario);
  NEW.competencia := date_trunc('month', coalesce(NEW.competencia, NEW.data))::date;
  -- Antes do início do imposto sobre a venda: 0% (ao lançar ou ao mudar o mês de referência)
  IF NEW.competencia < coalesce(cfg.imposto_venda_desde, '2026-11-01')
     AND (TG_OP = 'INSERT' OR NEW.competencia IS DISTINCT FROM OLD.competencia) THEN
    NEW.aliquota_imposto_venda := 0;
  END IF;
  IF NEW.consultor_id IS NULL THEN
    NEW.unidade_id := NULL;
  ELSIF NEW.unidade_id IS NULL OR (TG_OP = 'UPDATE' AND NEW.consultor_id IS DISTINCT FROM OLD.consultor_id) THEN
    SELECT unidade_id INTO NEW.unidade_id FROM public.consultores_comerciais WHERE id = NEW.consultor_id;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- Como estava antes (para conferir): mês × alíquota
SELECT 'antes' AS quando, competencia, aliquota_imposto_venda, count(*) AS vendas
FROM public.vendas WHERE competencia >= '2026-01-01' GROUP BY 2, 3 ORDER BY 2, 3;

UPDATE public.vendas SET aliquota_imposto_venda = 0
WHERE competencia < (SELECT imposto_venda_desde FROM public.configuracoes WHERE id = 1)
  AND aliquota_imposto_venda <> 0;

UPDATE public.vendas SET aliquota_imposto_venda = (SELECT aliquota_imposto_venda FROM public.configuracoes WHERE id = 1)
WHERE competencia >= (SELECT imposto_venda_desde FROM public.configuracoes WHERE id = 1)
  AND aliquota_imposto_venda = 0;

-- Depois: antes de nov/2026 tudo 0; de nov/2026 em diante, 0,01
SELECT 'depois' AS quando, competencia, aliquota_imposto_venda, count(*) AS vendas
FROM public.vendas WHERE competencia >= '2026-01-01' GROUP BY 2, 3 ORDER BY 2, 3;
