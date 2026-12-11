-- Desfaz 20261211090000_padronizar_clientes.sql (as vendas voltam ao nome como veio)
DROP TRIGGER IF EXISTS vendas_padronizar_cliente ON public.vendas;
DROP FUNCTION IF EXISTS public.vendas_padronizar_cliente();
DROP FUNCTION IF EXISTS public.padronizar_clientes(text[], text);
DROP FUNCTION IF EXISTS public.desfazer_padronizacao_cliente(text);
DROP FUNCTION IF EXISTS public.clientes_das_vendas();

UPDATE public.vendas SET cliente = cliente_original WHERE cliente_original IS NOT NULL;
ALTER TABLE public.vendas DROP COLUMN IF EXISTS cliente_original;

DELETE FROM public.mapeamento_nomes WHERE tipo = 'cliente';
ALTER TABLE public.mapeamento_nomes DROP CONSTRAINT mapeamento_nomes_tipo_check;
ALTER TABLE public.mapeamento_nomes ADD CONSTRAINT mapeamento_nomes_tipo_check
  CHECK (tipo IN ('consultor', 'grupo', 'modalidade', 'tipo', 'vendedor'));

DROP FUNCTION IF EXISTS public.normalizar_nome(text);
