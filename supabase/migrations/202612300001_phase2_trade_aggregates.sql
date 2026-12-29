-- Phase 2: Strategy Word-Count Guard, Trade Aggregates, Partial Close Sync & Atomic RPCs

-- ============================================================
-- 1. Enforce 2 to 3 words on strategy_versions.name
-- ============================================================
ALTER TABLE public.strategy_versions
  DROP CONSTRAINT IF EXISTS strategy_versions_name_words;

ALTER TABLE public.strategy_versions
  ADD CONSTRAINT strategy_versions_name_words CHECK (
    array_length(regexp_split_to_array(trim(name), '\s+'), 1) BETWEEN 2 AND 3
  );

-- ============================================================
-- 2. Enhance guard_trades() for aggregate recalculation & breached account opening check
-- ============================================================
CREATE OR REPLACE FUNCTION public.guard_trades()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_now timestamptz := now();
  v_elem jsonb;
  v_violation boolean := false;
  v_recalc boolean := (
    COALESCE(current_setting('app.recalculating_trade', true), '') = 'true'
    AND pg_trigger_depth() > 0
  );
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT public.is_admin_override() THEN
      IF v_now >= OLD.entry_lock_at THEN
        RAISE EXCEPTION 'Trade entry is locked and cannot be deleted';
      END IF;
      IF OLD.closed_at IS NOT NULL AND v_now >= OLD.close_lock_at THEN
        RAISE EXCEPTION 'Trade close data is locked and cannot be deleted';
      END IF;
      IF EXISTS (
        SELECT 1 FROM public.trade_partial_closes
        WHERE trade_id = OLD.id AND v_now >= close_lock_at
      ) THEN
        RAISE EXCEPTION 'Locked partial closes prevent deleting this trade';
      END IF;
    END IF;
    RETURN OLD;
  END IF;

  -- Skip full time/lock re-validation during internal child-table aggregate sync
  IF TG_OP = 'UPDATE' AND v_recalc THEN
    IF NEW.closed_at IS NOT NULL THEN
      NEW.closed_date_dhaka := public.dhaka_date(NEW.closed_at);
      NEW.close_lock_at := public.compute_trade_lock_at(NEW.closed_at);
    ELSE
      NEW.closed_date_dhaka := NULL;
      NEW.close_lock_at := NULL;
    END IF;

    IF NEW.status = 'closed' AND NEW.net_r IS NOT NULL THEN
      IF NEW.net_r > 0.1 THEN
        NEW.result := 'win';
      ELSIF NEW.net_r < -0.1 THEN
        NEW.result := 'loss';
      ELSE
        NEW.result := 'breakeven';
      END IF;
    ELSE
      NEW.result := NULL;
    END IF;

    NEW.updated_at := v_now;
    RETURN NEW;
  END IF;

  -- Validate timestamps against server time
  IF NEW.opened_at > v_now THEN
    RAISE EXCEPTION 'Opening time cannot be in the future';
  END IF;

  IF NEW.closed_at IS NOT NULL THEN
    IF NEW.closed_at > v_now THEN
      RAISE EXCEPTION 'Closing time cannot be in the future';
    END IF;
    IF NEW.closed_at < NEW.opened_at THEN
      RAISE EXCEPTION 'Closing time cannot be before opening time';
    END IF;
  END IF;

  NEW.opened_date_dhaka := public.dhaka_date(NEW.opened_at);
  NEW.entry_lock_at := public.compute_trade_lock_at(NEW.opened_at);

  IF NEW.closed_at IS NOT NULL THEN
    NEW.closed_date_dhaka := public.dhaka_date(NEW.closed_at);
    NEW.close_lock_at := public.compute_trade_lock_at(NEW.closed_at);
  ELSE
    NEW.closed_date_dhaka := NULL;
    NEW.close_lock_at := NULL;
  END IF;

  -- Defined edge forced false for No Strategy
  IF NEW.strategy_version_id IS NULL THEN
    NEW.has_defined_edge := false;
    v_violation := true;
  ELSE
    FOR v_elem IN SELECT * FROM jsonb_array_elements(COALESCE(NEW.rule_checks, '[]'::jsonb))
    LOOP
      IF COALESCE((v_elem->>'required')::boolean, false) = true
         AND COALESCE((v_elem->>'checked')::boolean, false) = false THEN
        v_violation := true;
        EXIT;
      END IF;
    END LOOP;
  END IF;
  NEW.is_rule_violation := v_violation;

  -- Compute win/loss/breakeven result when closed
  IF NEW.status = 'closed' AND NEW.net_r IS NOT NULL THEN
    IF NEW.net_r > 0.1 THEN
      NEW.result := 'win';
    ELSIF NEW.net_r < -0.1 THEN
      NEW.result := 'loss';
    ELSE
      NEW.result := 'breakeven';
    END IF;
  ELSIF NEW.status <> 'closed' THEN
    NEW.result := NULL;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NOT public.is_admin_override() AND v_now >= NEW.entry_lock_at THEN
      RAISE EXCEPTION 'Backdated trades past the entry lock deadline are not allowed';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Moving opened_at forward must still respect breached accounts & existing partial closes
    IF NEW.opened_at IS DISTINCT FROM OLD.opened_at THEN
      IF EXISTS (
        SELECT 1
        FROM public.trade_accounts ta
        JOIN public.accounts a ON a.id = ta.account_id
        WHERE ta.trade_id = NEW.id
          AND a.is_breached = true
          AND NEW.opened_at > a.breached_at
      ) THEN
        RAISE EXCEPTION 'Breached account cannot take trades opened after breach time';
      END IF;

      IF EXISTS (
        SELECT 1
        FROM public.trade_partial_closes pc
        WHERE pc.trade_id = NEW.id
          AND pc.closed_at < NEW.opened_at
      ) THEN
        RAISE EXCEPTION 'Opening time cannot be after an existing partial close time';
      END IF;
    END IF;

    IF NOT public.is_admin_override() THEN
      NEW.edited_by_admin := OLD.edited_by_admin;
      NEW.admin_edit_reason := OLD.admin_edit_reason;
      NEW.admin_edited_at := OLD.admin_edited_at;
      NEW.admin_edited_by := OLD.admin_edited_by;

      -- Enforce entry lock
      IF v_now >= OLD.entry_lock_at THEN
        IF NEW.asset IS DISTINCT FROM OLD.asset
           OR NEW.direction IS DISTINCT FROM OLD.direction
           OR NEW.opened_at IS DISTINCT FROM OLD.opened_at
           OR NEW.entry_price IS DISTINCT FROM OLD.entry_price
           OR NEW.stop_loss IS DISTINCT FROM OLD.stop_loss
           OR NEW.take_profit IS DISTINCT FROM OLD.take_profit
           OR NEW.strategy_version_id IS DISTINCT FROM OLD.strategy_version_id
           OR NEW.rule_checks IS DISTINCT FROM OLD.rule_checks
           OR NEW.has_defined_edge IS DISTINCT FROM OLD.has_defined_edge
           OR NEW.risk_followed IS DISTINCT FROM OLD.risk_followed
           OR NEW.emotion_tag IS DISTINCT FROM OLD.emotion_tag THEN
          RAISE EXCEPTION 'Entry data is locked and read-only';
        END IF;
      ELSIF v_now >= NEW.entry_lock_at THEN
        RAISE EXCEPTION 'Cannot move opening time into an already locked period';
      END IF;

      -- Enforce close lock
      IF OLD.closed_at IS NOT NULL AND v_now >= OLD.close_lock_at THEN
        IF NEW.closed_at IS DISTINCT FROM OLD.closed_at
           OR NEW.exit_price IS DISTINCT FROM OLD.exit_price
           OR NEW.mistake_tags IS DISTINCT FROM OLD.mistake_tags
           OR NEW.exit_notes IS DISTINCT FROM OLD.exit_notes
           OR NEW.status IS DISTINCT FROM OLD.status THEN
          RAISE EXCEPTION 'Close data is locked and read-only';
        END IF;
      ELSIF NEW.closed_at IS NOT NULL AND v_now >= NEW.close_lock_at THEN
        RAISE EXCEPTION 'Cannot set closing time into an already locked period';
      END IF;
    END IF;

    NEW.updated_at := v_now;
    RETURN NEW;
  END IF;

  RETURN NEW;
END;
$$;

-- ============================================================
-- 3. Automatic Recalculation of Trade Accounts & Parent Trade R/Result
-- ============================================================
CREATE OR REPLACE FUNCTION public.recalculate_trade_state(p_trade_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_total_risk_usd numeric(18,4);
  v_total_pnl_usd numeric(18,4);
  v_any_risk_exceeded boolean;
  v_total_accounts int;
  v_closed_accounts int;
  v_partial_accounts int;
  v_has_partials boolean;
  v_max_close timestamptz;
  v_weighted_exit numeric(20,8);
  v_new_status text;
  v_net_r numeric(12,4);
  v_trade_closed_at timestamptz;
BEGIN
  IF p_trade_id IS NULL THEN
    RETURN;
  END IF;

  PERFORM set_config('app.recalculating_trade', 'true', true);

  -- First sync each trade_account that has partial closes
  UPDATE public.trade_accounts ta
  SET
    remaining_lot_size = GREATEST(0, ta.lot_size - COALESCE(pc_agg.sum_lots, 0)),
    net_pnl_amount = CASE
      WHEN COALESCE(pc_agg.cnt, 0) > 0 THEN pc_agg.sum_pnl_amount
      ELSE ta.net_pnl_amount
    END,
    net_pnl_usd = CASE
      WHEN COALESCE(pc_agg.cnt, 0) > 0 THEN pc_agg.sum_pnl_usd
      ELSE ta.net_pnl_usd
    END,
    status = CASE
      WHEN COALESCE(pc_agg.cnt, 0) = 0 THEN
        CASE WHEN ta.net_pnl_amount IS NOT NULL AND ta.closed_at IS NOT NULL THEN 'closed' ELSE 'open' END
      WHEN (ta.lot_size - pc_agg.sum_lots) <= 0.00001 THEN 'closed'
      ELSE 'partially_closed'
    END,
    closed_at = CASE
      WHEN COALESCE(pc_agg.cnt, 0) = 0 THEN ta.closed_at
      WHEN (ta.lot_size - pc_agg.sum_lots) <= 0.00001 THEN pc_agg.max_closed_at
      ELSE NULL
    END
  FROM (
    SELECT
      ta2.id AS trade_account_id,
      COUNT(pc.id) AS cnt,
      COALESCE(SUM(pc.lot_size), 0) AS sum_lots,
      COALESCE(SUM(pc.net_pnl_amount), 0) AS sum_pnl_amount,
      COALESCE(SUM(pc.net_pnl_usd), 0) AS sum_pnl_usd,
      MAX(pc.closed_at) AS max_closed_at
    FROM public.trade_accounts ta2
    LEFT JOIN public.trade_partial_closes pc ON pc.trade_account_id = ta2.id
    WHERE ta2.trade_id = p_trade_id
    GROUP BY ta2.id
  ) pc_agg
  WHERE ta.id = pc_agg.trade_account_id
    AND ta.trade_id = p_trade_id;

  SELECT EXISTS (
    SELECT 1 FROM public.trade_partial_closes WHERE trade_id = p_trade_id
  ) INTO v_has_partials;

  SELECT
    COALESCE(SUM(initial_risk_usd), 0),
    COALESCE(SUM(net_pnl_usd), 0),
    COALESCE(BOOL_OR(exceeds_account_limit), false),
    COUNT(*),
    COUNT(*) FILTER (WHERE status = 'closed'),
    COUNT(*) FILTER (WHERE status = 'partially_closed'),
    MAX(closed_at)
  INTO
    v_total_risk_usd,
    v_total_pnl_usd,
    v_any_risk_exceeded,
    v_total_accounts,
    v_closed_accounts,
    v_partial_accounts,
    v_max_close
  FROM public.trade_accounts
  WHERE trade_id = p_trade_id;

  IF v_total_accounts > 0 AND v_closed_accounts = v_total_accounts THEN
    v_new_status := 'closed';
  ELSIF v_closed_accounts > 0 OR v_partial_accounts > 0 THEN
    v_new_status := 'partially_closed';
  ELSE
    v_new_status := 'open';
  END IF;

  IF v_total_risk_usd > 0 AND (v_new_status = 'closed' OR v_new_status = 'partially_closed') THEN
    v_net_r := ROUND((v_total_pnl_usd / v_total_risk_usd)::numeric, 4);
  ELSE
    v_net_r := NULL;
  END IF;

  IF v_has_partials THEN
    SELECT
      CASE WHEN SUM(lot_size) > 0 THEN SUM(exit_price * lot_size) / SUM(lot_size) ELSE NULL END,
      MAX(closed_at)
    INTO v_weighted_exit, v_trade_closed_at
    FROM public.trade_partial_closes
    WHERE trade_id = p_trade_id;
  END IF;

  UPDATE public.trades t
  SET
    total_initial_risk_usd = v_total_risk_usd,
    risk_limit_exceeded = v_any_risk_exceeded,
    total_net_pnl_usd = CASE
      WHEN v_new_status IN ('closed', 'partially_closed') THEN v_total_pnl_usd
      ELSE NULL
    END,
    net_r = v_net_r,
    status = v_new_status,
    closed_at = CASE
      WHEN v_new_status = 'closed' AND v_has_partials THEN v_trade_closed_at
      WHEN v_new_status = 'closed' THEN COALESCE(t.closed_at, v_max_close)
      ELSE NULL
    END,
    exit_price = CASE
      WHEN v_new_status = 'closed' AND v_has_partials THEN COALESCE(v_weighted_exit, t.exit_price)
      WHEN v_new_status = 'closed' THEN t.exit_price
      ELSE NULL
    END
  WHERE t.id = p_trade_id;

  PERFORM set_config('app.recalculating_trade', 'false', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_trade_accounts()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_now timestamptz := now();
  v_trade public.trades%ROWTYPE;
  v_acc public.accounts%ROWTYPE;
  v_recalc boolean := (
    COALESCE(current_setting('app.recalculating_trade', true), '') = 'true'
    AND pg_trigger_depth() > 0
  );
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT * INTO v_trade FROM public.trades WHERE id = OLD.trade_id;
    IF FOUND AND NOT public.is_admin_override() AND v_now >= v_trade.entry_lock_at THEN
      RAISE EXCEPTION 'Cannot remove an account from a locked trade';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND v_recalc THEN
    NEW.updated_at := v_now;
    RETURN NEW;
  END IF;

  SELECT * INTO v_trade FROM public.trades WHERE id = NEW.trade_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent trade not found';
  END IF;

  SELECT * INTO v_acc FROM public.accounts WHERE id = NEW.account_id;
  IF NOT FOUND OR v_acc.user_id <> v_trade.user_id THEN
    RAISE EXCEPTION 'Account does not belong to this trader';
  END IF;

  IF v_acc.is_breached = true AND v_trade.opened_at > v_acc.breached_at THEN
    RAISE EXCEPTION 'Breached account cannot take trades opened after breach time';
  END IF;

  NEW.user_id := v_trade.user_id;
  NEW.usd_conversion_rate := v_acc.usd_conversion_rate;
  NEW.initial_risk_usd := NEW.initial_risk_amount * v_acc.usd_conversion_rate;
  NEW.risk_percent := (NEW.initial_risk_amount / v_acc.size) * 100.0;
  NEW.exceeds_account_limit := NEW.risk_percent > v_acc.max_risk_per_trade;

  IF NEW.net_pnl_amount IS NOT NULL THEN
    NEW.net_pnl_usd := NEW.net_pnl_amount * v_acc.usd_conversion_rate;
  ELSE
    NEW.net_pnl_usd := NULL;
  END IF;

  IF NEW.closed_at IS NOT NULL THEN
    IF NEW.closed_at > v_now THEN
      RAISE EXCEPTION 'Closing time cannot be in the future';
    END IF;
    IF NEW.closed_at < v_trade.opened_at THEN
      RAISE EXCEPTION 'Closing time cannot be before opening time';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND NOT public.is_admin_override() THEN
    IF v_now >= v_trade.entry_lock_at THEN
      IF NEW.account_id IS DISTINCT FROM OLD.account_id
         OR NEW.lot_size IS DISTINCT FROM OLD.lot_size
         OR NEW.initial_risk_amount IS DISTINCT FROM OLD.initial_risk_amount THEN
        RAISE EXCEPTION 'Initial risk amount and lot size are fixed once entry locks';
      END IF;
    END IF;

    IF v_trade.closed_at IS NOT NULL AND v_now >= v_trade.close_lock_at THEN
      IF NEW.net_pnl_amount IS DISTINCT FROM OLD.net_pnl_amount
         OR NEW.status IS DISTINCT FROM OLD.status
         OR NEW.closed_at IS DISTINCT FROM OLD.closed_at THEN
        RAISE EXCEPTION 'Closed account P&L is locked';
      END IF;
    END IF;

    IF NEW.closed_at IS NOT NULL AND v_now >= public.compute_trade_lock_at(NEW.closed_at) THEN
      IF NEW.closed_at IS DISTINCT FROM OLD.closed_at
         OR NEW.net_pnl_amount IS DISTINCT FROM OLD.net_pnl_amount THEN
        RAISE EXCEPTION 'Cannot set closing time into an already locked period';
      END IF;
    END IF;
  END IF;

  NEW.updated_at := v_now;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.after_trade_child_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_trade_id uuid := COALESCE(NEW.trade_id, OLD.trade_id);
BEGIN
  IF COALESCE(current_setting('app.recalculating_trade', true), '') = 'true' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF EXISTS (SELECT 1 FROM public.trades WHERE id = v_trade_id) THEN
    PERFORM public.recalculate_trade_state(v_trade_id);
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_trade_accounts_after ON public.trade_accounts;
CREATE TRIGGER trg_trade_accounts_after
  AFTER INSERT OR UPDATE OR DELETE ON public.trade_accounts
  FOR EACH ROW EXECUTE FUNCTION public.after_trade_child_change();

DROP TRIGGER IF EXISTS trg_partial_closes_after ON public.trade_partial_closes;
CREATE TRIGGER trg_partial_closes_after
  AFTER INSERT OR UPDATE OR DELETE ON public.trade_partial_closes
  FOR EACH ROW EXECUTE FUNCTION public.after_trade_child_change();

-- ============================================================
-- 4. Guard against bypassing close locks via child net_pnl updates
-- ============================================================
CREATE OR REPLACE FUNCTION public.guard_partial_closes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_now timestamptz := now();
  v_trade public.trades%ROWTYPE;
  v_ta public.trade_accounts%ROWTYPE;
  v_other_lots numeric(18,4);
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT public.is_admin_override() AND v_now >= OLD.close_lock_at THEN
      RAISE EXCEPTION 'Locked partial close cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  SELECT * INTO v_trade FROM public.trades WHERE id = NEW.trade_id;
  SELECT * INTO v_ta FROM public.trade_accounts WHERE id = NEW.trade_account_id;
  IF NOT FOUND OR v_ta.trade_id <> v_trade.id THEN
    RAISE EXCEPTION 'Invalid trade account reference for partial close';
  END IF;

  IF NEW.closed_at > v_now THEN
    RAISE EXCEPTION 'Partial close time cannot be in the future';
  END IF;
  IF NEW.closed_at < v_trade.opened_at THEN
    RAISE EXCEPTION 'Partial close time cannot be before trade opening time';
  END IF;

  NEW.user_id := v_trade.user_id;
  NEW.closed_date_dhaka := public.dhaka_date(NEW.closed_at);
  NEW.close_lock_at := public.compute_trade_lock_at(NEW.closed_at);
  NEW.net_pnl_usd := NEW.net_pnl_amount * v_ta.usd_conversion_rate;

  IF NOT public.is_admin_override() THEN
    IF TG_OP = 'INSERT' AND v_now >= NEW.close_lock_at THEN
      RAISE EXCEPTION 'Backdated partial close past lock deadline is not allowed';
    END IF;
    IF TG_OP = 'UPDATE' THEN
      IF v_now >= OLD.close_lock_at OR v_now >= NEW.close_lock_at THEN
        RAISE EXCEPTION 'Partial close is locked and read-only';
      END IF;
    END IF;
  END IF;

  SELECT COALESCE(SUM(lot_size), 0) INTO v_other_lots
  FROM public.trade_partial_closes
  WHERE trade_account_id = NEW.trade_account_id
    AND (TG_OP = 'INSERT' OR id <> NEW.id);

  IF v_other_lots + NEW.lot_size > v_ta.lot_size THEN
    RAISE EXCEPTION 'Partial close lots exceed trade account lot size';
  END IF;

  NEW.updated_at := v_now;
  RETURN NEW;
END;
$$;
