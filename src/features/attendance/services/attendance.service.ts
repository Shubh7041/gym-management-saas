import { supabase } from "@/lib/supabase/client";

export interface AttendanceRecord {
  id: string;
  tenant_id: string;
  branch_id: string;
  member_id: string;
  subscription_id: string;
  checked_in_at: string;
  checked_in_by: string;
  checked_out_at: string | null;
  checked_out_by: string | null;
  override_used: boolean;
  override_reason: string | null;
  checkin_source: "manual" | "biometric";
}

export interface OverrideStaff {
  tenant_user_id: string;
  user_id: string;
  full_name: string;
  email: string | null;
  branch_id: string | null;
  branch_name: string | null;
  permission_enabled: boolean;
}

export const attendanceService = {
  async getForDay(day: string, branchId?: string | null): Promise<AttendanceRecord[]> {
    const start = new Date(`${day}T00:00:00+05:30`).toISOString();
    const end = new Date(`${day}T23:59:59.999+05:30`).toISOString();
    let dailyQuery = supabase.from("attendance_records").select("*")
      .gte("checked_in_at", start).lte("checked_in_at", end);
    let openQuery = supabase.from("attendance_records").select("*").is("checked_out_at", null);
    if (branchId) {
      dailyQuery = dailyQuery.eq("branch_id", branchId);
      openQuery = openQuery.eq("branch_id", branchId);
    }
    const [daily, open] = await Promise.all([dailyQuery, openQuery]);
    if (daily.error) throw new Error(daily.error.message);
    if (open.error) throw new Error(open.error.message);
    const unique = new Map<string, AttendanceRecord>();
    for (const row of [...(daily.data ?? []), ...(open.data ?? [])]) unique.set(row.id, row as AttendanceRecord);
    return [...unique.values()].sort((left, right) => right.checked_in_at.localeCompare(left.checked_in_at));
  },

  async canOverride(tenantId: string, branchId: string): Promise<boolean> {
    const { data, error } = await supabase.rpc("can_override_expired_attendance", {
      p_tenant_id: tenantId,
      p_branch_id: branchId,
    });
    if (error) throw new Error(error.message);
    return Boolean(data);
  },

  async checkIn(memberId: string, overrideExpired: boolean, reason: string): Promise<string> {
    const { data, error } = await supabase.rpc("check_in_member", {
      p_member_id: memberId,
      p_override_expired: overrideExpired,
      p_override_reason: reason.trim() || null,
    });
    if (error) throw new Error(error.message);
    return data as string;
  },

  async checkOut(attendanceId: string): Promise<void> {
    const { error } = await supabase.rpc("check_out_attendance", {
      p_attendance_id: attendanceId,
    });
    if (error) throw new Error(error.message);
  },

  async getOverrideStaff(tenantId: string): Promise<OverrideStaff[]> {
    const { data, error } = await supabase.rpc("get_attendance_override_staff", {
      p_tenant_id: tenantId,
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as OverrideStaff[];
  },

  async setOverridePermission(tenantUserId: string, enabled: boolean): Promise<void> {
    const { error } = await supabase.rpc("set_attendance_override_permission", {
      p_tenant_user_id: tenantUserId,
      p_enabled: enabled,
    });
    if (error) throw new Error(error.message);
  },
};
