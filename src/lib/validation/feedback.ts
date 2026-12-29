import { z } from "zod";

export const dailyFeedbackInputSchema = z
  .object({
    feedback_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid date"),
    submission_type: z.enum(["full", "no_trade"]),
    followed_plan: z.boolean().nullable().optional(),
    followed_risk_management: z.boolean().nullable().optional(),
    mood: z.number().int().min(1).max(5).nullable().optional(),
    what_went_well: z.string().trim().max(2000).nullable().optional(),
    mistakes: z.string().trim().max(2000).nullable().optional(),
    lesson: z.string().trim().max(2000).nullable().optional(),
    plan_for_tomorrow: z.string().trim().max(2000).nullable().optional(),
    no_trade_note: z.string().trim().max(1000).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.submission_type === "full") {
      if (data.followed_plan === null || data.followed_plan === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["followed_plan"],
          message: "Select whether you followed the plan",
        });
      }
      if (
        data.followed_risk_management === null ||
        data.followed_risk_management === undefined
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["followed_risk_management"],
          message: "Select whether you followed risk management",
        });
      }
      if (data.mood === null || data.mood === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["mood"],
          message: "Select a mood rating from 1 to 5",
        });
      }
    }
  });
