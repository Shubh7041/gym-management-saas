import { z } from "zod";

export const memberSubscriptionSchema = z.object({
  member_id: z.string().uuid("Please select a member."),
  plan_id: z.string().uuid("Please select a membership plan."),
  start_date: z.string().min(1, "Start date is required."),
  payment_method: z.enum(["cash", "upi"]),
});

export type MemberSubscriptionFormValues = z.infer<
  typeof memberSubscriptionSchema
>;
