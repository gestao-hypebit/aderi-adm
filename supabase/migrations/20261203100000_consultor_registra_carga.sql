-- ============================================================
-- Consultor registra cargas dos próprios pedidos
-- Antes só a gestão registrava (20261010090000); o consultor só via (20261026090000).
-- Agora o consultor registra carga nos pedidos que ele criou e edita/exclui as cargas
-- que ele mesmo registrou. As cargas lançadas pela gestão continuam só com a gestão.
-- O status do pedido segue pelo trigger atualizar_entrega_pedido (SECURITY DEFINER).
-- Rollback: supabase/rollback/20261203100000_consultor_registra_carga_down.sql
-- ============================================================

CREATE POLICY "consultor_registra_pedido_entregas" ON public.pedido_entregas
  FOR INSERT TO authenticated
  WITH CHECK (
    criado_por = auth.uid()
    AND EXISTS (SELECT 1 FROM public.cotacoes c WHERE c.id = cotacao_id AND c.criado_por = auth.uid()
                AND c.status = 'efetivada' AND coalesce(c.pedido_status, '') <> 'cancelado')
  );

CREATE POLICY "consultor_edita_pedido_entregas" ON public.pedido_entregas
  FOR UPDATE TO authenticated
  USING (criado_por = auth.uid() AND EXISTS (SELECT 1 FROM public.cotacoes c WHERE c.id = cotacao_id AND c.criado_por = auth.uid()))
  WITH CHECK (criado_por = auth.uid() AND EXISTS (SELECT 1 FROM public.cotacoes c WHERE c.id = cotacao_id AND c.criado_por = auth.uid()));

CREATE POLICY "consultor_exclui_pedido_entregas" ON public.pedido_entregas
  FOR DELETE TO authenticated
  USING (criado_por = auth.uid() AND EXISTS (SELECT 1 FROM public.cotacoes c WHERE c.id = cotacao_id AND c.criado_por = auth.uid()));
