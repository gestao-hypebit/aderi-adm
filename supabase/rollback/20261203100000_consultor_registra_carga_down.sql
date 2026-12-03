-- Desfaz 20261203100000_consultor_registra_carga.sql: volta a ser só a gestão que registra carga.
DROP POLICY IF EXISTS "consultor_registra_pedido_entregas" ON public.pedido_entregas;
DROP POLICY IF EXISTS "consultor_edita_pedido_entregas" ON public.pedido_entregas;
DROP POLICY IF EXISTS "consultor_exclui_pedido_entregas" ON public.pedido_entregas;
