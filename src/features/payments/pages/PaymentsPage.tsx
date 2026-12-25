import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, BadgeCheck, CheckCircle2, CreditCard, Eye, Loader2, XCircle } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";

import { membersService } from "@/features/members/services/members.service";
import type { Member } from "@/features/members/types/member.types";
import { membershipPlansService } from "@/features/memberships/services/membership-plans.service";
import type { MembershipPlan } from "@/features/memberships/types/membership-plan.types";
import { paymentsService } from "../services/payments.service";
import type { Payment } from "../types/payment.types";

export default function PaymentsPage() {
  const [searchParams] = useSearchParams();
  const pendingId = searchParams.get("pending");
  const [payments, setPayments] = useState<Payment[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [actionId, setActionId] = useState("");
  const [reference, setReference] = useState("");
  const [startDate, setStartDate] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [paymentRows, memberRows, planRows] = await Promise.all([
        paymentsService.getPayments(),
        membersService.getMembers(),
        membershipPlansService.getPlans(),
      ]);
      setPayments(paymentRows);
      setMembers(memberRows);
      setPlans(planRows);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load payments.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const memberMap = useMemo(() => new Map(members.map((member) => [member.id, member])), [members]);
  const planMap = useMemo(() => new Map(plans.map((plan) => [plan.id, plan])), [plans]);

  const formatMoney = (amount: number) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(amount);

  const statusStyle = (status: Payment["status"]) => {
    if (status === "completed") return "border-emerald-200 bg-emerald-50 text-emerald-700";
    if (status === "failed") return "border-red-200 bg-red-50 text-red-700";
    if (status === "refunded") return "border-slate-200 bg-slate-100 text-slate-600";
    return "border-amber-200 bg-amber-50 text-amber-700";
  };

  async function handleConfirm(payment: Payment) {
    setBusyId(payment.id);
    setError("");
    try {
      const subscriptionId = await paymentsService.confirmAndCreateSubscription(
        payment.id,
        startDate || payment.subscription_start_date || "",
        reference,
      );
      setActionId("");
      setReference("");
      await loadData();
      window.location.assign(`/dashboard/subscriptions/${subscriptionId}`);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Unable to confirm payment.");
    } finally {
      setBusyId("");
    }
  }

  async function handleFail(payment: Payment) {
    if (reason.trim().length < 3) {
      setError("Enter a reason before marking the payment failed.");
      return;
    }
    setBusyId(payment.id);
    setError("");
    try {
      await paymentsService.markFailed(payment.id, reason.trim());
      setActionId("");
      setReason("");
      await loadData();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Unable to update payment.");
    } finally {
      setBusyId("");
    }
  }

  async function handleRefund(payment: Payment) {
    if (reason.trim().length < 3) {
      setError("Enter a reason before refunding the payment.");
      return;
    }
    setBusyId(payment.id);
    setError("");
    try {
      await paymentsService.refund(payment.id, reason.trim(), reference);
      setActionId("");
      setReason("");
      setReference("");
      await loadData();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "Unable to refund payment.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex items-start gap-3">
        <div className="hidden h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary sm:flex">
          <CreditCard className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Payments</h1>
          <p className="mt-1 text-sm text-slate-500">Payment receipts, status history, and subscription links.</p>
        </div>
      </header>

      {pendingId && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Pending payment created. Confirm only after cash or UPI funds have actually been received.
        </div>
      )}

      {error && (
        <div role="alert" className="flex gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          <Loader2 className="mr-2 inline h-4 w-4 animate-spin" /> Loading payment history...
        </div>
      ) : payments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <CreditCard className="mx-auto h-8 w-8 text-slate-400" />
          <h2 className="mt-3 font-semibold text-slate-900">No payments yet</h2>
          <p className="mt-1 text-sm text-slate-500">Create a pending payment from a new subscription or renewal.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50">
                <tr>
                  <th className="px-4 py-3 text-xs font-semibold uppercase text-slate-500">Receipt</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase text-slate-500">Member / Plan</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase text-slate-500">Amount</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase text-slate-500">Method / Reference</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase text-slate-500">Date</th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase text-slate-500">Status</th>
                  <th className="sticky right-0 z-20 min-w-[240px] bg-slate-50 px-4 py-3 text-right text-xs font-semibold uppercase text-slate-500 shadow-[-8px_0_12px_-12px_rgba(15,23,42,0.45)]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((payment) => {
                  const member = memberMap.get(payment.member_id);
                  const plan = payment.plan_id ? planMap.get(payment.plan_id) : undefined;
                  const memberName = member
                    ? `${member.first_name}${member.last_name ? ` ${member.last_name}` : ""}`
                    : "Member";
                  const isActionOpen = actionId === payment.id;

                  return (
                    <tr key={payment.id} className={pendingId === payment.id ? "bg-amber-50/50" : ""}>
                      <td className="px-4 py-4 align-top">
                        <Link to={`/dashboard/payments/${payment.id}`} className="font-semibold text-primary hover:underline">
                          {payment.receipt_number}
                        </Link>
                      </td>
                      <td className="px-4 py-4 align-top">
                        <p className="font-medium text-slate-900">{memberName}</p>
                        <p className="mt-1 text-xs text-slate-500">{payment.plan_name_snapshot ?? plan?.name ?? "Plan details unavailable"}</p>
                        {payment.subscription_id && (
                          <Link to={`/dashboard/subscriptions/${payment.subscription_id}`} className="mt-1 inline-block text-xs font-medium text-primary hover:underline">
                            View linked subscription
                          </Link>
                        )}
                      </td>
                      <td className="px-4 py-4 align-top font-semibold text-slate-900">{formatMoney(payment.amount)}</td>
                      <td className="px-4 py-4 align-top">
                        <p className="capitalize text-slate-700">{payment.payment_method.replaceAll("_", " ")}</p>
                        <p className="mt-1 text-xs text-slate-500">{payment.transaction_reference || "No reference"}</p>
                      </td>
                      <td className="px-4 py-4 align-top text-slate-600">
                        {new Date(payment.payment_date).toLocaleDateString("en-IN")}
                      </td>
                      <td className="px-4 py-4 align-top">
                        <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold capitalize ${statusStyle(payment.status)}`}>
                          {payment.status === "completed" ? <CheckCircle2 className="h-3.5 w-3.5" /> : payment.status === "failed" ? <XCircle className="h-3.5 w-3.5" /> : null}
                          {payment.status}
                        </span>
                      </td>
                      <td className="sticky right-0 z-10 min-w-[240px] bg-white px-4 py-4 text-right align-top shadow-[-8px_0_12px_-12px_rgba(15,23,42,0.45)]">
                        <div className="flex flex-col items-stretch gap-2">
                          <Link to={`/dashboard/payments/${payment.id}`} aria-label="View receipt and history" className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50">
                            <Eye className="h-4 w-4" />
                          </Link>
                          {payment.status === "pending" && (
                            <>
                              <button type="button" onClick={() => { setActionId(isActionOpen ? "" : payment.id); setReference(""); setStartDate(payment.subscription_start_date ?? ""); setReason(""); }} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white shadow-sm ring-1 ring-emerald-700/20 transition hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2">
                                <BadgeCheck className="h-4 w-4" />
                                Confirm {payment.payment_method === "upi" ? "UPI" : "cash"} received
                              </button>
                              <button type="button" onClick={() => { setActionId(isActionOpen ? "" : payment.id); setReason(""); setReference(""); setStartDate(payment.subscription_start_date ?? ""); }} className="inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-50 focus:outline-none focus:ring-2 focus:ring-red-300">
                                <XCircle className="h-3.5 w-3.5" />
                                Mark failed
                              </button>
                            </>
                          )}
                          {payment.status === "completed" && (
                            <button type="button" onClick={() => { setActionId(isActionOpen ? "" : payment.id); setReason(""); setReference(""); }} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50">
                              Refund
                            </button>
                          )}
                        </div>
                        {isActionOpen && (
                          <div className="mt-3 w-72 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm">
                            {payment.status === "pending" ? (
                              <>
                                <p className="text-xs leading-5 text-slate-600">
                                  {payment.payment_method === "upi"
                                    ? "Check that UPI funds arrived, then enter the transaction reference. QR display alone is not confirmation."
                                    : "Confirm only after cash has been received."}
                                </p>
                                <label className="mt-3 block text-xs font-medium text-slate-700">
                                  Subscription start date
                                  <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                                </label>
                                {payment.payment_method === "upi" && (
                                  <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="UPI transaction reference" className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                                )}
                                <textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Reason if payment was not received" className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" rows={2} />
                                <div className="mt-3 flex justify-end gap-2">
                                  <button type="button" disabled={busyId === payment.id} onClick={() => void handleFail(payment)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">Mark failed</button>
                                  <button type="button" disabled={busyId === payment.id} onClick={() => void handleConfirm(payment)} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white">Confirm & activate</button>
                                </div>
                              </>
                            ) : (
                              <>
                                <textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Refund reason" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" rows={2} />
                                <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Refund reference (optional)" className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
                                <div className="mt-3 flex justify-end">
                                  <button type="button" disabled={busyId === payment.id} onClick={() => void handleRefund(payment)} className="rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white">Record refund</button>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
