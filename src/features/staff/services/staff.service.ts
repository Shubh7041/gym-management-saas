import { supabase } from "@/lib/supabase/client";
import type { StaffActivityEvent, StaffInput, StaffPermission, StaffRecord } from "../types/staff.types";

export const staffService = {
  async list(tenantId: string): Promise<StaffRecord[]> {
    const { data, error } = await supabase.rpc("list_staff", { p_tenant_id: tenantId });
    if (error) throw new Error(error.message);
    return (data ?? []) as StaffRecord[];
  },

  async permissions(): Promise<StaffPermission[]> {
    const { data, error } = await supabase
      .from("staff_permission_definitions")
      .select("permission_key,module_name,label,description")
      .order("module_name")
      .order("label");
    if (error) throw new Error(error.message);
    return (data ?? []) as StaffPermission[];
  },

  async activity(tenantId: string): Promise<StaffActivityEvent[]> {
    const { data, error } = await supabase
      .from("staff_activity_events")
      .select("id,tenant_id,actor_user_id,target_user_id,event_type,details,occurred_at")
      .eq("tenant_id", tenantId)
      .order("occurred_at", { ascending: false })
      .limit(20);
    if (error) throw new Error(error.message);
    return (data ?? []) as StaffActivityEvent[];
  },

  async invite(tenantId: string, input: StaffInput): Promise<void> {
    const { error } = await supabase.functions.invoke("invite-staff", {
      body: {
        tenant_id: tenantId,
        email: input.email,
        full_name: input.full_name,
        phone: input.phone,
        role_name: input.role_name,
        branch_ids: input.branch_ids,
        employee_code: input.employee_code,
        address: input.address,
        joined_on: input.joined_on,
      },
    });
    if (error) throw new Error(error.message);
  },

  async update(tenantUserId: string, input: StaffInput): Promise<void> {
    const { error } = await supabase.rpc("update_staff_membership", {
      p_tenant_user_id: tenantUserId,
      p_role_name: input.role_name,
      p_status: input.status,
      p_branch_ids: input.branch_ids,
      p_full_name: input.full_name,
      p_phone: input.phone || null,
      p_employee_code: input.employee_code,
      p_address: input.address || null,
      p_joined_on: input.joined_on,
    });
    if (error) throw new Error(error.message);
  },

  async setPermission(tenantUserId: string, key: string, isGranted: boolean): Promise<void> {
    const { error } = await supabase.rpc("set_staff_permission", {
      p_tenant_user_id: tenantUserId,
      p_permission_key: key,
      p_is_granted: isGranted,
    });
    if (error) throw new Error(error.message);
  },

  async acceptInvitation(token: string): Promise<void> {
    const { error } = await supabase.rpc("accept_staff_invitation", {
      p_invite_token: token,
    });
    if (error) throw new Error(error.message);
  },
};
