-- Phase 1: Core Database Schema (Asia/Dhaka business timezone, UTC storage)
-- Run in Supabase SQL Editor or via `supabase db push`

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================
-- 1. Helper Time Functions (Server UTC -> Asia/Dhaka UTC+6)
-- ============================================================
CREATE OR REPLACE FUNCTION public.dhaka_date(p_ts timestamptz DEFAULT now())
RETURNS date
LANGUAGE sql
STABLE
AS $$
  SELECT (p_ts AT TIME ZONE 'Asia/Dhaka')::date;
$$;

CREATE OR REPLACE FUNCTION public.compute_trade_lock_at(p_ts timestamptz)
RETURNS timestamptz
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_local timestamp;
  v_date date;
  v_time time;
BEGIN
  v_local := p_ts AT TIME ZONE 'Asia/Dhaka';
  v_date := v_local::date;
  v_time := v_local::time;

  -- Until 23:59:59 on the date; if opened/closed >= 23:00, extends to 02:00 next day
  IF v_time >= time '23:00:00' THEN
    RETURN ((v_date + 1) + time '02:00:00') AT TIME ZONE 'Asia/Dhaka';
  ELSE
    RETURN ((v_date + 1) + time '00:00:00') AT TIME ZONE 'Asia/Dhaka';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.feedback_window_bounds(p_date date)
RETURNS TABLE(window_open timestamptz, window_close timestamptz)
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT
    (p_date + time '23:00:00') AT TIME ZONE 'Asia/Dhaka' AS window_open,
    ((p_date + 1) + time '02:00:00') AT TIME ZONE 'Asia/Dhaka' AS window_close;
$$;

-- ============================================================
-- 2. Profiles & Bans
-- ============================================================
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username text NOT NULL,
  display_name text,
  role text NOT NULL DEFAULT 'trader' CHECK (role IN ('trader', 'admin')),
  theme_preference text NOT NULL DEFAULT 'system' CHECK (theme_preference IN ('light', 'dark', 'system')),
  appear_offline boolean NOT NULL DEFAULT false,
  last_seen_at timestamptz,
  daily_max_trades integer CHECK (daily_max_trades IS NULL OR daily_max_trades > 0),
  daily_max_loss_r numeric(10,4) CHECK (daily_max_loss_r IS NULL OR daily_max_loss_r > 0),
  last_account_ids uuid[] NOT NULL DEFAULT '{}',
  last_asset text,
  last_strategy_id uuid,
  default_risk_followed boolean NOT NULL DEFAULT true,
  admin_notice_accepted_at timestamptz NOT NULL,
  is_banned boolean NOT NULL DEFAULT false,
  banned_at timestamptz,
  ban_reason text,
  banned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  public_chat_muted_until timestamptz,
  public_chat_mute_reason text,
  registered_date_dhaka date NOT NULL DEFAULT public.dhaka_date(now()),
  first_feedback_required_date date NOT NULL DEFAULT (public.dhaka_date(now()) + 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_username_format CHECK (username ~ '^[a-zA-Z0-9_]{3,24}$')
);

CREATE UNIQUE INDEX idx_profiles_username_lower ON public.profiles (lower(username));
CREATE INDEX idx_profiles_is_banned ON public.profiles (is_banned);

CREATE TABLE public.user_bans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  banned_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reason text NOT NULL,
  banned_at timestamptz NOT NULL DEFAULT now(),
  unbanned_at timestamptz,
  unbanned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE INDEX idx_user_bans_user_id ON public.user_bans (user_id, banned_at DESC);

-- ============================================================
-- 3. Accounts & Prop Firms
-- ============================================================
CREATE TABLE public.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  account_type text NOT NULL CHECK (account_type IN ('prop_firm', 'personal_broker')),
  firm_or_broker_name text NOT NULL CHECK (length(trim(firm_or_broker_name)) > 0),
  nickname text NOT NULL CHECK (length(trim(nickname)) > 0),
  size numeric(18,2) NOT NULL CHECK (size > 0),
  currency text NOT NULL DEFAULT 'USD' CHECK (length(trim(currency)) BETWEEN 2 AND 10),
  usd_conversion_rate numeric(18,8) NOT NULL DEFAULT 1 CHECK (usd_conversion_rate > 0),
  phase text CHECK (phase IS NULL OR phase IN ('challenge', 'verification', 'funded')),
  daily_loss_limit numeric(10,4) CHECK (daily_loss_limit IS NULL OR (daily_loss_limit >= 0 AND daily_loss_limit <= 100)),
  max_drawdown numeric(10,4) CHECK (max_drawdown IS NULL OR (max_drawdown >= 0 AND max_drawdown <= 100)),
  profit_target numeric(10,4) CHECK (profit_target IS NULL OR profit_target >= 0),
  max_risk_per_trade numeric(10,4) NOT NULL CHECK (max_risk_per_trade > 0 AND max_risk_per_trade <= 100),
  is_breached boolean NOT NULL DEFAULT false,
  breached_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT accounts_prop_firm_requires_phase CHECK (
    account_type <> 'prop_firm' OR (phase IS NOT NULL AND daily_loss_limit IS NOT NULL AND max_drawdown IS NOT NULL)
  ),
  CONSTRAINT accounts_breach_consistency CHECK (
    (is_breached = false AND breached_at IS NULL) OR (is_breached = true AND breached_at IS NOT NULL)
  )
);

CREATE INDEX idx_accounts_user_id ON public.accounts (user_id, created_at DESC);

-- ============================================================
-- 4. Strategy Library (Versioned & Archivable)
-- ============================================================
CREATE TABLE public.strategies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  current_version_id uuid,
  is_archived boolean NOT NULL DEFAULT false,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.strategy_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  strategy_id uuid NOT NULL REFERENCES public.strategies(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  version_number integer NOT NULL CHECK (version_number >= 1),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  description_bullets jsonb NOT NULL DEFAULT '[]'::jsonb,
  rules jsonb NOT NULL DEFAULT '[]'::jsonb,
  has_backtested_edge boolean NOT NULL DEFAULT false,
  backtest_sample_size integer CHECK (backtest_sample_size IS NULL OR backtest_sample_size >= 0),
  backtest_win_rate numeric(6,2) CHECK (backtest_win_rate IS NULL OR (backtest_win_rate >= 0 AND backtest_win_rate <= 100)),
  backtest_avg_r numeric(10,4),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (strategy_id, version_number)
);

ALTER TABLE public.strategies
  ADD CONSTRAINT fk_strategies_current_version
  FOREIGN KEY (current_version_id) REFERENCES public.strategy_versions(id) ON DELETE SET NULL;

CREATE INDEX idx_strategies_user_id ON public.strategies (user_id, is_archived);
CREATE INDEX idx_strategy_versions_strategy ON public.strategy_versions (strategy_id, version_number DESC);

-- ============================================================
-- 5. Asset Configs (Position Size Calculator)
-- ============================================================
CREATE TABLE public.asset_configs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  symbol text NOT NULL CHECK (length(trim(symbol)) > 0),
  contract_size numeric(18,6) NOT NULL CHECK (contract_size > 0),
  pip_or_tick_size numeric(18,8),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, symbol)
);

-- ============================================================
-- 6. Trades, Multi-Account Allocations, Partial Closes, Charts & Drafts
-- ============================================================
CREATE TABLE public.trades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  asset text NOT NULL CHECK (length(trim(asset)) > 0),
  direction text NOT NULL CHECK (direction IN ('buy', 'sell')),
  opened_at timestamptz NOT NULL,
  opened_date_dhaka date NOT NULL,
  entry_price numeric(20,8) NOT NULL CHECK (entry_price > 0),
  stop_loss numeric(20,8) CHECK (stop_loss IS NULL OR stop_loss > 0),
  take_profit numeric(20,8) CHECK (take_profit IS NULL OR take_profit > 0),
  strategy_version_id uuid REFERENCES public.strategy_versions(id) ON DELETE RESTRICT,
  rule_checks jsonb NOT NULL DEFAULT '[]'::jsonb,
  has_defined_edge boolean NOT NULL DEFAULT false,
  is_rule_violation boolean NOT NULL DEFAULT false,
  risk_followed boolean NOT NULL DEFAULT true,
  risk_limit_exceeded boolean NOT NULL DEFAULT false,
  emotion_tag text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partially_closed', 'closed')),
  closed_at timestamptz,
  closed_date_dhaka date,
  exit_price numeric(20,8) CHECK (exit_price IS NULL OR exit_price > 0),
  mistake_tags text[] NOT NULL DEFAULT '{}',
  exit_notes text,
  total_initial_risk_usd numeric(18,4) NOT NULL DEFAULT 0,
  total_net_pnl_usd numeric(18,4),
  net_r numeric(12,4),
  result text CHECK (result IS NULL OR result IN ('win', 'loss', 'breakeven')),
  entry_lock_at timestamptz NOT NULL,
  close_lock_at timestamptz,
  edited_by_admin boolean NOT NULL DEFAULT false,
  admin_edit_reason text,
  admin_edited_at timestamptz,
  admin_edited_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trades_close_after_open CHECK (closed_at IS NULL OR closed_at >= opened_at)
);

CREATE INDEX idx_trades_user_opened ON public.trades (user_id, opened_at DESC);
CREATE INDEX idx_trades_user_closed ON public.trades (user_id, closed_date_dhaka DESC);
CREATE INDEX idx_trades_status ON public.trades (user_id, status);

CREATE TABLE public.trade_drafts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  trade_id uuid REFERENCES public.trades(id) ON DELETE CASCADE,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_trade_drafts_open_unique ON public.trade_drafts (user_id) WHERE trade_id IS NULL;
CREATE UNIQUE INDEX idx_trade_drafts_close_unique ON public.trade_drafts (user_id, trade_id) WHERE trade_id IS NOT NULL;

CREATE TABLE public.trade_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trade_id uuid NOT NULL REFERENCES public.trades(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lot_size numeric(18,4) NOT NULL CHECK (lot_size > 0),
  remaining_lot_size numeric(18,4) NOT NULL CHECK (remaining_lot_size >= 0),
  initial_risk_amount numeric(18,2) NOT NULL CHECK (initial_risk_amount > 0),
  usd_conversion_rate numeric(18,8) NOT NULL CHECK (usd_conversion_rate > 0),
  initial_risk_usd numeric(18,4) NOT NULL CHECK (initial_risk_usd > 0),
  risk_percent numeric(10,4) NOT NULL CHECK (risk_percent > 0),
  exceeds_account_limit boolean NOT NULL DEFAULT false,
  net_pnl_amount numeric(18,2),
  net_pnl_usd numeric(18,4),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'partially_closed', 'closed')),
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (trade_id, account_id)
);

CREATE INDEX idx_trade_accounts_account ON public.trade_accounts (account_id, trade_id);
CREATE INDEX idx_trade_accounts_user ON public.trade_accounts (user_id, trade_id);

CREATE TABLE public.trade_partial_closes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trade_id uuid NOT NULL REFERENCES public.trades(id) ON DELETE CASCADE,
  trade_account_id uuid NOT NULL REFERENCES public.trade_accounts(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  closed_at timestamptz NOT NULL,
  closed_date_dhaka date NOT NULL,
  exit_price numeric(20,8) NOT NULL CHECK (exit_price > 0),
  lot_size numeric(18,4) NOT NULL CHECK (lot_size > 0),
  net_pnl_amount numeric(18,2) NOT NULL,
  net_pnl_usd numeric(18,4) NOT NULL,
  close_lock_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_trade_partial_closes_trade ON public.trade_partial_closes (trade_id, closed_at);
CREATE INDEX idx_trade_partial_closes_date ON public.trade_partial_closes (user_id, closed_date_dhaka);

CREATE TABLE public.trade_charts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trade_id uuid NOT NULL REFERENCES public.trades(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  phase text NOT NULL CHECK (phase IN ('open', 'close')),
  source_type text NOT NULL CHECK (source_type IN ('tradingview_link', 'storage_image')),
  tradingview_url text,
  storage_path text,
  reason text,
  is_shared boolean NOT NULL DEFAULT false,
  privacy_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trade_charts_source_check CHECK (
    (source_type = 'tradingview_link' AND tradingview_url ~ '^https://(www\.)?tradingview\.com/x/[A-Za-z0-9_-]+/?$' AND storage_path IS NULL)
    OR
    (source_type = 'storage_image' AND storage_path IS NOT NULL AND tradingview_url IS NULL)
  ),
  CONSTRAINT trade_charts_share_confirmed CHECK (
    is_shared = false OR privacy_confirmed_at IS NOT NULL
  )
);

CREATE INDEX idx_trade_charts_trade ON public.trade_charts (trade_id, phase);

-- ============================================================
-- 7. Daily Feedback, Discipline Flags & Notifications
-- ============================================================
CREATE TABLE public.daily_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  feedback_date date NOT NULL,
  submission_type text NOT NULL DEFAULT 'full' CHECK (submission_type IN ('full', 'no_trade')),
  followed_plan boolean,
  followed_risk_management boolean,
  mood integer CHECK (mood IS NULL OR (mood BETWEEN 1 AND 5)),
  what_went_well text,
  mistakes text,
  lesson text,
  plan_for_tomorrow text,
  no_trade_note text,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, feedback_date),
  CONSTRAINT daily_feedback_full_fields CHECK (
    submission_type = 'no_trade'
    OR (followed_plan IS NOT NULL AND followed_risk_management IS NOT NULL AND mood IS NOT NULL)
  )
);

CREATE TABLE public.discipline_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  flag_date date NOT NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, flag_date)
);

CREATE INDEX idx_discipline_flags_user ON public.discipline_flags (user_id, flag_date DESC);

CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  reference_date date,
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX idx_notifications_unique_ref ON public.notifications (user_id, type, reference_date) WHERE reference_date IS NOT NULL;
CREATE INDEX idx_notifications_user_unread ON public.notifications (user_id, is_read, created_at DESC);

-- ============================================================
-- 8. Leaderboard Snapshots
-- ============================================================
CREATE TABLE public.leaderboard_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_type text NOT NULL CHECK (period_type IN ('weekly', 'monthly', 'yearly', 'overall')),
  period_key text NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  rank integer NOT NULL CHECK (rank >= 1),
  net_r numeric(12,4) NOT NULL,
  trade_count integer NOT NULL,
  snapshot_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (period_type, period_key, user_id)
);

-- ============================================================
-- 9. Friends, Blocks, Direct & Public Chat, Reports
-- ============================================================
CREATE TABLE public.friendships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  addressee_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  pair_low uuid GENERATED ALWAYS AS (LEAST(requester_id, addressee_id)) STORED,
  pair_high uuid GENERATED ALWAYS AS (GREATEST(requester_id, addressee_id)) STORED,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (requester_id <> addressee_id),
  UNIQUE (pair_low, pair_high)
);

CREATE INDEX idx_friendships_users ON public.friendships (requester_id, addressee_id, status);

CREATE TABLE public.user_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (blocker_id <> blocked_id),
  UNIQUE (blocker_id, blocked_id)
);

CREATE TABLE public.direct_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text,
  image_storage_path text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  CHECK (sender_id <> recipient_id),
  CHECK (NULLIF(trim(body), '') IS NOT NULL OR image_storage_path IS NOT NULL)
);

CREATE INDEX idx_direct_messages_pair ON public.direct_messages (sender_id, recipient_id, created_at DESC);
CREATE INDEX idx_direct_messages_expires ON public.direct_messages (expires_at);

CREATE TABLE public.public_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reply_to_id uuid REFERENCES public.public_messages(id) ON DELETE SET NULL,
  body text,
  image_storage_path text,
  is_pinned boolean NOT NULL DEFAULT false,
  pinned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  pinned_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  CHECK (NULLIF(trim(body), '') IS NOT NULL OR image_storage_path IS NOT NULL)
);

CREATE INDEX idx_public_messages_created ON public.public_messages (created_at DESC);
CREATE INDEX idx_public_messages_expires ON public.public_messages (expires_at);

CREATE TABLE public.message_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  chat_type text NOT NULL CHECK (chat_type IN ('direct', 'public')),
  direct_message_id uuid REFERENCES public.direct_messages(id) ON DELETE CASCADE,
  public_message_id uuid REFERENCES public.public_messages(id) ON DELETE CASCADE,
  reported_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  message_snapshot text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'dismissed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX idx_message_reports_expires ON public.message_reports (expires_at);

-- ============================================================
-- 10. Login Streaks, Feedback Streaks & Badges
-- ============================================================
CREATE TABLE public.login_streaks (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  current_streak integer NOT NULL DEFAULT 0,
  longest_streak integer NOT NULL DEFAULT 0,
  last_claimed_date date,
  current_feedback_streak integer NOT NULL DEFAULT 0,
  longest_feedback_streak integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.login_streak_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  claim_date date NOT NULL DEFAULT public.dhaka_date(now()),
  claimed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, claim_date)
);

CREATE TABLE public.user_badges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  badge_category text NOT NULL CHECK (badge_category IN ('login_streak', 'feedback_streak')),
  threshold_days integer NOT NULL CHECK (threshold_days IN (3, 7, 30, 100, 365)),
  badge_code text NOT NULL,
  frame_code text,
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, badge_code)
);

-- ============================================================
-- 11. Admin Audit Logs
-- ============================================================
CREATE TABLE public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  action text NOT NULL,
  target_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_table text,
  target_record_id uuid,
  reason text NOT NULL CHECK (length(trim(reason)) > 0),
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_admin_audit_logs_created ON public.admin_audit_logs (created_at DESC);
