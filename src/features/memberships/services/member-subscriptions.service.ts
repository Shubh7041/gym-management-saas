import { supabase } from "@/lib/supabase/client";

import type { MemberSubscription } from "../types/member-subscription.types";

const MEMBER_SUBSCRIPTIONS_TABLE = "member_subscriptions";

export const memberSubscriptionsService = {
  async getSubscriptions(): Promise<MemberSubscription[]> {
    const { data, error } = await supabase
      .from(MEMBER_SUBSCRIPTIONS_TABLE)
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      throw new Error(error.message);
    }

    return data ?? [];
  },

  async getSubscriptionById(id: string): Promise<MemberSubscription> {
    const { data, error } = await supabase
      .from(MEMBER_SUBSCRIPTIONS_TABLE)
      .select("*")
      .eq("id", id)
      .single();

    if (error) {
      throw new Error(error.message);
    }

    return data;
  },

  async getSubscriptionsByMember(
    memberId: string,
  ): Promise<MemberSubscription[]> {
    const { data, error } = await supabase
      .from(MEMBER_SUBSCRIPTIONS_TABLE)
      .select("*")
      .eq("member_id", memberId)
      .order("start_date", { ascending: false });

    if (error) {
      throw new Error(error.message);
    }

    return data ?? [];
  },

};
