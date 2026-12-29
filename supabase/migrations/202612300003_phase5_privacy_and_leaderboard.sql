-- Phase 5: Strict Cross-User Privacy Masking RPCs, Chart Sharing & Real-Time Leaderboard

CREATE OR REPLACE FUNCTION public.caller_jwt_role()
RETURNS text
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_role text := NULLIF(current_setting('request.jwt.claim.role', true), '');
  v_claims_raw text := NULLIF(current_setting('request.jwt.claims', true), '');
BEGIN
  IF v_role IS NOT NULL THEN
    RETURN v_role;
  END IF;
  IF v_claims_raw IS NOT NULL THEN
    BEGIN
      v_role := NULLIF((v_claims_raw::jsonb ->> 'role'), '');
      IF v_role IS NOT NULL THEN
        RETURN v_role;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
  IF current_user IN ('authenticated', 'anon', 'service_role') THEN
    RETURN current_user::text;
  END IF;
  RETURN '';
END;
$$;

-- ============================================================
-- 1. Track Snapshot Baseline Date for Daily Rank Movement
-- ============================================================
ALTER TABLE public.leaderboard_snapshots
  ADD COLUMN IF NOT EXISTS previous_rank integer,
  ADD COLUMN IF NOT EXISTS snapshot_date date NOT NULL DEFAULT public.dhaka_date(now());

-- Enable Realtime on leaderboard_snapshots (privacy-safe summary only; zero hidden trade fields)
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.leaderboard_snapshots;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ============================================================
-- 2. Privacy-Safe Public Trader Directory & Profile RPCs
--    NEVER returns hidden fields (lot_size, risk, money, broker, nickname, strategy, feedback, tags, notes)
-- ============================================================
CREATE OR REPLACE FUNCTION public.search_public_traders(p_query text DEFAULT '')
RETURNS TABLE (
  id uuid,
  username text,
  display_name text,
  registered_date_dhaka date
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    p.username,
    p.display_name,
    p.registered_date_dhaka
  FROM public.profiles p
  WHERE public.is_active_trader(auth.uid())
    AND p.is_banned = false
    AND (
      COALESCE(trim(p_query), '') = ''
      OR p.username ILIKE '%' || trim(p_query) || '%'
      OR COALESCE(p.display_name, '') ILIKE '%' || trim(p_query) || '%'
    )
  ORDER BY p.username ASC
  LIMIT 50;
$$;

CREATE OR REPLACE FUNCTION public.get_public_trader_overview(p_username text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_target public.profiles%ROWTYPE;
BEGIN
  IF v_caller IS NULL OR public.is_user_banned(v_caller) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_target
  FROM public.profiles
  WHERE lower(username) = lower(trim(p_username))
    AND is_banned = false
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN jsonb_build_object(
    'profile', jsonb_build_object(
      'id', v_target.id,
      'username', v_target.username,
      'display_name', v_target.display_name,
      'registered_date_dhaka', v_target.registered_date_dhaka
    ),
    'discipline_flags', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', df.id,
          'flag_date', df.flag_date,
          'message', df.message
        ) ORDER BY df.flag_date DESC
      )
      FROM public.discipline_flags df
      WHERE df.user_id = v_target.id
    ), '[]'::jsonb),
    -- Strictly ONLY Section 10 permitted columns; hidden fields are NEVER selected or returned
    'trades', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', t.id,
          'asset', t.asset,
          'direction', t.direction,
          'opened_at', t.opened_at,
          'opened_date_dhaka', t.opened_date_dhaka,
          'entry_price', t.entry_price,
          'stop_loss', t.stop_loss,
          'take_profit', t.take_profit,
          'has_defined_edge', t.has_defined_edge,
          'is_rule_violation', t.is_rule_violation,
          'risk_followed', t.risk_followed,
          'status', t.status,
          'closed_at', t.closed_at,
          'closed_date_dhaka', t.closed_date_dhaka,
          'exit_price', t.exit_price,
          'net_r', t.net_r,
          'result', t.result
        ) ORDER BY t.opened_at DESC
      )
      FROM public.trades t
      WHERE t.user_id = v_target.id
    ), '[]'::jsonb),
    -- Strictly ONLY shared & privacy-confirmed charts
    'shared_charts', COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id', tc.id,
          'trade_id', tc.trade_id,
          'phase', tc.phase,
          'source_type', tc.source_type,
          'tradingview_url', CASE WHEN tc.source_type = 'tradingview_link' THEN tc.tradingview_url ELSE NULL END,
          'storage_path', CASE WHEN tc.source_type = 'storage_image' THEN tc.storage_path ELSE NULL END,
          'reason', tc.reason,
          'created_at', tc.created_at
        ) ORDER BY tc.created_at ASC
      )
      FROM public.trade_charts tc
      WHERE tc.user_id = v_target.id
        AND tc.is_shared = true
        AND tc.privacy_confirmed_at IS NOT NULL
    ), '[]'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_trader_overview(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_public_trader_overview(text) TO authenticated, service_role;

-- ============================================================
-- 3. Leaderboard Query & Live Snapshot Sync
-- ============================================================
CREATE OR REPLACE FUNCTION public.get_leaderboard_period(
  p_period_type text,
  p_period_key text
)
RETURNS TABLE (
  user_id uuid,
  username text,
  display_name text,
  net_r numeric,
  trade_count bigint,
  wins bigint,
  losses bigint,
  win_rate_pct numeric,
  discipline_flags_count bigint,
  min_required integer,
  is_ranked boolean,
  live_rank integer,
  previous_rank integer,
  rank_delta integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_min integer;
  v_start_date date;
  v_end_date date;
  v_year integer;
  v_month integer;
  v_week integer;
  v_jan4 date;
  v_week1_mon date;
BEGIN
  IF v_caller IS NULL AND public.caller_jwt_role() <> 'service_role' THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;
  IF v_caller IS NOT NULL AND public.is_user_banned(v_caller) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_period_type = 'weekly' THEN
    v_min := 3;
    -- p_period_key format: YYYY-Www (ISO week Mon-Sun)
    v_year := split_part(p_period_key, '-W', 1)::integer;
    v_week := split_part(p_period_key, '-W', 2)::integer;
    v_jan4 := make_date(v_year, 1, 4);
    v_week1_mon := v_jan4 - ((EXTRACT(ISODOW FROM v_jan4)::integer) - 1);
    v_start_date := v_week1_mon + ((v_week - 1) * 7);
    v_end_date := v_start_date + 6;
  ELSIF p_period_type = 'monthly' THEN
    v_min := 10;
    v_year := split_part(p_period_key, '-', 1)::integer;
    v_month := split_part(p_period_key, '-', 2)::integer;
    v_start_date := make_date(v_year, v_month, 1);
    v_end_date := (v_start_date + interval '1 month - 1 day')::date;
  ELSIF p_period_type = 'yearly' THEN
    v_min := 30;
    v_year := p_period_key::integer;
    v_start_date := make_date(v_year, 1, 1);
    v_end_date := make_date(v_year, 12, 31);
  ELSIF p_period_type = 'overall' THEN
    v_min := 30;
    v_start_date := NULL;
    v_end_date := NULL;
  ELSE
    RAISE EXCEPTION 'Invalid period type';
  END IF;

  RETURN QUERY
  WITH period_trades AS (
    SELECT
      t.user_id,
      COUNT(*) AS trade_count,
      COALESCE(SUM(t.net_r), 0)::numeric(12,4) AS net_r,
      COUNT(*) FILTER (WHERE t.result = 'win') AS wins,
      COUNT(*) FILTER (WHERE t.result = 'loss') AS losses
    FROM public.trades t
    WHERE t.status = 'closed'
      AND t.closed_date_dhaka IS NOT NULL
      AND (v_start_date IS NULL OR t.closed_date_dhaka >= v_start_date)
      AND (v_end_date IS NULL OR t.closed_date_dhaka <= v_end_date)
    GROUP BY t.user_id
  ),
  flag_counts AS (
    SELECT
      df.user_id,
      COUNT(*) AS flags_cnt
    FROM public.discipline_flags df
    WHERE (v_start_date IS NULL OR df.flag_date >= v_start_date)
      AND (v_end_date IS NULL OR df.flag_date <= v_end_date)
    GROUP BY df.user_id
  ),
  base AS (
    SELECT
      p.id AS user_id,
      p.username,
      p.display_name,
      COALESCE(pt.net_r, 0)::numeric(12,4) AS net_r,
      COALESCE(pt.trade_count, 0) AS trade_count,
      COALESCE(pt.wins, 0) AS wins,
      COALESCE(pt.losses, 0) AS losses,
      CASE
        WHEN COALESCE(pt.wins, 0) + COALESCE(pt.losses, 0) > 0
          THEN ROUND((pt.wins::numeric / (pt.wins + pt.losses)::numeric) * 100, 1)
        ELSE NULL
      END AS win_rate_pct,
      COALESCE(fc.flags_cnt, 0) AS discipline_flags_count,
      v_min AS min_required,
      (COALESCE(pt.trade_count, 0) >= v_min) AS is_ranked
    FROM public.profiles p
    LEFT JOIN period_trades pt ON pt.user_id = p.id
    LEFT JOIN flag_counts fc ON fc.user_id = p.id
    WHERE p.is_banned = false
      AND COALESCE(pt.trade_count, 0) > 0
  ),
  ranked AS (
    SELECT
      b.*,
      CASE
        WHEN b.is_ranked THEN
          ROW_NUMBER() OVER (
            PARTITION BY b.is_ranked
            ORDER BY b.net_r DESC, b.trade_count DESC, b.username ASC
          )::integer
        ELSE NULL
      END AS live_rank
    FROM base b
  )
  SELECT
    r.user_id,
    r.username,
    r.display_name,
    r.net_r,
    r.trade_count,
    r.wins,
    r.losses,
    r.win_rate_pct,
    r.discipline_flags_count,
    r.min_required,
    r.is_ranked,
    r.live_rank,
    ls.previous_rank,
    CASE
      WHEN r.live_rank IS NOT NULL AND ls.previous_rank IS NOT NULL
        THEN (ls.previous_rank - r.live_rank)
      ELSE NULL
    END AS rank_delta
  FROM ranked r
  LEFT JOIN public.leaderboard_snapshots ls
    ON ls.period_type = p_period_type
   AND ls.period_key = p_period_key
   AND ls.user_id = r.user_id
  ORDER BY
    r.is_ranked DESC,
    r.live_rank ASC NULLS LAST,
    r.net_r DESC,
    r.username ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_leaderboard_period(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_leaderboard_period(text, text) TO authenticated, service_role;

-- Sync leaderboard_snapshots automatically when trades change (triggers Realtime!)
CREATE OR REPLACE FUNCTION public.sync_leaderboard_snapshots_for_date(p_closed_date date)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today date := public.dhaka_date(now());
  v_week_key text := to_char(p_closed_date, 'IYYY-"W"IW');
  v_month_key text := to_char(p_closed_date, 'YYYY-MM');
  v_year_key text := to_char(p_closed_date, 'YYYY');
  v_pair record;
BEGIN
  FOR v_pair IN
    SELECT * FROM (VALUES
      ('weekly'::text, v_week_key),
      ('monthly'::text, v_month_key),
      ('yearly'::text, v_year_key),
      ('overall'::text, 'all'::text)
    ) AS t(ptype, pkey)
  LOOP
    -- Preserve prior rank before updating when day rolls or first snapshot
    INSERT INTO public.leaderboard_snapshots (
      period_type, period_key, user_id, rank, previous_rank, net_r, trade_count, snapshot_date, snapshot_at
    )
    SELECT
      v_pair.ptype,
      v_pair.pkey,
      lb.user_id,
      lb.live_rank,
      lb.live_rank,
      lb.net_r,
      lb.trade_count::integer,
      v_today,
      now()
    FROM public.get_leaderboard_period(v_pair.ptype, v_pair.pkey) lb
    WHERE lb.is_ranked AND lb.live_rank IS NOT NULL
    ON CONFLICT (period_type, period_key, user_id) DO UPDATE SET
      previous_rank = CASE
        WHEN leaderboard_snapshots.snapshot_date < v_today THEN leaderboard_snapshots.rank
        ELSE COALESCE(leaderboard_snapshots.previous_rank, leaderboard_snapshots.rank)
      END,
      rank = EXCLUDED.rank,
      net_r = EXCLUDED.net_r,
      trade_count = EXCLUDED.trade_count,
      snapshot_date = v_today,
      snapshot_at = now();

    DELETE FROM public.leaderboard_snapshots ls
    WHERE ls.period_type = v_pair.ptype
      AND ls.period_key = v_pair.pkey
      AND NOT EXISTS (
        SELECT 1 FROM public.get_leaderboard_period(v_pair.ptype, v_pair.pkey) lb
        WHERE lb.is_ranked AND lb.user_id = ls.user_id
      );
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.after_trade_leaderboard_sync()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.status = 'closed' AND NEW.closed_date_dhaka IS NOT NULL THEN
    PERFORM public.sync_leaderboard_snapshots_for_date(NEW.closed_date_dhaka);
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.status = 'closed' AND OLD.closed_date_dhaka IS NOT NULL THEN
    IF TG_OP = 'DELETE' OR OLD.closed_date_dhaka IS DISTINCT FROM NEW.closed_date_dhaka OR NEW.status <> 'closed' THEN
      PERFORM public.sync_leaderboard_snapshots_for_date(OLD.closed_date_dhaka);
    END IF;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_trades_leaderboard_sync ON public.trades;
CREATE TRIGGER trg_trades_leaderboard_sync
  AFTER INSERT OR UPDATE OR DELETE ON public.trades
  FOR EACH ROW EXECUTE FUNCTION public.after_trade_leaderboard_sync();
