import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, Clock3, CreditCard, XCircle } from "lucide-react";
import { Link, useParams } from "react-router-dom";

import { membersService } from "@/features/members/services/members.service";
import type { Member } from "@/features/members/types/member.types";
import { membershipPlansService } from "@/features/memberships/services/membership-plans.service";
import { memberSubscriptionsService } from "@/features/memberships/services/member-subscriptions.service";
import type { MemberSubscription } from "@/features/memberships/types/member-subscription.types";
import type { MembershipPlan } from "@/features/memberships/types/membership-plan.types";
import { paymentsService } from "../services/payments.service";
import type { Payment, PaymentEvent } from "../types/payment.types";

export default function PaymentDetailsPage() {
  const { id = "" } = useParams<{ id: string }>();
  const [payment, setPayment] = useState<Payment | null>(null);
  const [events, setEvents] = useState<PaymentEvent[]>([]);
  const [member, setMember] = useState<Member | null>(null);
  const [plan, setPlan] = useState<MembershipPlan | null>(null);
  const [subscription, setSubscription] = useState<MemberSubscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        setLoading(true);
        setError("");
        const paymentRow = await paymentsService.getPaymentById(id);
        const [memberRow, eventRows, planRow, subscriptionRow] = await Promise.all([
          membersService.getMemberById(paymentRow.member_id),
          paymentsService.getPaymentEvents(paymentRow.id),
          paymentRow.plan_id
            ? membershipPlansService.getPlanById(paymentRow.plan_id).catch(() => null)
            : Promise.resolve(null),
          paymentRow.subscription_id
            ? memberSubscriptionsService.getSubscriptionById(paymentRow.subscription_id).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (!active) return;
        setPayment(paymentRow);
        setMember(memberRow);
        setEvents(eventRows);
        setPlan(planRow);
        setSubscription(subscriptionRow);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : "Unable to load payment receipt.");
      } finally {
        if (active) setLoading(false);
      }
    }
    if (id) void load();
    return () => { active = false; };
  }, [id]);

  const formatMoney = (amount: number) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(amount);

  if (loading) {
    return <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Loading receipt...</div>;
  }

  if (error || !payment) {
    return (
      <div className="space-y-4">
        <Link to="/dashboard/payments" className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"><ArrowLeft className="h-4 w-4" />Back to payments</Link>
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error || "Payment not found."}</div>
      </div>
    );
  }

  const memberName = member ? `${member.first_name}${member.last_name ? ` ${member.last_name}` : ""}` : "Member";
  const StatusIcon = payment.status === "completed" ? CheckCircle2 : payment.status === "pending" ? Clock3 : XCircle;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link to="/dashboard/payments" className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"><ArrowLeft className="h-4 w-4" />Back to payments</Link>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><CreditCard className="h-5 w-5" /></div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Payment receipt</p>
              <h1 className="mt-1 text-xl font-bold text-slate-900">{payment.receipt_number}</h1>
              <p className="mt-1 text-sm text-slate-500">{new Date(payment.payment_date).toLocaleString("en-IN")}</p>
            </div>
          </div>
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-slate-200 px-3 py-1.5 text-xs font-semibold capitalize text-slate-700"><StatusIcon className="h-4 w-4" />{payment.status}</span>
        </div>

        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Info label="Member" value={memberName} />
          <Info label="Member code" value={member?.member_code ?? "—"} />
          <Info label="Plan" value={payment.plan_name_snapshot ?? plan?.name ?? "Plan details unavailable"} />
          <Info label="Subscription start date" value={payment.subscription_start_date ?? "—"} />
          <Info label="Amount" value={formatMoney(payment.amount)} />
          <Info label="Method" value={payment.payment_method.toUpperCase()} />
          <Info label="Payment reference" value={payment.transaction_reference ?? "—"} />
          <Info label="Confirmed at" value={payment.confirmed_at ? new Date(payment.confirmed_at).toLocaleString("en-IN") : "—"} />
          <Info label="Refund reference" value={payment.refund_reference ?? "—"} />
          <Info label="Refund reason" value={payment.refund_reason ?? "—"} />
        </div>

        {subscription && (
          <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Linked subscription</p>
            <Link to={`/dashboard/subscriptions/${subscription.id}`} className="mt-1 inline-block text-sm font-semibold text-emerald-900 underline decoration-emerald-300 underline-offset-2">
              {subscription.start_date} to {subscription.end_date} · {subscription.status}
            </Link>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <h2 className="font-semibold text-slate-900">Payment history</h2>
        <ol className="mt-4 space-y-4">
          {events.map((event) => (
            <li key={event.id} className="flex gap-3">
              <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-primary" />
              <div>
                <p className="text-sm font-medium capitalize text-slate-900">{event.event_type.replaceAll("_", " ")}</p>
                <p className="mt-0.5 text-xs text-slate-500">{new Date(event.occurred_at).toLocaleString("en-IN")}</p>
                {event.details && <p className="mt-1 text-sm text-slate-600">{event.details}</p>}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl border border-slate-100 bg-slate-50 p-4"><p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p><p className="mt-2 break-words text-sm font-semibold text-slate-900">{value}</p></div>;
}
