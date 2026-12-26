export type StaffRole = "gym_owner" | "manager" | "receptionist" | "trainer";
export type StaffStatus = "active" | "inactive" | "suspended";

export interface StaffRecord {
  tenant_user_id: string;
  user_id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  role_name: StaffRole;
  status: StaffStatus;
  employee_code: string | null;
  address: string | null;
  joined_on: string | null;
  branch_ids: string[];
  can_override_expired_attendance: boolean;
  default_permissions: Record<string, boolean>;
  permission_overrides: Record<string, boolean>;
}

export interface StaffPermission {
  permission_key: string;
  module_name: string;
  label: string;
  description: string;
}

export interface StaffActivityEvent {
  id: string;
  tenant_id: string;
  actor_user_id: string;
  target_user_id: string | null;
  event_type: string;
  details: Record<string, unknown>;
  occurred_at: string;
}

export interface StaffInput {
  full_name: string;
  email: string;
  phone: string;
  role_name: Exclude<StaffRole, "gym_owner">;
  branch_ids: string[];
  employee_code: string;
  address: string;
  joined_on: string;
  status: StaffStatus;
}
