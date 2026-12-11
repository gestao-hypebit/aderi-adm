-- ============================================================
-- Padronizar nomes de cliente nas vendas (tela /admin/metas/vendas/clientes)
--  · O mesmo cliente aparece com grafias diferentes (ERP, planilhas de cada consultor).
--    O operador junta os nomes e escolhe o oficial.
--  · mapeamento_nomes ganha o tipo 'cliente': texto_original (normalizado) → nome oficial.
--  · vendas.cliente_original guarda o nome como veio, para poder desfazer.
--  · Trigger: toda venda nova (importação, lançamento, cadastro manual) já entra com o
--    nome oficial; editar o cliente para uma grafia antiga também troca.
-- Rodar no SQL Editor.
-- Rollback: supabase/rollback/20261211090000_padronizar_clientes_down.sql
-- ============================================================

ALTER TABLE public.mapeamento_nomes DROP CONSTRAINT mapeamento_nomes_tipo_check;
ALTER TABLE public.mapeamento_nomes ADD CONSTRAINT mapeamento_nomes_tipo_check
  CHECK (tipo IN ('consultor', 'grupo', 'modalidade', 'tipo', 'vendedor', 'cliente'));

ALTER TABLE public.vendas ADD COLUMN IF NOT EXISTS cliente_original text;

-- Mesma regra de normalizar() em lib/metas/nomes.ts: maiúsculas, sem acento, espaços simples
CREATE OR REPLACE FUNCTION public.normalizar_nome(s text)
  RETURNS text LANGUAGE sql IMMUTABLE
AS $$
  SELECT upper(btrim(regexp_replace(translate(coalesce(s, ''),
    'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
    'aaaaaeeeeiiiiooooouuuucnAAAAAEEEEIIIIOOOOOUUUUCN'), '\s+', ' ', 'g')));
$$;

CREATE OR REPLACE FUNCTION public.vendas_padronizar_cliente()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  oficial text;
BEGIN
  SELECT valor INTO oficial FROM public.mapeamento_nomes
  WHERE tipo = 'cliente' AND texto_original = public.normalizar_nome(NEW.cliente);
  IF oficial IS NOT NULL AND oficial IS DISTINCT FROM NEW.cliente THEN
    NEW.cliente_original := coalesce(NEW.cliente_original, NEW.cliente);
    NEW.cliente := oficial;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS vendas_padronizar_cliente ON public.vendas;
CREATE TRIGGER vendas_padronizar_cliente BEFORE INSERT OR UPDATE OF cliente ON public.vendas
  FOR EACH ROW EXECUTE FUNCTION public.vendas_padronizar_cliente();

-- Clientes distintos das vendas, com quantas vendas, quanto faturou e os códigos do ERP
CREATE OR REPLACE FUNCTION public.clientes_das_vendas()
  RETURNS TABLE (cliente text, vendas bigint, faturamento numeric, ultima date, codigos text[])
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT v.cliente, count(*), coalesce(sum(v.faturamento) FILTER (WHERE NOT v.cancelada), 0), max(v.data),
         coalesce(array_agg(DISTINCT v.cliente_codigo) FILTER (WHERE v.cliente_codigo IS NOT NULL), '{}')
  FROM public.vendas v
  WHERE public.pode('metas_importar', 'metas_lancamentos', 'metas_vendas')
  GROUP BY v.cliente
  ORDER BY v.cliente;
$$;
REVOKE ALL ON FUNCTION public.clientes_das_vendas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clientes_das_vendas() TO authenticated;

-- Junta vários nomes num só: grava o mapeamento de cada grafia e troca nas vendas já lançadas.
-- Devolve quantas vendas mudaram de nome.
CREATE OR REPLACE FUNCTION public.padronizar_clientes(nomes text[], oficial text)
  RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  final text := btrim(regexp_replace(coalesce(oficial, ''), '\s+', ' ', 'g'));
  chaves text[];
  n integer;
BEGIN
  IF NOT public.pode('metas_importar', 'metas_lancamentos', 'metas_vendas') THEN
    RAISE EXCEPTION 'Sem permissão para padronizar clientes';
  END IF;
  IF final = '' THEN RAISE EXCEPTION 'Informe o nome do cliente'; END IF;

  SELECT array_agg(DISTINCT public.normalizar_nome(x)) INTO chaves
  FROM unnest(nomes) x WHERE public.normalizar_nome(x) <> '';
  -- o próprio nome oficial também é uma grafia (ex.: "Faz. Boa" escolhido no lugar de "FAZ. BOA")
  chaves := array_append(coalesce(chaves, '{}'), public.normalizar_nome(final));

  -- quem apontava para uma das grafias passa a apontar para o oficial
  UPDATE public.mapeamento_nomes SET valor = final
  WHERE tipo = 'cliente' AND public.normalizar_nome(valor) = ANY (chaves);

  INSERT INTO public.mapeamento_nomes (tipo, texto_original, valor)
  SELECT 'cliente', c, final FROM unnest(chaves) c
  ON CONFLICT (tipo, texto_original) DO UPDATE SET valor = EXCLUDED.valor;

  UPDATE public.vendas SET cliente = final, cliente_original = coalesce(cliente_original, cliente)
  WHERE public.normalizar_nome(cliente) = ANY (chaves) AND cliente IS DISTINCT FROM final;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.padronizar_clientes(text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.padronizar_clientes(text[], text) TO authenticated;

-- Desfaz um nome oficial: apaga os mapeamentos e devolve às vendas o nome como veio.
CREATE OR REPLACE FUNCTION public.desfazer_padronizacao_cliente(oficial text)
  RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  n integer;
BEGIN
  IF NOT public.pode('metas_importar', 'metas_lancamentos', 'metas_vendas') THEN
    RAISE EXCEPTION 'Sem permissão para padronizar clientes';
  END IF;
  DELETE FROM public.mapeamento_nomes WHERE tipo = 'cliente' AND valor = oficial;
  -- sem mapeamento, o trigger não troca de novo
  UPDATE public.vendas SET cliente = cliente_original, cliente_original = NULL
  WHERE cliente = oficial AND cliente_original IS NOT NULL;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.desfazer_padronizacao_cliente(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.desfazer_padronizacao_cliente(text) TO authenticated;
