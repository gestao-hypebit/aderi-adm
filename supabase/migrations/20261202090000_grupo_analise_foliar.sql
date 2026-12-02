-- Grupo para a prestação de serviço de análise de folhas (planilha AD: grupo "ANALISE FOLHA").
-- Sem ele, a importação rejeitava a linha (fev/2026: DAV 03515/26, R$ 720,00).
INSERT INTO public.grupos_produto (nome, descricao, ordem)
SELECT 'Análise Foliar', 'Prestação de serviço – análise de folhas', COALESCE(MAX(ordem), 0) + 1
FROM public.grupos_produto
ON CONFLICT (nome) DO NOTHING;

INSERT INTO public.mapeamento_nomes (tipo, texto_original, valor)
SELECT 'grupo', 'ANALISE FOLHA', id::text FROM public.grupos_produto WHERE nome = 'Análise Foliar'
ON CONFLICT (tipo, texto_original) DO UPDATE SET valor = EXCLUDED.valor;
