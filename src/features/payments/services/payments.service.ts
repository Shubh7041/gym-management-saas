import { supabase } from "@/lib/supabase/client";
import type { Payment, PaymentEvent, PaymentMethod } from "../types/payment.types";

export const paymentsService = {
  async getPayments(): Promise<Payment[]> {
    const { data, error } = await supabase
      .from("payments")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) throw new Error(error.message);
    return (data ?? []) as Payment[];
  },

  async getPaymentById(id: string): Promise<Payment> {
    const { data, error } = await supabase
      .from("payments")
      .select("*")
      .eq("id", id)
      .single();

    if (error) throw new Error(error.message);
    return data as Payment;
  },

  async getPaymentForSubscription(subscriptionId: string): Promise<Payment | null> {
    const { data, error } = await supabase
      .from("payments")
      .select("*")
      .eq("subscription_id", subscriptionId)
      .limit(1)
      .maybeSingle();

    if (error) throw new Error(error.message);
    return data as Payment | null;
  },

  async getPaymentEvents(paymentId: string): Promise<PaymentEvent[]> {
    const { data, error } = await supabase
      .from("payment_events")
      .select("*")
      .eq("payment_id", paymentId)
      .order("occurred_at", { ascending: true });

    if (error) throw new Error(error.message);
    return (data ?? []) as PaymentEvent[];
  },

  async createPendingPayment(
    memberId: string,
    planId: string,
    startDate: string,
    paymentMethod: PaymentMethod,
  ): Promise<string> {
    const { data, error } = await supabase.rpc("create_pending_payment", {
      p_member_id: memberId,
      p_plan_id: planId,
      p_start_date: startDate,
      p_payment_method: paymentMethod,
    });

    if (error) throw new Error(error.message);
    return data as string;
  },

  async confirmAndCreateSubscription(
    paymentId: string,
    startDate: string,
    transactionReference?: string,
  ): Promise<string> {
    const { data, error } = await supabase.rpc(
      "confirm_payment_and_create_subscription",
      {
        p_payment_id: paymentId,
        p_start_date: startDate,
        p_transaction_reference: transactionReference?.trim() || null,
      },
    );

    if (error) throw new Error(error.message);
    return data as string;
  },

  async markFailed(paymentId: string, reason: string): Promise<void> {
    const { error } = await supabase.rpc("fail_pending_payment", {
      p_payment_id: paymentId,
      p_reason: reason,
    });

    if (error) throw new Error(error.message);
  },

  async refund(paymentId: string, reason: string, reference?: string): Promise<void> {
    const { error } = await supabase.rpc("refund_payment", {
      p_payment_id: paymentId,
      p_reason: reason,
      p_refund_reference: reference?.trim() || null,
    });

    if (error) throw new Error(error.message);
  },
};
