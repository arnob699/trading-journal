import { z } from "zod";

export const signupSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  username: z
    .string()
    .trim()
    .regex(
      /^[a-zA-Z0-9_]{3,24}$/,
      "Username must be 3 to 24 letters, numbers, or underscores"
    ),
  displayName: z.string().trim().max(40).optional(),
  adminNoticeAccepted: z.literal(true, {
    errorMap: () => ({
      message: "You must acknowledge that the admin can see all data and chats",
    }),
  }),
});

export const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

const optionalPositivePct = z
  .union([z.number().min(0).max(100), z.nan(), z.null(), z.undefined()])
  .transform((v) => (typeof v === "number" && !Number.isNaN(v) ? v : null));

const optionalTargetPct = z
  .union([z.number().min(0).max(1000), z.nan(), z.null(), z.undefined()])
  .transform((v) => (typeof v === "number" && !Number.isNaN(v) ? v : null));

export const accountInputSchema = z
  .object({
    account_type: z.enum(["prop_firm", "personal_broker"]),
    firm_or_broker_name: z.string().trim().min(1, "Firm or broker name is required").max(80),
    nickname: z.string().trim().min(1, "Account nickname is required").max(80),
    size: z.number().positive("Account size must be greater than 0"),
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .min(2, "Currency code is required")
      .max(10),
    usd_conversion_rate: z
      .number()
      .positive("USD conversion rate must be greater than 0"),
    phase: z.enum(["challenge", "verification", "funded"]).nullable().optional(),
    daily_loss_limit: optionalPositivePct,
    max_drawdown: optionalPositivePct,
    profit_target: optionalTargetPct,
    max_risk_per_trade: z
      .number()
      .gt(0, "Max risk per trade must be greater than 0")
      .lte(100, "Max risk per trade cannot exceed 100%"),
  })
  .superRefine((data, ctx) => {
    if (data.currency === "USD" && data.usd_conversion_rate !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["usd_conversion_rate"],
        message: "USD accounts must use a conversion rate of 1",
      });
    }
    if (data.account_type === "prop_firm") {
      if (!data.phase) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["phase"],
          message: "Phase is required for Prop Firm accounts",
        });
      }
      if (data.daily_loss_limit === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["daily_loss_limit"],
          message: "Daily loss limit (%) is required for Prop Firm accounts",
        });
      }
      if (data.max_drawdown === null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["max_drawdown"],
          message: "Maximum drawdown (%) is required for Prop Firm accounts",
        });
      }
    }
  });

export const breachAccountSchema = z.object({
  password: z.string().min(1, "Enter your current password to confirm"),
});

export const themePreferenceSchema = z.object({
  theme_preference: z.enum(["light", "dark", "system"]),
});
