-- Planilha AD: grupo "ANALISE FOLHA" passa a valer como Diversos (pedido de 2026-12-02).
-- Sem o mapeamento, a importação rejeitava a linha.
INSERT INTO public.mapeamento_nomes (tipo, texto_original, valor)
SELECT 'grupo', 'ANALISE FOLHA', id::text FROM public.grupos_produto WHERE nome = 'Diversos'
ON CONFLICT (tipo, texto_original) DO UPDATE SET valor = EXCLUDED.valor;

-- A venda que ficou de fora em fev/2026 (linha 78 da "002 - FEVEREIRO - 26 AD").
-- Juros, impostos e comissão copiados das outras vendas importadas de fevereiro,
-- para ela seguir o mesmo critério do resto do mês. Não insere de novo se já existir.
INSERT INTO public.vendas (
  data, competencia, dav, cliente, produto, quantidade, preco_unitario, faturamento,
  grupo_id, consultor_id, modalidade, tipo, custo_unitario, frete_unitario, desconto_unitario,
  data_pagamento_compra, data_recebimento, taxa_juros_mensal, aliquota_imposto, aliquota_imposto_venda,
  fator_comissao, importacao_id, linha_origem, observacao
)
SELECT '2026-02-27', '2026-02-01', '03515/26', 'WAGNER COLOMBAROLLI', 'UC - PRESTAÇÃO DE SERVIÇO-10 ANALISE DE FOLHAS',
  10, 72, 720,
  (SELECT id FROM public.grupos_produto WHERE nome = 'Diversos'),
  (SELECT id FROM public.consultores_comerciais WHERE nome ILIKE 'gabriel%' ORDER BY ativo DESC LIMIT 1),
  'VERDE_AGRO', 'CONV', 40, 0, 0, '2026-03-29', '2026-03-29',
  ref.taxa_juros_mensal, ref.aliquota_imposto, ref.aliquota_imposto_venda, ref.fator_comissao,
  ref.importacao_id, 78, 'Grupo "ANALISE FOLHA" na planilha'
FROM (
  SELECT * FROM public.vendas
  WHERE competencia = '2026-02-01' AND importacao_id IS NOT NULL AND NOT cancelada
  ORDER BY created_at LIMIT 1
) ref
WHERE NOT EXISTS (
  SELECT 1 FROM public.vendas WHERE dav = '03515/26' AND produto ILIKE '%ANALISE DE FOLHAS%'
);

-- Conferência: deve mostrar 1 linha, grupo Diversos, consultor Gabriel
SELECT v.data, v.dav, v.faturamento, g.nome AS grupo, c.nome AS consultor, v.aliquota_imposto_venda
FROM public.vendas v
JOIN public.grupos_produto g ON g.id = v.grupo_id
LEFT JOIN public.consultores_comerciais c ON c.id = v.consultor_id
WHERE v.dav = '03515/26';
