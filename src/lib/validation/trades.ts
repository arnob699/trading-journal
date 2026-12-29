import { z } from "zod";

export const TRADINGVIEW_SNAPSHOT_REGEX =
  /^https:\/\/(www\.)?tradingview\.com\/x\/([A-Za-z0-9_-]+)\/?$/;

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export const strategyRuleSchema = z.object({
  id: z.string().trim().min(1),
  text: z.string().trim().min(1, "Rule text cannot be empty").max(200),
  required: z.boolean(),
});

export const strategyInputSchema = z.object({
  name: z
    .string()
    .trim()
    .refine(
      (val) => {
        const count = countWords(val);
        return count >= 2 && count <= 3;
      },
      { message: "Strategy name must be 2 to 3 words" }
    )
    .refine((val) => val.length <= 60, {
      message: "Strategy name is too long",
    }),
  description_bullets: z
    .array(z.string().trim().min(1, "Bullet point cannot be empty").max(300))
    .min(1, "Add at least one description bullet point")
    .max(20),
  rules: z.array(strategyRuleSchema).max(30),
  has_backtested_edge: z.boolean(),
  backtest_sample_size: z
    .number()
    .int()
    .min(0)
    .max(1000000)
    .nullable()
    .optional(),
  backtest_win_rate: z.number().min(0).max(100).nullable().optional(),
  backtest_avg_r: z.number().min(-100).max(1000).nullable().optional(),
});

export const tradeRuleCheckSchema = z.object({
  rule_id: z.string().trim().min(1),
  text: z.string().trim().min(1),
  required: z.boolean(),
  checked: z.boolean(),
});

export const tradeChartInputSchema = z
  .object({
    phase: z.enum(["open", "close"]),
    source_type: z.enum(["tradingview_link", "storage_image"]),
    tradingview_url: z.string().trim().nullable().optional(),
    storage_path: z.string().trim().nullable().optional(),
    reason: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.source_type === "tradingview_link") {
      if (
        !data.tradingview_url ||
        !TRADINGVIEW_SNAPSHOT_REGEX.test(data.tradingview_url)
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tradingview_url"],
          message:
            "Enter a valid TradingView snapshot link (https://www.tradingview.com/x/...)",
        });
      }
      if (data.storage_path) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["storage_path"],
          message: "TradingView link cannot have a storage path",
        });
      }
    } else if (!data.storage_path) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["storage_path"],
        message: "Uploaded image path is missing",
      });
    }
  });

export const tradeAccountAllocationSchema = z.object({
  account_id: z.string().uuid("Select a valid account"),
  lot_size: z.number().positive("Lot size must be greater than 0"),
  initial_risk_amount: z.number().positive("Risk amount must be greater than 0"),
});

export const tradeOpenInputSchema = z.object({
  asset: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, "Asset is required")
    .max(30),
  direction: z.enum(["buy", "sell"]),
  opened_at: z.string().datetime({ offset: true }),
  entry_price: z.number().positive("Entry price must be greater than 0"),
  stop_loss: z.number().positive("Stop loss must be greater than 0").nullable().optional(),
  take_profit: z.number().positive("Take profit must be greater than 0").nullable().optional(),
  strategy_version_id: z.string().uuid().nullable().optional(),
  rule_checks: z.array(tradeRuleCheckSchema).default([]),
  has_defined_edge: z.boolean().default(false),
  risk_followed: z.boolean().default(true),
  emotion_tag: z.string().trim().max(50).nullable().optional(),
  accounts: z
    .array(tradeAccountAllocationSchema)
    .min(1, "Select at least one account"),
  charts: z.array(tradeChartInputSchema).max(20).optional().default([]),
  immediate_close: z
    .object({
      closed_at: z.string().datetime({ offset: true }),
      exit_price: z.number().positive("Exit price must be greater than 0"),
      mistake_tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
      exit_notes: z.string().trim().max(2000).nullable().optional(),
      account_pnls: z
        .array(
          z.object({
            account_id: z.string().uuid(),
            net_pnl_amount: z.number().finite(),
          })
        )
        .min(1),
      charts: z.array(tradeChartInputSchema).max(20).optional().default([]),
    })
    .nullable()
    .optional(),
});

export const tradeEntryUpdateSchema = z.object({
  asset: z
    .string()
    .trim()
    .toUpperCase()
    .min(1, "Asset is required")
    .max(30),
  direction: z.enum(["buy", "sell"]),
  opened_at: z.string().datetime({ offset: true }),
  entry_price: z.number().positive("Entry price must be greater than 0"),
  stop_loss: z.number().positive().nullable().optional(),
  take_profit: z.number().positive().nullable().optional(),
  strategy_version_id: z.string().uuid().nullable().optional(),
  rule_checks: z.array(tradeRuleCheckSchema).default([]),
  has_defined_edge: z.boolean().default(false),
  risk_followed: z.boolean().default(true),
  emotion_tag: z.string().trim().max(50).nullable().optional(),
  accounts: z
    .array(tradeAccountAllocationSchema)
    .min(1, "Select at least one account"),
});

export const tradeFullCloseSchema = z.object({
  closed_at: z.string().datetime({ offset: true }),
  exit_price: z.number().positive("Exit price must be greater than 0"),
  mistake_tags: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
  exit_notes: z.string().trim().max(2000).nullable().optional(),
  account_pnls: z
    .array(
      z.object({
        trade_account_id: z.string().uuid(),
        net_pnl_amount: z.number().finite("Enter a valid net P&L amount"),
      })
    )
    .min(1, "Enter net profit or loss per account"),
});

export const partialCloseInputSchema = z.object({
  trade_account_id: z.string().uuid("Select a trade account"),
  closed_at: z.string().datetime({ offset: true }),
  exit_price: z.number().positive("Exit price must be greater than 0"),
  lot_size: z.number().positive("Lot size must be greater than 0"),
  net_pnl_amount: z.number().finite("Net P&L must be a valid number"),
});

export const tradeDraftSchema = z.object({
  trade_id: z.string().uuid().nullable().optional(),
  payload: z.record(z.unknown()),
});
