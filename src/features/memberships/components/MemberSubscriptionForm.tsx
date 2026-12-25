import { useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

import { memberSubscriptionSchema } from "../schemas/member-subscription.schema";
import type { MemberSubscriptionFormValues } from "../schemas/member-subscription.schema";
import type { Member } from "@/features/members/types/member.types";
import type { MembershipPlan } from "../types/membership-plan.types";
import { getTodayDateString } from "../utils/subscription-date.utils";

interface MemberSubscriptionFormProps {
  members: Member[];
  plans: MembershipPlan[];
  defaultValues?: Partial<MemberSubscriptionFormValues>;
  loading?: boolean;
  isRenewalMode?: boolean;
  onSubmit: (values: MemberSubscriptionFormValues) => Promise<void>;
  onCancel: () => void;
}

export default function MemberSubscriptionForm({
  members,
  plans,
  defaultValues,
  loading = false,
  isRenewalMode = false,
  onSubmit,
  onCancel,
}: MemberSubscriptionFormProps) {
  const activeMembers = useMemo(
    () => members.filter((member) => member.status === "active"),
    [members],
  );
  const activePlans = useMemo(
    () => plans.filter((plan) => plan.status === "active"),
    [plans],
  );

  const form = useForm<MemberSubscriptionFormValues>({
    resolver: zodResolver(memberSubscriptionSchema),
    defaultValues: {
      member_id: "",
      plan_id: "",
      start_date: getTodayDateString(),
      payment_method: "cash",
      ...defaultValues,
    },
  });

  const selectedPlanId = form.watch("plan_id");
  const selectedPlan = activePlans.find((plan) => plan.id === selectedPlanId);

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
      <div className="space-y-2">
        <label htmlFor="member_id" className="text-sm font-medium">Member</label>
        <select
          id="member_id"
          disabled={isRenewalMode || loading}
          {...form.register("member_id")}
          className={`w-full rounded-md border bg-white px-3 py-2 text-sm outline-none ${form.formState.errors.member_id ? "border-red-500" : "border-slate-300"}`}
        >
          <option value="">Select member</option>
          {activeMembers.map((member) => (
            <option key={member.id} value={member.id}>
              {member.member_code} - {member.first_name}
              {member.last_name ? ` ${member.last_name}` : ""}
            </option>
          ))}
        </select>
        {form.formState.errors.member_id && (
          <p className="text-sm text-red-600">{form.formState.errors.member_id.message}</p>
        )}
      </div>

      <div className="space-y-2">
        <label htmlFor="plan_id" className="text-sm font-medium">Membership Plan</label>
        <select
          id="plan_id"
          disabled={loading}
          {...form.register("plan_id")}
          className={`w-full rounded-md border bg-white px-3 py-2 text-sm outline-none ${form.formState.errors.plan_id ? "border-red-500" : "border-slate-300"}`}
        >
          <option value="">Select membership plan</option>
          {activePlans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name} - ₹{plan.price.toLocaleString("en-IN")}
            </option>
          ))}
        </select>
        {form.formState.errors.plan_id && (
          <p className="text-sm text-red-600">{form.formState.errors.plan_id.message}</p>
        )}
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <label htmlFor="start_date" className="text-sm font-medium">Subscription Start Date</label>
          <input
            id="start_date"
            type="date"
            disabled={loading}
            {...form.register("start_date")}
            className={`w-full rounded-md border bg-white px-3 py-2 text-sm outline-none ${form.formState.errors.start_date ? "border-red-500" : "border-slate-300"}`}
          />
          {form.formState.errors.start_date && (
            <p className="text-sm text-red-600">{form.formState.errors.start_date.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <label htmlFor="payment_method" className="text-sm font-medium">Payment Method</label>
          <select
            id="payment_method"
            disabled={loading}
            {...form.register("payment_method")}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none"
          >
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
          </select>
        </div>
      </div>

      {selectedPlan && (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Amount due</p>
              <p className="mt-1 text-xl font-bold text-slate-900">₹{selectedPlan.price.toLocaleString("en-IN")}</p>
            </div>
            <p className="text-sm text-slate-600">{selectedPlan.duration_days} days</p>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            The database reads the active plan price and duration when it creates the pending payment.
          </p>
        </div>
      )}

      <div className="flex justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={loading}
          className="rounded-md border px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={loading}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {loading ? "Creating pending payment..." : "Create Pending Payment"}
        </button>
      </div>
    </form>
  );
}
