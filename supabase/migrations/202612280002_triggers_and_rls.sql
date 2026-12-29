-- Phase 1: Security Helpers, Triggers, Edit Locks, Breach Enforcement & Row Level Security

-- ============================================================
-- 1. Security Helper Functions (SECURITY DEFINER avoids RLS recursion)
-- ============================================================
CREATE OR REPLACE FUNCTION public.is_admin(p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT role = 'admin' AND is_banned = false FROM public.profiles WHERE id = p_uid),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.is_user_banned(p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT is_banned FROM public.profiles WHERE id = p_uid),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.is_active_trader(p_uid uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_uid IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.profiles WHERE id = p_uid AND is_banned = false
  );
$$;

CREATE OR REPLACE FUNCTION public.are_friends(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.friendships
    WHERE pair_low = LEAST(p_a, p_b)
      AND pair_high = GREATEST(p_a, p_b)
      AND status = 'accepted'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_blocked_between(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_blocks
    WHERE (blocker_id = p_a AND blocked_id = p_b)
       OR (blocker_id = p_b AND blocked_id = p_a)
  );
$$;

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

CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ============================================================
-- 2. Auth Sign-Up & Profile Guards (Admin role NEVER assigned at signup or via client API)
-- ============================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_username text;
  v_display text;
  v_notice_at timestamptz;
  v_dhaka_today date;
BEGIN
  v_username := trim(COALESCE(NEW.raw_user_meta_data->>'username', ''));
  IF v_username !~ '^[a-zA-Z0-9_]{3,24}$' THEN
    RAISE EXCEPTION 'Username must be 3-24 letters, numbers, or underscores';
  END IF;

  IF COALESCE((NEW.raw_user_meta_data->>'admin_notice_accepted')::boolean, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'You must acknowledge that admins can view all trader data and chats';
  END IF;

  v_display := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'display_name', '')), '');
  v_notice_at := now();
  v_dhaka_today := public.dhaka_date(now());

  -- Always force role = 'trader' regardless of user metadata
  INSERT INTO public.profiles (
    id,
    username,
    display_name,
    role,
    admin_notice_accepted_at,
    registered_date_dhaka,
    first_feedback_required_date
  ) VALUES (
    NEW.id,
    v_username,
    COALESCE(v_display, v_username),
    'trader',
    v_notice_at,
    v_dhaka_today,
    v_dhaka_today + 1
  );

  INSERT INTO public.login_streaks (user_id) VALUES (NEW.id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

CREATE OR REPLACE FUNCTION public.guard_profile_changes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_jwt_role text := public.caller_jwt_role();
  v_caller_admin boolean := public.is_admin(auth.uid());
BEGIN
  -- Admin role can ONLY be assigned directly in the database (never via client API or signup)
  IF NEW.role IS DISTINCT FROM OLD.role AND v_jwt_role <> '' THEN
    RAISE EXCEPTION 'Role can only be assigned directly in the database';
  END IF;

  -- Non-admins via JWT cannot alter moderation/discipline anchor columns
  IF v_jwt_role IN ('authenticated', 'anon') AND NOT v_caller_admin THEN
    IF NEW.is_banned IS DISTINCT FROM OLD.is_banned
       OR NEW.banned_at IS DISTINCT FROM OLD.banned_at
       OR NEW.ban_reason IS DISTINCT FROM OLD.ban_reason
       OR NEW.banned_by IS DISTINCT FROM OLD.banned_by
       OR NEW.public_chat_muted_until IS DISTINCT FROM OLD.public_chat_muted_until
       OR NEW.public_chat_mute_reason IS DISTINCT FROM OLD.public_chat_mute_reason
       OR NEW.registered_date_dhaka IS DISTINCT FROM OLD.registered_date_dhaka
       OR NEW.first_feedback_required_date IS DISTINCT FROM OLD.first_feedback_required_date
       OR NEW.admin_notice_accepted_at IS DISTINCT FROM OLD.admin_notice_accepted_at THEN
      RAISE EXCEPTION 'Protected profile fields cannot be modified';
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_profiles_guard
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_changes();

-- ============================================================
-- 3. Accounts: Permanent Breach & Delete Protection
-- ============================================================
CREATE OR REPLACE FUNCTION public.guard_accounts()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_jwt_role text := public.caller_jwt_role();
  v_breach_verified text := COALESCE(current_setting('app.breach_verified', true), '');
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.is_breached = true OR NEW.breached_at IS NOT NULL THEN
      RAISE EXCEPTION 'New accounts cannot start as breached';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Irreversible for EVERYONE (trader, admin, service_role, and direct DB)
    IF OLD.is_breached = true THEN
      IF NEW.is_breached IS DISTINCT FROM OLD.is_breached
         OR NEW.breached_at IS DISTINCT FROM OLD.breached_at THEN
        RAISE EXCEPTION 'Account breach is permanent and cannot be reversed';
      END IF;
    END IF;

    -- Marking as breached from authenticated JWT requires server password re-check RPC
    IF OLD.is_breached = false AND NEW.is_breached = true THEN
      IF v_jwt_role IN ('authenticated', 'anon') AND v_breach_verified <> 'true' THEN
        RAISE EXCEPTION 'Password re-verification is required to mark an account as breached';
      END IF;
      NEW.breached_at := COALESCE(NEW.breached_at, now());
    END IF;

    NEW.updated_at := now();
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.trade_accounts WHERE account_id = OLD.id) THEN
      RAISE EXCEPTION 'Accounts with trades cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NULL;
END;
$$;

CREATE TRIGGER trg_accounts_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.accounts
  FOR EACH ROW EXECUTE FUNCTION public.guard_accounts();

-- ============================================================
-- 4. Strategies: Immutable Versions & Archive-Only Once Used
-- ============================================================
CREATE OR REPLACE FUNCTION public.guard_strategy_versions()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'Strategy versions are immutable; create a new version instead';
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.trades WHERE strategy_version_id = OLD.id) THEN
      RAISE EXCEPTION 'Used strategy versions cannot be deleted; archive the strategy instead';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_strategy_versions_guard
  BEFORE UPDATE OR DELETE ON public.strategy_versions
  FOR EACH ROW EXECUTE FUNCTION public.guard_strategy_versions();

CREATE OR REPLACE FUNCTION public.guard_strategies_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.trades t
    JOIN public.strategy_versions sv ON sv.id = t.strategy_version_id
    WHERE sv.strategy_id = OLD.id
  ) THEN
    RAISE EXCEPTION 'Strategies with trades cannot be deleted; archive instead';
  END IF;
  RETURN OLD;
END;
$$;

CREATE TRIGGER trg_strategies_delete
  BEFORE DELETE ON public.strategies
  FOR EACH ROW EXECUTE FUNCTION public.guard_strategies_delete();

-- ============================================================
-- 5. Trades, Trade Accounts, Partial Closes & Charts: Server-Time Locks & Rules
-- ============================================================
CREATE OR REPLACE FUNCTION public.is_admin_override()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(current_setting('app.admin_override', true), '') = 'true'
         AND public.is_admin(auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.guard_trades()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_now timestamptz := now();
  v_elem jsonb;
  v_violation boolean := false;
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
    IF NOT public.is_admin_override() THEN
      -- Prevent non-admin spoofing of admin markers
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

CREATE TRIGGER trg_trades_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.trades
  FOR EACH ROW EXECUTE FUNCTION public.guard_trades();

CREATE OR REPLACE FUNCTION public.guard_trade_accounts()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_now timestamptz := now();
  v_trade public.trades%ROWTYPE;
  v_acc public.accounts%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT * INTO v_trade FROM public.trades WHERE id = OLD.trade_id;
    IF FOUND AND NOT public.is_admin_override() AND v_now >= v_trade.entry_lock_at THEN
      RAISE EXCEPTION 'Cannot remove an account from a locked trade';
    END IF;
    RETURN OLD;
  END IF;

  SELECT * INTO v_trade FROM public.trades WHERE id = NEW.trade_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent trade not found';
  END IF;

  SELECT * INTO v_acc FROM public.accounts WHERE id = NEW.account_id;
  IF NOT FOUND OR v_acc.user_id <> v_trade.user_id THEN
    RAISE EXCEPTION 'Account does not belong to this trader';
  END IF;

  -- Breached account cannot take trades opened after breach time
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
         OR NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION 'Closed account P&L is locked';
      END IF;
    END IF;
  END IF;

  NEW.updated_at := v_now;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_trade_accounts_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.trade_accounts
  FOR EACH ROW EXECUTE FUNCTION public.guard_trade_accounts();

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

CREATE TRIGGER trg_partial_closes_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.trade_partial_closes
  FOR EACH ROW EXECUTE FUNCTION public.guard_partial_closes();

CREATE OR REPLACE FUNCTION public.guard_trade_charts()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_now timestamptz := now();
  v_trade public.trades%ROWTYPE;
  v_lock_at timestamptz;
BEGIN
  IF TG_OP = 'DELETE' THEN
    SELECT * INTO v_trade FROM public.trades WHERE id = OLD.trade_id;
    v_lock_at := CASE WHEN OLD.phase = 'open' THEN v_trade.entry_lock_at ELSE v_trade.close_lock_at END;
    IF NOT public.is_admin_override() AND v_lock_at IS NOT NULL AND v_now >= v_lock_at THEN
      RAISE EXCEPTION 'Trade chart is locked and cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  SELECT * INTO v_trade FROM public.trades WHERE id = NEW.trade_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Parent trade not found';
  END IF;
  NEW.user_id := v_trade.user_id;

  v_lock_at := CASE WHEN NEW.phase = 'open' THEN v_trade.entry_lock_at ELSE v_trade.close_lock_at END;

  IF NOT public.is_admin_override() THEN
    IF TG_OP = 'INSERT' AND v_lock_at IS NOT NULL AND v_now >= v_lock_at THEN
      RAISE EXCEPTION 'Cannot attach charts after the edit lock deadline';
    END IF;
    IF TG_OP = 'UPDATE' AND v_lock_at IS NOT NULL AND v_now >= v_lock_at THEN
      IF NEW.phase IS DISTINCT FROM OLD.phase
         OR NEW.source_type IS DISTINCT FROM OLD.source_type
         OR NEW.tradingview_url IS DISTINCT FROM OLD.tradingview_url
         OR NEW.storage_path IS DISTINCT FROM OLD.storage_path
         OR NEW.reason IS DISTINCT FROM OLD.reason THEN
        RAISE EXCEPTION 'Chart link and reason are locked and read-only';
      END IF;
    END IF;
  END IF;

  NEW.updated_at := v_now;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_trade_charts_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.trade_charts
  FOR EACH ROW EXECUTE FUNCTION public.guard_trade_charts();

-- ============================================================
-- 6. Daily Feedback & Discipline Flags Guards
-- ============================================================
CREATE OR REPLACE FUNCTION public.guard_daily_feedback()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_now timestamptz := now();
  v_open timestamptz;
  v_close timestamptz;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF NOT public.is_admin_override() THEN
      RAISE EXCEPTION 'Daily feedback cannot be deleted by traders';
    END IF;
    RETURN OLD;
  END IF;

  IF NOT public.is_admin_override() THEN
    SELECT window_open, window_close INTO v_open, v_close
    FROM public.feedback_window_bounds(NEW.feedback_date);

    IF v_now < v_open OR v_now >= v_close THEN
      RAISE EXCEPTION 'Daily feedback can only be submitted or edited between 23:00 and 02:00 BST';
    END IF;
  END IF;

  IF NEW.submission_type = 'no_trade' THEN
    IF EXISTS (
      SELECT 1 FROM public.trades
      WHERE user_id = NEW.user_id AND opened_date_dhaka = NEW.feedback_date
    ) THEN
      RAISE EXCEPTION 'Cannot submit No Trade Today on a date with logged trades';
    END IF;
  END IF;

  NEW.updated_at := v_now;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_daily_feedback_guard
  BEFORE INSERT OR UPDATE OR DELETE ON public.daily_feedback
  FOR EACH ROW EXECUTE FUNCTION public.guard_daily_feedback();

CREATE OR REPLACE FUNCTION public.guard_immutable_audit()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Admin audit logs are immutable';
END;
$$;

CREATE TRIGGER trg_admin_audit_immutable
  BEFORE UPDATE OR DELETE ON public.admin_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.guard_immutable_audit();

-- ============================================================
-- 7. Enable Row Level Security (RLS) on Every Table
-- ============================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_bans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.strategies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.strategy_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trade_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trade_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trade_partial_closes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trade_charts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discipline_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leaderboard_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.direct_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.public_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_streaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_streak_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_badges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles: owner or admin only (public lookups use masked RPCs/views so private fields never leak)
CREATE POLICY profiles_select ON public.profiles
  FOR SELECT USING (auth.uid() = id OR public.is_admin());
CREATE POLICY profiles_update ON public.profiles
  FOR UPDATE USING ((auth.uid() = id AND NOT public.is_user_banned()) OR public.is_admin());

-- User bans: admin or self read
CREATE POLICY user_bans_select ON public.user_bans
  FOR SELECT USING (auth.uid() = user_id OR public.is_admin());
CREATE POLICY user_bans_admin ON public.user_bans
  FOR ALL USING (public.is_admin());

-- Accounts: strictly owner (not banned) or admin (NEVER visible to other users)
CREATE POLICY accounts_select ON public.accounts
  FOR SELECT USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin());
CREATE POLICY accounts_insert ON public.accounts
  FOR INSERT WITH CHECK (auth.uid() = user_id AND NOT public.is_user_banned());
CREATE POLICY accounts_update ON public.accounts
  FOR UPDATE USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin());
CREATE POLICY accounts_delete ON public.accounts
  FOR DELETE USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin());

-- Strategies & versions: strictly owner or admin (NEVER visible to other users)
CREATE POLICY strategies_all ON public.strategies
  FOR ALL USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin())
  WITH CHECK (auth.uid() = user_id AND NOT public.is_user_banned());
CREATE POLICY strategy_versions_all ON public.strategy_versions
  FOR ALL USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin())
  WITH CHECK (auth.uid() = user_id AND NOT public.is_user_banned());

-- Asset configs & trade drafts: owner or admin
CREATE POLICY asset_configs_all ON public.asset_configs
  FOR ALL USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin())
  WITH CHECK (auth.uid() = user_id AND NOT public.is_user_banned());
CREATE POLICY trade_drafts_all ON public.trade_drafts
  FOR ALL USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin())
  WITH CHECK (auth.uid() = user_id AND NOT public.is_user_banned());

-- Trades, trade_accounts, partial closes, charts: strictly owner or admin
-- Cross-user views MUST go through masked SECURITY DEFINER RPCs
CREATE POLICY trades_all ON public.trades
  FOR ALL USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin())
  WITH CHECK (auth.uid() = user_id AND NOT public.is_user_banned());
CREATE POLICY trade_accounts_all ON public.trade_accounts
  FOR ALL USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin())
  WITH CHECK (auth.uid() = user_id AND NOT public.is_user_banned());
CREATE POLICY trade_partial_closes_all ON public.trade_partial_closes
  FOR ALL USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin())
  WITH CHECK (auth.uid() = user_id AND NOT public.is_user_banned());
CREATE POLICY trade_charts_all ON public.trade_charts
  FOR ALL USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin())
  WITH CHECK (auth.uid() = user_id AND NOT public.is_user_banned());

-- Daily feedback: strictly owner or admin
CREATE POLICY daily_feedback_all ON public.daily_feedback
  FOR ALL USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin())
  WITH CHECK (auth.uid() = user_id AND NOT public.is_user_banned());

-- Discipline flags: owner/admin select, admin write (job runs as service_role)
CREATE POLICY discipline_flags_select ON public.discipline_flags
  FOR SELECT USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin());
CREATE POLICY discipline_flags_admin ON public.discipline_flags
  FOR ALL USING (public.is_admin());

-- Notifications: owner or admin
CREATE POLICY notifications_select ON public.notifications
  FOR SELECT USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin());
CREATE POLICY notifications_update ON public.notifications
  FOR UPDATE USING (auth.uid() = user_id AND NOT public.is_user_banned());

-- Leaderboard snapshots: active traders & admin
CREATE POLICY leaderboard_snapshots_select ON public.leaderboard_snapshots
  FOR SELECT USING (public.is_active_trader() OR public.is_admin());

-- Friendships & Blocks
CREATE POLICY friendships_select ON public.friendships
  FOR SELECT USING ((auth.uid() IN (requester_id, addressee_id) AND NOT public.is_user_banned()) OR public.is_admin());
CREATE POLICY friendships_insert ON public.friendships
  FOR INSERT WITH CHECK (auth.uid() = requester_id AND NOT public.is_user_banned() AND NOT public.is_blocked_between(requester_id, addressee_id));
CREATE POLICY friendships_update ON public.friendships
  FOR UPDATE USING (auth.uid() IN (requester_id, addressee_id) AND NOT public.is_user_banned());
CREATE POLICY friendships_delete ON public.friendships
  FOR DELETE USING ((auth.uid() IN (requester_id, addressee_id) AND NOT public.is_user_banned()) OR public.is_admin());

CREATE POLICY user_blocks_all ON public.user_blocks
  FOR ALL USING (auth.uid() = blocker_id AND NOT public.is_user_banned())
  WITH CHECK (auth.uid() = blocker_id AND NOT public.is_user_banned());

-- Direct Messages: ONLY participants or admin, AND expired messages NEVER returned
CREATE POLICY direct_messages_select ON public.direct_messages
  FOR SELECT USING (
    expires_at > now()
    AND (
      (NOT public.is_user_banned() AND auth.uid() IN (sender_id, recipient_id))
      OR public.is_admin()
    )
  );
CREATE POLICY direct_messages_insert ON public.direct_messages
  FOR INSERT WITH CHECK (
    auth.uid() = sender_id
    AND NOT public.is_user_banned()
    AND public.are_friends(sender_id, recipient_id)
    AND NOT public.is_blocked_between(sender_id, recipient_id)
  );
CREATE POLICY direct_messages_delete ON public.direct_messages
  FOR DELETE USING (public.is_admin());

-- Public Messages: non-banned only, NOT expired, muted cannot insert
CREATE POLICY public_messages_select ON public.public_messages
  FOR SELECT USING (
    expires_at > now()
    AND (public.is_active_trader() OR public.is_admin())
  );
CREATE POLICY public_messages_insert ON public.public_messages
  FOR INSERT WITH CHECK (
    auth.uid() = user_id
    AND public.is_active_trader()
    AND NOT EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.public_chat_muted_until IS NOT NULL
        AND p.public_chat_muted_until > now()
    )
  );
CREATE POLICY public_messages_admin_update ON public.public_messages
  FOR UPDATE USING (public.is_admin());
CREATE POLICY public_messages_admin_delete ON public.public_messages
  FOR DELETE USING (public.is_admin());

-- Message Reports: reporter inserts non-expired, admin reads/updates
CREATE POLICY message_reports_insert ON public.message_reports
  FOR INSERT WITH CHECK (auth.uid() = reporter_id AND public.is_active_trader());
CREATE POLICY message_reports_select ON public.message_reports
  FOR SELECT USING ((auth.uid() = reporter_id AND expires_at > now()) OR public.is_admin());
CREATE POLICY message_reports_admin ON public.message_reports
  FOR UPDATE USING (public.is_admin());

-- Login Streaks & Badges: owner/public read, server RPCs mutate
CREATE POLICY login_streaks_select ON public.login_streaks
  FOR SELECT USING (public.is_active_trader() OR public.is_admin());
CREATE POLICY login_streak_claims_select ON public.login_streak_claims
  FOR SELECT USING ((auth.uid() = user_id AND NOT public.is_user_banned()) OR public.is_admin());
CREATE POLICY user_badges_select ON public.user_badges
  FOR SELECT USING (public.is_active_trader() OR public.is_admin());

-- Admin Audit Logs: admin read/insert only
CREATE POLICY admin_audit_logs_select ON public.admin_audit_logs
  FOR SELECT USING (public.is_admin());
CREATE POLICY admin_audit_logs_insert ON public.admin_audit_logs
  FOR INSERT WITH CHECK (public.is_admin() AND auth.uid() = admin_id);
