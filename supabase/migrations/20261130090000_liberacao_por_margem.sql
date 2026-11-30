-- ============================================================
-- Pedidos do cliente em 2026-11-30
--  1. Cotação não precisa mais de aprovação da gestão: o consultor envia o orçamento direto,
--     desde que a menor margem líquida dos itens seja >= margem mínima (configuracoes.margem_minima = 2%).
--     Abaixo de 2% trava; só libera se a gestão aprovar aquela cotação.
--  2. Toda a equipe vê e edita todos os clientes (antes cada consultor via só a própria carteira).
--     Transferir o responsável e excluir continuam como antes.
--  Corrige também: o consultor com a tela aberta durante a aprovação regravava aprovacao_status
--  ('pendente') por cima do 'aprovada' e depois não conseguia enviar.
-- Rollback: supabase/rollback/20261130090000_liberacao_por_margem_down.sql
-- ============================================================

-- ── 1. Margem mínima de 2% ─────────────────────────────────
UPDATE public.configuracoes SET margem_minima = 0.02 WHERE id = 1;

-- Liberada para o cliente: aprovada pela gestão OU todos os itens com margem líquida >= mínimo
CREATE OR REPLACE FUNCTION public.cotacao_coberta(cot uuid)
  RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT c.aprovacao_status = 'aprovada'
      OR coalesce(public.cotacao_margem_minima(c.id), -1)
         >= coalesce((SELECT margem_minima FROM public.configuracoes WHERE id = 1), 0) - 0.000001
  FROM public.cotacoes c
  WHERE c.id = cot;
$$;
GRANT EXECUTE ON FUNCTION public.cotacao_coberta(uuid) TO authenticated;

-- Corpo igual ao de 20261109090000_permissoes_usuario.sql; mudam a mensagem e a proteção do aprovacao_status
CREATE OR REPLACE FUNCTION public.cotacoes_regras()
  RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE
  eh_admin boolean := auth.uid() IS NULL OR public.pode('aprovacoes');
  mudou_status boolean := TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status;
BEGIN
  IF NEW.status = 'enviada' AND mudou_status AND NEW.enviada_em IS NULL THEN
    NEW.enviada_em := now();
  END IF;

  IF NEW.status = 'perdida' AND coalesce(trim(NEW.motivo_perda), '') = '' THEN
    RAISE EXCEPTION 'Informe o motivo da perda da cotação';
  END IF;

  -- Cliente aprovou: abre o pedido
  IF NEW.status = 'efetivada' AND mudou_status THEN
    NEW.efetivada_em := coalesce(NEW.efetivada_em, now());
    IF NEW.pedido_status IS NULL THEN
      NEW.pedido_status := 'aguardando';
      NEW.pagamento_status := coalesce(NEW.pagamento_status, 'em_aberto');
    END IF;
  END IF;

  -- Enviar/efetivar: livre com margem >= mínimo; abaixo disso só com aprovação da gestão
  IF NEW.status IN ('aprovada', 'enviada', 'efetivada') AND mudou_status THEN
    IF eh_admin THEN
      IF auth.uid() IS NOT NULL AND (NEW.status = 'aprovada' OR NOT coalesce(public.cotacao_coberta(NEW.id), false)) THEN
        NEW.aprovacao_status := 'aprovada';
        NEW.aprovado_por := auth.uid();
        NEW.aprovado_em := now();
        NEW.aprovacao_margem := public.cotacao_margem_minima(NEW.id);
      END IF;
    ELSIF NEW.status = 'aprovada' THEN
      RAISE EXCEPTION 'Somente a gestão pode aprovar a cotação';
    ELSIF NOT coalesce(public.cotacao_coberta(NEW.id), false) THEN
      RAISE EXCEPTION 'Margem líquida abaixo do mínimo: envie a cotação para a gestão aprovar antes de mandar ao cliente';
    END IF;
  END IF;

  IF NOT eh_admin THEN
    -- consultor só pode pedir aprovação (pendente); decisão é da gestão e não se desfaz pelo consultor
    IF TG_OP = 'INSERT' THEN
      IF NEW.aprovacao_status IN ('aprovada', 'reprovada') THEN NEW.aprovacao_status := NULL; END IF;
      NEW.aprovado_por := NULL; NEW.aprovado_em := NULL; NEW.aprovacao_margem := NULL;
    ELSE
      IF OLD.aprovacao_status = 'aprovada'
         OR (NEW.aprovacao_status IN ('aprovada', 'reprovada') AND NEW.aprovacao_status IS DISTINCT FROM OLD.aprovacao_status) THEN
        NEW.aprovacao_status := OLD.aprovacao_status;
      END IF;
      NEW.aprovado_por := OLD.aprovado_por; NEW.aprovado_em := OLD.aprovado_em; NEW.aprovacao_margem := OLD.aprovacao_margem;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Corpo igual ao de 20261109090000_permissoes_usuario.sql, só muda a mensagem
CREATE OR REPLACE FUNCTION public.salvar_itens_cotacao(p_cotacao uuid, p_itens jsonb)
  RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'public'
AS $$
DECLARE
  st text;
BEGIN
  SELECT status INTO st FROM public.cotacoes WHERE id = p_cotacao;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cotação não encontrada'; END IF;

  DELETE FROM public.cotacao_itens WHERE cotacao_id = p_cotacao;
  INSERT INTO public.cotacao_itens (cotacao_id, ordem, produto_id, produto_nome, fornecedor, quantidade, unidade, preco_tabela,
                                    desconto, frete, descarga, data_inicial, data_final, margem, comissao, preco_cliente, vencimento, vencimento_obs)
  SELECT p_cotacao, x.ordem, x.produto_id, x.produto_nome, x.fornecedor, coalesce(x.quantidade, 0), x.unidade, coalesce(x.preco_tabela, 0),
         coalesce(x.desconto, 0), coalesce(x.frete, 0), coalesce(x.descarga, 0), x.data_inicial, x.data_final, coalesce(x.margem, 0), coalesce(x.comissao, 0),
         coalesce(x.preco_cliente, 0), x.vencimento, coalesce(x.vencimento_obs, false)
  FROM jsonb_to_recordset(p_itens) AS x(ordem int, produto_id uuid, produto_nome text, fornecedor text, quantidade numeric, unidade text,
       preco_tabela numeric, desconto numeric, frete numeric, descarga numeric, data_inicial date, data_final date, margem numeric, comissao numeric,
       preco_cliente numeric, vencimento date, vencimento_obs boolean);

  IF st IN ('aprovada', 'enviada', 'efetivada') AND NOT public.pode('aprovacoes') AND NOT coalesce(public.cotacao_coberta(p_cotacao), false) THEN
    RAISE EXCEPTION 'Margem líquida abaixo do mínimo: envie a cotação para a gestão aprovar';
  END IF;
END;
$$;

-- ── 2. Clientes: toda a equipe vê e edita ──────────────────
-- (policies são aditivas; cliente_contatos segue o acesso ao cliente)
DROP POLICY IF EXISTS "equipe_select_clientes" ON public.clientes;
CREATE POLICY "equipe_select_clientes" ON public.clientes FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "equipe_update_clientes" ON public.clientes;
CREATE POLICY "equipe_update_clientes" ON public.clientes FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
