export type UserRole = "trader" | "admin";
export type ThemePreference = "light" | "dark" | "system";
export type AccountType = "prop_firm" | "personal_broker";
export type AccountPhase = "challenge" | "verification" | "funded";

export interface Profile {
  id: string;
  username: string;
  display_name: string | null;
  role: UserRole;
  theme_preference: ThemePreference;
  appear_offline: boolean;
  last_seen_at: string | null;
  daily_max_trades: number | null;
  daily_max_loss_r: number | null;
  last_account_ids: string[];
  last_asset: string | null;
  last_strategy_id: string | null;
  default_risk_followed: boolean;
  admin_notice_accepted_at: string;
  is_banned: boolean;
  banned_at: string | null;
  ban_reason: string | null;
  public_chat_muted_until: string | null;
  public_chat_mute_reason: string | null;
  active_frame_code?: string | null;
  registered_date_dhaka: string;
  first_feedback_required_date: string;
  created_at: string;
  updated_at: string;
}

export interface Account {
  id: string;
  user_id: string;
  account_type: AccountType;
  firm_or_broker_name: string;
  nickname: string;
  size: number;
  currency: string;
  usd_conversion_rate: number;
  phase: AccountPhase | null;
  daily_loss_limit: number | null;
  max_drawdown: number | null;
  profit_target: number | null;
  max_risk_per_trade: number;
  is_breached: boolean;
  breached_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AccountWithEstimates {
  id: string;
  account_type: AccountType;
  firm_or_broker_name: string;
  nickname: string;
  size: number;
  currency: string;
  usd_conversion_rate: number;
  phase: AccountPhase | null;
  daily_loss_limit: number | null;
  max_drawdown: number | null;
  profit_target: number | null;
  max_risk_per_trade: number;
  is_breached: boolean;
  breached_at: string | null;
  created_at: string;
  closed_pnl_amount: number;
  closed_pnl_usd: number;
  today_closed_pnl_amount: number;
  today_closed_pnl_usd: number;
  trade_count: number;
  open_trade_count: number;
}

export interface StrategyRule {
  id: string;
  text: string;
  required: boolean;
}

export interface StrategyVersion {
  id: string;
  strategy_id: string;
  user_id: string;
  version_number: number;
  name: string;
  description_bullets: string[];
  rules: StrategyRule[];
  has_backtested_edge: boolean;
  backtest_sample_size: number | null;
  backtest_win_rate: number | null;
  backtest_avg_r: number | null;
  created_at: string;
}

export interface StrategyWithVersions {
  id: string;
  user_id: string;
  current_version_id: string | null;
  is_archived: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  current_version: StrategyVersion | null;
  versions: StrategyVersion[];
  trade_count: number;
}

export type TradeDirection = "buy" | "sell";
export type TradeStatus = "open" | "partially_closed" | "closed";
export type TradeResult = "win" | "loss" | "breakeven";

export interface TradeRuleCheck {
  rule_id: string;
  text: string;
  required: boolean;
  checked: boolean;
}

export interface TradeAccount {
  id: string;
  trade_id: string;
  account_id: string;
  user_id: string;
  lot_size: number;
  remaining_lot_size: number;
  initial_risk_amount: number;
  usd_conversion_rate: number;
  initial_risk_usd: number;
  risk_percent: number;
  exceeds_account_limit: boolean;
  net_pnl_amount: number | null;
  net_pnl_usd: number | null;
  status: TradeStatus;
  closed_at: string | null;
  account?: {
    id: string;
    nickname: string;
    firm_or_broker_name: string;
    currency: string;
    size: number;
    max_risk_per_trade: number;
    is_breached: boolean;
    breached_at: string | null;
  };
}

export interface TradePartialClose {
  id: string;
  trade_id: string;
  trade_account_id: string;
  user_id: string;
  closed_at: string;
  closed_date_dhaka: string;
  exit_price: number;
  lot_size: number;
  net_pnl_amount: number;
  net_pnl_usd: number;
  close_lock_at: string;
  created_at: string;
  updated_at: string;
}

export interface TradeChart {
  id: string;
  trade_id: string;
  user_id: string;
  phase: "open" | "close";
  source_type: "tradingview_link" | "storage_image";
  tradingview_url: string | null;
  storage_path: string | null;
  signed_url?: string | null;
  reason: string | null;
  is_shared: boolean;
  privacy_confirmed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Trade {
  id: string;
  user_id: string;
  asset: string;
  direction: TradeDirection;
  opened_at: string;
  opened_date_dhaka: string;
  entry_price: number;
  stop_loss: number | null;
  take_profit: number | null;
  strategy_version_id: string | null;
  rule_checks: TradeRuleCheck[];
  has_defined_edge: boolean;
  is_rule_violation: boolean;
  risk_followed: boolean;
  risk_limit_exceeded: boolean;
  emotion_tag: string | null;
  status: TradeStatus;
  closed_at: string | null;
  closed_date_dhaka: string | null;
  exit_price: number | null;
  mistake_tags: string[];
  exit_notes: string | null;
  total_initial_risk_usd: number;
  total_net_pnl_usd: number | null;
  net_r: number | null;
  result: TradeResult | null;
  entry_lock_at: string;
  close_lock_at: string | null;
  edited_by_admin: boolean;
  admin_edit_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface TradeWithDetails extends Trade {
  trade_accounts: TradeAccount[];
  partial_closes: TradePartialClose[];
  charts: TradeChart[];
  strategy_version: {
    id: string;
    strategy_id: string;
    version_number: number;
    name: string;
  } | null;
}

export interface TradeDraft {
  id: string;
  user_id: string;
  trade_id: string | null;
  payload: Record<string, unknown>;
  updated_at: string;
}

export type FeedbackSubmissionType = "full" | "no_trade";

export interface DailyFeedback {
  id: string;
  user_id: string;
  feedback_date: string;
  submission_type: FeedbackSubmissionType;
  followed_plan: boolean | null;
  followed_risk_management: boolean | null;
  mood: number | null;
  what_went_well: string | null;
  mistakes: string | null;
  lesson: string | null;
  plan_for_tomorrow: string | null;
  no_trade_note: string | null;
  submitted_at: string;
  updated_at: string;
}

export interface DisciplineFlag {
  id: string;
  user_id: string;
  flag_date: string;
  message: string;
  created_at: string;
}

export interface AppNotification {
  id: string;
  user_id: string;
  type: string;
  title: string;
  body: string;
  reference_date: string | null;
  is_read: boolean;
  created_at: string;
}

export interface LoginStreakState {
  user_id: string;
  current_streak: number;
  longest_streak: number;
  last_claimed_date: string | null;
  current_feedback_streak: number;
  longest_feedback_streak: number;
  updated_at?: string;
}

export type BadgeCategory = "login_streak" | "feedback_streak";

export interface UserBadge {
  id?: string;
  user_id?: string;
  badge_category: BadgeCategory;
  threshold_days: 3 | 7 | 30 | 100 | 365;
  badge_code: string;
  frame_code: string | null;
  unlocked_at: string;
}

export interface PublicChatMessageItem {
  id: string;
  user_id: string;
  reply_to_id: string | null;
  body: string | null;
  image_storage_path: string | null;
  image_url: string | null;
  is_pinned: boolean;
  pinned_at: string | null;
  created_at: string;
  expires_at: string;
  author: {
    id: string;
    username: string;
    display_name: string | null;
    role: UserRole;
    active_frame_code: string | null;
    appear_offline: boolean;
    last_seen_at: string | null;
    badges: Array<{
      badge_category: BadgeCategory;
      threshold_days: 3 | 7 | 30 | 100 | 365;
      badge_code: string;
    }>;
  };
  reply_preview: {
    id: string;
    username: string;
    body: string;
  } | null;
}

