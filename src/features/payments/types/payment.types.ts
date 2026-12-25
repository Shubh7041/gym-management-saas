export type PaymentMethod = "cash" | "upi";
export type PaymentStatus = "pending" | "completed" | "failed" | "refunded";

export interface Payment {
  id: string;
  tenant_id: string;
  branch_id: string;
  member_id: string;
  plan_id: string | null;
  plan_name_snapshot: string | null;
  subscription_start_date: string | null;
  subscription_id: string | null;
  receipt_number: string;
  amount: number;
  payment_method: PaymentMethod | string;
  payment_date: string;
  transaction_reference: string | null;
  status: PaymentStatus;
  notes: string | null;
  created_at: string;
  confirmed_at: string | null;
  failed_at: string | null;
  refunded_at: string | null;
  refund_reason: string | null;
  refund_reference: string | null;
}

export interface PaymentEvent {
  id: string;
  payment_id: string;
  event_type: string;
  from_status: string | null;
  to_status: string | null;
  details: string | null;
  occurred_at: string;
}
