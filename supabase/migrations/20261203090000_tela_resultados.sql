-- Tela "Resultados" (/admin/metas/resultados): acesso personalizado 'metas_resultados'.
-- Lê só vendas (e os cadastros, de leitura livre). Rodar no SQL Editor.
DROP POLICY IF EXISTS "pode_select_vendas" ON public.vendas;
CREATE POLICY "pode_select_vendas" ON public.vendas FOR SELECT TO authenticated
  USING (public.pode('metas_painel', 'metas_comissoes', 'metas_resultados', 'metas_cadastro', 'relatorios'));

DROP POLICY IF EXISTS "pode_select_mapeamento_nomes" ON public.mapeamento_nomes;
CREATE POLICY "pode_select_mapeamento_nomes" ON public.mapeamento_nomes FOR SELECT TO authenticated
  USING (public.pode('metas_painel', 'metas_lancamentos', 'metas_vendas', 'metas_comissoes', 'metas_resultados', 'metas_importar', 'metas_cadastro', 'metas_configuracoes'));
