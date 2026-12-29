-- Phase 1: Storage Buckets, Privacy-Safe RPCs, Breach RPC & Realtime

-- ============================================================
-- 1. Private Storage Buckets & RLS
-- ============================================================
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('trade-charts', 'trade-charts', false),
  ('chat-images', 'chat-images', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS trade_charts_select ON storage.objects;
CREATE POLICY trade_charts_select ON storage.objects
  FOR SELECT USING (
    bucket_id = 'trade-charts'
    AND (
      public.is_admin()
      OR (NOT public.is_user_banned() AND (storage.foldername(name))[1] = auth.uid()::text)
    )
  );

DROP POLICY IF EXISTS trade_charts_insert ON storage.objects;
CREATE POLICY trade_charts_insert ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'trade-charts'
    AND public.is_active_trader()
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS trade_charts_delete ON storage.objects;
CREATE POLICY trade_charts_delete ON storage.objects
  FOR DELETE USING (
    bucket_id = 'trade-charts'
    AND (
      public.is_admin()
      OR (public.is_active_trader() AND (storage.foldername(name))[1] = auth.uid()::text)
    )
  );

DROP POLICY IF EXISTS chat_images_select ON storage.objects;
CREATE POLICY chat_images_select ON storage.objects
  FOR SELECT USING (
    bucket_id = 'chat-images'
    AND (
      public.is_admin()
      OR (
        public.is_active_trader()
        AND (
          (storage.foldername(name))[1] = auth.uid()::text
          OR EXISTS (
            SELECT 1 FROM public.direct_messages dm
            WHERE dm.image_storage_path = name
              AND dm.expires_at > now()
              AND auth.uid() IN (dm.sender_id, dm.recipient_id)
          )
          OR EXISTS (
            SELECT 1 FROM public.public_messages pm
            WHERE pm.image_storage_path = name
              AND pm.expires_at > now()
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS chat_images_insert ON storage.objects;
CREATE POLICY chat_images_insert ON storage.objects
  FOR INSERT WITH CHECK (
    bucket_id = 'chat-images'
    AND public.is_active_trader()
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS chat_images_delete ON storage.objects;
CREATE POLICY chat_images_delete ON storage.objects
  FOR DELETE USING (
    bucket_id = 'chat-images' AND public.is_admin()
  );

-- ============================================================
-- 2. Server-Only Breach RPC (Invoked ONLY after server password re-check)
-- ============================================================
CREATE OR REPLACE FUNCTION public.mark_account_breached_verified(
  p_account_id uuid,
  p_user_id uuid
)
RETURNS public.accounts
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_acc public.accounts;
BEGIN
  PERFORM set_config('app.breach_verified', 'true', true);

  UPDATE public.accounts
  SET is_breached = true,
      breached_at = now()
  WHERE id = p_account_id
    AND user_id = p_user_id
    AND is_breached = false
  RETURNING * INTO v_acc;

  IF NOT FOUND THEN
    SELECT * INTO v_acc FROM public.accounts WHERE id = p_account_id AND user_id = p_user_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Account not found';
    END IF;
    IF v_acc.is_breached THEN
      RAISE EXCEPTION 'Account is already permanently breached';
    END IF;
  END IF;

  RETURN v_acc;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_account_breached_verified(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_account_breached_verified(uuid, uuid) TO service_role;

-- ============================================================
-- 3. Account Progress & Drawdown Estimate Query (Logged Closed Trades)
-- ============================================================
CREATE OR REPLACE FUNCTION public.get_accounts_with_estimates()
RETURNS TABLE (
  id uuid,
  account_type text,
  firm_or_broker_name text,
  nickname text,
  size numeric,
  currency text,
  usd_conversion_rate numeric,
  phase text,
  daily_loss_limit numeric,
  max_drawdown numeric,
  profit_target numeric,
  max_risk_per_trade numeric,
  is_breached boolean,
  breached_at timestamptz,
  created_at timestamptz,
  closed_pnl_amount numeric,
  closed_pnl_usd numeric,
  today_closed_pnl_amount numeric,
  today_closed_pnl_usd numeric,
  trade_count bigint,
  open_trade_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH today_ref AS (
    SELECT public.dhaka_date(now()) AS today_date
  ),
  partial_agg AS (
    SELECT
      pc.trade_account_id,
      COALESCE(SUM(pc.net_pnl_amount), 0) AS partial_pnl_amount,
      COALESCE(SUM(pc.net_pnl_usd), 0) AS partial_pnl_usd,
      COALESCE(SUM(pc.net_pnl_amount) FILTER (WHERE pc.closed_date_dhaka = (SELECT today_date FROM today_ref)), 0) AS today_partial_amount,
      COALESCE(SUM(pc.net_pnl_usd) FILTER (WHERE pc.closed_date_dhaka = (SELECT today_date FROM today_ref)), 0) AS today_partial_usd
    FROM public.trade_partial_closes pc
    GROUP BY pc.trade_account_id
  ),
  ta_agg AS (
    SELECT
      ta.account_id,
      COUNT(*) AS trade_count,
      COUNT(*) FILTER (WHERE t.status <> 'closed') AS open_trade_count,
      COALESCE(SUM(
        CASE
          WHEN t.status = 'closed' AND pa.trade_account_id IS NULL THEN COALESCE(ta.net_pnl_amount, 0)
          ELSE COALESCE(pa.partial_pnl_amount, 0)
        END
      ), 0) AS closed_pnl_amount,
      COALESCE(SUM(
        CASE
          WHEN t.status = 'closed' AND pa.trade_account_id IS NULL THEN COALESCE(ta.net_pnl_usd, 0)
          ELSE COALESCE(pa.partial_pnl_usd, 0)
        END
      ), 0) AS closed_pnl_usd,
      COALESCE(SUM(
        CASE
          WHEN t.status = 'closed' AND pa.trade_account_id IS NULL AND t.closed_date_dhaka = (SELECT today_date FROM today_ref)
            THEN COALESCE(ta.net_pnl_amount, 0)
          ELSE COALESCE(pa.today_partial_amount, 0)
        END
      ), 0) AS today_closed_pnl_amount,
      COALESCE(SUM(
        CASE
          WHEN t.status = 'closed' AND pa.trade_account_id IS NULL AND t.closed_date_dhaka = (SELECT today_date FROM today_ref)
            THEN COALESCE(ta.net_pnl_usd, 0)
          ELSE COALESCE(pa.today_partial_usd, 0)
        END
      ), 0) AS today_closed_pnl_usd
    FROM public.trade_accounts ta
    JOIN public.trades t ON t.id = ta.trade_id
    LEFT JOIN partial_agg pa ON pa.trade_account_id = ta.id
    GROUP BY ta.account_id
  )
  SELECT
    a.id,
    a.account_type,
    a.firm_or_broker_name,
    a.nickname,
    a.size,
    a.currency,
    a.usd_conversion_rate,
    a.phase,
    a.daily_loss_limit,
    a.max_drawdown,
    a.profit_target,
    a.max_risk_per_trade,
    a.is_breached,
    a.breached_at,
    a.created_at,
    COALESCE(g.closed_pnl_amount, 0) AS closed_pnl_amount,
    COALESCE(g.closed_pnl_usd, 0) AS closed_pnl_usd,
    COALESCE(g.today_closed_pnl_amount, 0) AS today_closed_pnl_amount,
    COALESCE(g.today_closed_pnl_usd, 0) AS today_closed_pnl_usd,
    COALESCE(g.trade_count, 0) AS trade_count,
    COALESCE(g.open_trade_count, 0) AS open_trade_count
  FROM public.accounts a
  LEFT JOIN ta_agg g ON g.account_id = a.id
  WHERE a.user_id = auth.uid()
    AND NOT public.is_user_banned(auth.uid())
  ORDER BY a.created_at DESC;
$$;

-- ============================================================
-- 4. AI Readiness Context Function (Section 14: logged-in user only)
-- ============================================================
CREATE OR REPLACE FUNCTION public.get_trader_ai_context()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR public.is_user_banned(v_uid) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  RETURN jsonb_build_object(
    'generated_at_utc', now(),
    'timezone', 'Asia/Dhaka',
    'accounts', COALESCE((
      SELECT jsonb_agg(to_jsonb(a)) FROM public.accounts a WHERE a.user_id = v_uid
    ), '[]'::jsonb),
    'open_trades', COALESCE((
      SELECT jsonb_agg(to_jsonb(t)) FROM public.trades t WHERE t.user_id = v_uid AND t.status <> 'closed'
    ), '[]'::jsonb),
    'trade_history', COALESCE((
      SELECT jsonb_agg(to_jsonb(t) ORDER BY t.opened_at DESC)
      FROM public.trades t WHERE t.user_id = v_uid AND t.status = 'closed'
    ), '[]'::jsonb),
    'discipline', jsonb_build_object(
      'flags', COALESCE((
        SELECT jsonb_agg(to_jsonb(df) ORDER BY df.flag_date DESC)
        FROM public.discipline_flags df WHERE df.user_id = v_uid
      ), '[]'::jsonb),
      'feedback', COALESCE((
        SELECT jsonb_agg(to_jsonb(fb) ORDER BY fb.feedback_date DESC)
        FROM public.daily_feedback fb WHERE fb.user_id = v_uid
      ), '[]'::jsonb)
    )
  );
END;
$$;

-- ============================================================
-- 5. Enable Supabase Realtime on Live Tables
-- ============================================================
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.accounts;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.trades;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.direct_messages;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.public_messages;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
