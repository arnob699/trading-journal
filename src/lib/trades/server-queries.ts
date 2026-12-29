import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  StrategyVersion,
  StrategyWithVersions,
  TradeChart,
  TradeWithDetails,
} from "@/lib/types/database";

export async function signTradeCharts(
  supabase: SupabaseClient,
  charts: TradeChart[]
): Promise<TradeChart[]> {
  if (!charts.length) return charts;
  const storagePaths = charts
    .filter((c) => c.source_type === "storage_image" && c.storage_path)
    .map((c) => c.storage_path as string);

  if (!storagePaths.length) return charts;

  const { data: signedList } = await supabase.storage
    .from("trade-charts")
    .createSignedUrls(storagePaths, 300);

  const signedMap = new Map<string, string>();
  if (signedList) {
    for (const item of signedList) {
      if (item.path && item.signedUrl) {
        signedMap.set(item.path, item.signedUrl);
      }
    }
  }

  return charts.map((c) => ({
    ...c,
    signed_url:
      c.source_type === "storage_image" && c.storage_path
        ? signedMap.get(c.storage_path) ?? null
        : null,
  }));
}

export async function fetchUserStrategies(
  supabase: SupabaseClient,
  userId: string
): Promise<StrategyWithVersions[]> {
  const [{ data: strategies }, { data: versions }, { data: tradeRefs }] =
    await Promise.all([
      supabase
        .from("strategies")
        .select("*")
        .eq("user_id", userId)
        .order("is_archived", { ascending: true })
        .order("updated_at", { ascending: false }),
      supabase
        .from("strategy_versions")
        .select("*")
        .eq("user_id", userId)
        .order("version_number", { ascending: false }),
      supabase
        .from("trades")
        .select("strategy_version_id")
        .eq("user_id", userId)
        .not("strategy_version_id", "is", null),
    ]);

  const versionMap = new Map<string, StrategyVersion[]>();
  const versionToStrategy = new Map<string, string>();
  for (const v of (versions ?? []) as StrategyVersion[]) {
    versionToStrategy.set(v.id, v.strategy_id);
    const list = versionMap.get(v.strategy_id) ?? [];
    list.push(v);
    versionMap.set(v.strategy_id, list);
  }

  const countByStrategy = new Map<string, number>();
  for (const row of tradeRefs ?? []) {
    const sid = versionToStrategy.get(row.strategy_version_id as string);
    if (sid) {
      countByStrategy.set(sid, (countByStrategy.get(sid) ?? 0) + 1);
    }
  }

  return (strategies ?? []).map((s) => {
    const vers = versionMap.get(s.id) ?? [];
    const current =
      vers.find((v) => v.id === s.current_version_id) ?? vers[0] ?? null;
    return {
      ...s,
      current_version: current,
      versions: vers,
      trade_count: countByStrategy.get(s.id) ?? 0,
    } as StrategyWithVersions;
  });
}

export async function fetchUserTrades(
  supabase: SupabaseClient,
  userId: string,
  limit = 100
): Promise<TradeWithDetails[]> {
  const { data: trades } = await supabase
    .from("trades")
    .select("*")
    .eq("user_id", userId)
    .order("opened_at", { ascending: false })
    .limit(limit);

  if (!trades || trades.length === 0) return [];

  const tradeIds = trades.map((t) => t.id);
  const versionIds = Array.from(
    new Set(
      trades
        .map((t) => t.strategy_version_id)
        .filter((v): v is string => Boolean(v))
    )
  );

  const [
    { data: tradeAccounts },
    { data: partialCloses },
    { data: charts },
    { data: strategyVersions },
  ] = await Promise.all([
    supabase
      .from("trade_accounts")
      .select(
        "*, account:accounts(id, nickname, firm_or_broker_name, currency, size, max_risk_per_trade, is_breached, breached_at)"
      )
      .in("trade_id", tradeIds)
      .order("created_at", { ascending: true }),
    supabase
      .from("trade_partial_closes")
      .select("*")
      .in("trade_id", tradeIds)
      .order("closed_at", { ascending: true }),
    supabase
      .from("trade_charts")
      .select("*")
      .in("trade_id", tradeIds)
      .order("created_at", { ascending: true }),
    versionIds.length > 0
      ? supabase
          .from("strategy_versions")
          .select("id, strategy_id, version_number, name")
          .in("id", versionIds)
      : Promise.resolve({ data: [] }),
  ]);

  const signedCharts = await signTradeCharts(
    supabase,
    (charts ?? []) as TradeChart[]
  );

  const taByTrade = new Map<string, typeof tradeAccounts>();
  for (const ta of tradeAccounts ?? []) {
    const arr = taByTrade.get(ta.trade_id) ?? [];
    arr.push(ta);
    taByTrade.set(ta.trade_id, arr);
  }

  const pcByTrade = new Map<string, typeof partialCloses>();
  for (const pc of partialCloses ?? []) {
    const arr = pcByTrade.get(pc.trade_id) ?? [];
    arr.push(pc);
    pcByTrade.set(pc.trade_id, arr);
  }

  const chartsByTrade = new Map<string, TradeChart[]>();
  for (const c of signedCharts) {
    const arr = chartsByTrade.get(c.trade_id) ?? [];
    arr.push(c);
    chartsByTrade.set(c.trade_id, arr);
  }

  const svMap = new Map<
    string,
    { id: string; strategy_id: string; version_number: number; name: string }
  >();
  for (const sv of strategyVersions ?? []) {
    svMap.set(sv.id, sv);
  }

  return trades.map((t) => ({
    ...t,
    trade_accounts: taByTrade.get(t.id) ?? [],
    partial_closes: pcByTrade.get(t.id) ?? [],
    charts: chartsByTrade.get(t.id) ?? [],
    strategy_version: t.strategy_version_id
      ? svMap.get(t.strategy_version_id) ?? null
      : null,
  })) as TradeWithDetails[];
}

export async function fetchSingleTrade(
  supabase: SupabaseClient,
  userId: string,
  tradeId: string
): Promise<TradeWithDetails | null> {
  const { data: trade } = await supabase
    .from("trades")
    .select("*")
    .eq("id", tradeId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!trade) return null;

  const [{ data: tradeAccounts }, { data: partialCloses }, { data: charts }, svRes] =
    await Promise.all([
      supabase
        .from("trade_accounts")
        .select(
          "*, account:accounts(id, nickname, firm_or_broker_name, currency, size, max_risk_per_trade, is_breached, breached_at)"
        )
        .eq("trade_id", tradeId)
        .order("created_at", { ascending: true }),
      supabase
        .from("trade_partial_closes")
        .select("*")
        .eq("trade_id", tradeId)
        .order("closed_at", { ascending: true }),
      supabase
        .from("trade_charts")
        .select("*")
        .eq("trade_id", tradeId)
        .order("created_at", { ascending: true }),
      trade.strategy_version_id
        ? supabase
            .from("strategy_versions")
            .select("id, strategy_id, version_number, name")
            .eq("id", trade.strategy_version_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

  const signedCharts = await signTradeCharts(
    supabase,
    (charts ?? []) as TradeChart[]
  );

  return {
    ...trade,
    trade_accounts: tradeAccounts ?? [],
    partial_closes: partialCloses ?? [],
    charts: signedCharts,
    strategy_version: svRes.data ?? null,
  } as TradeWithDetails;
}
