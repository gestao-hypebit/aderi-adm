-- Desfaz 20261130090000_liberacao_por_margem.sql
-- Volta: aprovação da gestão obrigatória e clientes por carteira.
-- Depois disto, rodar de novo os blocos cotacoes_regras/salvar_itens_cotacao de 20261109090000_permissoes_usuario.sql
-- e o cotacao_coberta de 20261015090000_margem_sem_trava.sql. A margem mínima não é restaurada (ajuste em Aprovações).

DROP POLICY IF EXISTS "equipe_select_clientes" ON public.clientes;
DROP POLICY IF EXISTS "equipe_update_clientes" ON public.clientes;

CREATE OR REPLACE FUNCTION public.cotacao_coberta(cot uuid)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT c.aprovacao_status = 'aprovada'
  FROM public.cotacoes c
  WHERE c.id = cot;
$$;
