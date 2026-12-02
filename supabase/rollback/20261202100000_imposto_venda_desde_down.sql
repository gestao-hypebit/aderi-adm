-- Volta o trigger ao de 20261119090000 e remove a coluna. As alíquotas das vendas NÃO voltam
-- (jan e jul/2026 estavam com 1%, fevereiro com 0%).
-- Rode o CREATE OR REPLACE FUNCTION public.vendas_preencher() de 20261119090000_imposto_sobre_venda.sql e depois:
ALTER TABLE public.configuracoes DROP COLUMN IF EXISTS imposto_venda_desde;
