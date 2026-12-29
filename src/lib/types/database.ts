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
