import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertCircle, ArrowLeft, Check, Search, ShieldCheck, UserPlus, Users, X } from "lucide-react";
import { useAppStore } from "@/stores/app.store";
import { supabase } from "@/lib/supabase/client";
import { staffService } from "../services/staff.service";
import type { StaffActivityEvent, StaffInput, StaffPermission, StaffRecord } from "../types/staff.types";

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const blankInput = (): StaffInput => ({
  full_name: "", email: "", phone: "", role_name: "receptionist", branch_ids: [],
  employee_code: "", address: "", joined_on: today(), status: "active",
});

export default function StaffPage() {
  const tenant = useAppStore((state) => state.currentTenant);
  const branches = useAppStore((state) => state.branches);
  const [staff, setStaff] = useState<StaffRecord[]>([]);
  const [permissions, setPermissions] = useState<StaffPermission[]>([]);
  const [activity, setActivity] = useState<StaffActivityEvent[]>([]);
  const [isOwner, setIsOwner] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<StaffRecord | null>(null);
  const [form, setForm] = useState<StaffInput>(blankInput);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StaffRecord | null>(null);

  const load = useCallback(async () => {
    if (!tenant) { setLoading(false); return; }
    setLoading(true); setError("");
    try {
      const [rows, permissionRows, activityRows, ownerResult] = await Promise.all([
        staffService.list(tenant.id),
        staffService.permissions(),
        staffService.activity(tenant.id),
        supabase.rpc("is_gym_owner_for_tenant", { p_tenant_id: tenant.id }),
      ]);
      setStaff(rows); setPermissions(permissionRows); setActivity(activityRows); setIsOwner(Boolean(ownerResult.data));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load staff.");
    } finally { setLoading(false); }
  }, [tenant]);

  useEffect(() => { void load(); }, [load]);

  const visibleStaff = useMemo(() => staff.filter((person) =>
    `${person.full_name} ${person.email ?? ""} ${person.employee_code ?? ""}`
      .toLowerCase().includes(search.trim().toLowerCase())), [staff, search]);
  const groupedPermissions = useMemo(() => permissions.reduce<Record<string, StaffPermission[]>>((groups, permission) => {
    (groups[permission.module_name] ??= []).push(permission);
    return groups;
  }, {}), [permissions]);

  function startInvite() {
    setEditing(null); setSelected(null);
    setFormOpen(true);
    setForm({ ...blankInput(), branch_ids: branches[0] ? [branches[0].id] : [] });
    setError(""); setNotice("");
  }

  function startEdit(person: StaffRecord) {
    if (person.role_name === "gym_owner") return;
    setEditing(person); setSelected(person);
    setFormOpen(true);
    setForm({
      full_name: person.full_name, email: person.email ?? "", phone: person.phone ?? "",
      role_name: person.role_name,
      branch_ids: person.branch_ids, employee_code: person.employee_code ?? "",
      address: person.address ?? "", joined_on: person.joined_on ?? today(), status: person.status,
    });
    setError(""); setNotice("");
  }

  function toggleBranch(branchId: string) {
    setForm((current) => ({
      ...current,
      branch_ids: current.branch_ids.includes(branchId)
        ? current.branch_ids.filter((id) => id !== branchId)
        : [...current.branch_ids, branchId],
    }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!tenant) return;
    if (!form.branch_ids.length) { setError("Select at least one branch."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      if (editing) {
        await staffService.update(editing.tenant_user_id, form);
        setNotice("Staff profile updated.");
      } else {
        await staffService.invite(tenant.id, form);
        setNotice(`Invitation sent to ${form.email}.`);
      }
      setEditing(null); setSelected(null); setForm(blankInput()); setFormOpen(false);
      await load();
    } catch (actionError) { setError(actionError instanceof Error ? actionError.message : "Unable to save staff profile."); }
    finally { setBusy(false); }
  }

  async function togglePermission(person: StaffRecord, key: string, granted: boolean) {
    setBusy(true); setError("");
    try {
      await staffService.setPermission(person.tenant_user_id, key, granted);
      if (tenant) {
        const refreshed = await staffService.list(tenant.id);
        setStaff(refreshed);
        setSelected((current) => current?.tenant_user_id === person.tenant_user_id
          ? refreshed.find((item) => item.tenant_user_id === person.tenant_user_id) ?? current
          : current);
      }
      setNotice("Permission updated and recorded in the staff activity history.");
    } catch (actionError) { setError(actionError instanceof Error ? actionError.message : "Unable to update permission."); }
    finally { setBusy(false); }
  }

  const effectivePermission = (person: StaffRecord, key: string) =>
    person.permission_overrides[key] ?? person.default_permissions[key] ?? false;

  return <div className="space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="text-2xl font-bold tracking-tight text-slate-900">Staff &amp; employees</h1><p className="mt-1 text-sm text-slate-500">Manage staff accounts, roles, branch access, and special permissions.</p></div>
      {!editing && !selected && <button type="button" onClick={startInvite} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"><UserPlus className="h-4 w-4" /> Invite staff</button>}
    </header>
    {error && <div role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertCircle className="h-5 w-5 shrink-0" />{error}</div>}
    {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}

    {formOpen ? <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">{editing ? "Edit staff profile" : "Invite a staff member"}</h2><p className="mt-1 text-xs text-slate-500">The staff member receives a secure Supabase Auth invitation by email.</p></div><button type="button" onClick={() => { setEditing(null); setSelected(null); setForm(blankInput()); setFormOpen(false); }} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Close form"><X className="h-4 w-4" /></button></div>
      <form onSubmit={(event) => void submit(event)} className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-700">Full name<input required minLength={2} maxLength={150} value={form.full_name} onChange={(event) => setForm({ ...form, full_name: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="text-sm font-medium text-slate-700">Email<input required type="email" readOnly={Boolean(editing)} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 read-only:bg-slate-50" /></label>
        <label className="text-sm font-medium text-slate-700">Phone<input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="text-sm font-medium text-slate-700">Employee code<input required value={form.employee_code} onChange={(event) => setForm({ ...form, employee_code: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
        <label className="text-sm font-medium text-slate-700">Role<select value={form.role_name} onChange={(event) => setForm({ ...form, role_name: event.target.value as StaffInput["role_name"] })} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2"><option value="receptionist">Receptionist</option><option value="trainer">Trainer</option>{isOwner && <option value="manager">Manager</option>}</select></label>
        <label className="text-sm font-medium text-slate-700">Joining date<input required type="date" value={form.joined_on} onChange={(event) => setForm({ ...form, joined_on: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
        {editing && <label className="text-sm font-medium text-slate-700">Account status<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as StaffInput["status"] })} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2"><option value="active">Active</option><option value="inactive">Inactive</option><option value="suspended">Suspended</option></select></label>}
        <label className="text-sm font-medium text-slate-700 sm:col-span-2">Address<textarea rows={2} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2" /></label>
        <fieldset className="sm:col-span-2"><legend className="text-sm font-medium text-slate-700">Authorized branches</legend><div className="mt-2 grid gap-2 sm:grid-cols-2">{branches.map((branch) => <label key={branch.id} className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-700"><input type="checkbox" checked={form.branch_ids.includes(branch.id)} onChange={() => toggleBranch(branch.id)} className="h-4 w-4 accent-slate-900" />{branch.name}</label>)}</div></fieldset>
        <div className="flex justify-end sm:col-span-2"><button disabled={busy || form.branch_ids.length === 0} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50">{editing ? <Check className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}{editing ? "Save changes" : "Send invitation"}</button></div>
      </form>
    </section> : null}

    {selected && !editing && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><button type="button" onClick={() => setSelected(null)} className="mb-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900"><ArrowLeft className="h-3.5 w-3.5" /> Staff directory</button><h2 className="text-lg font-semibold text-slate-900">{selected.full_name} · permissions</h2><p className="mt-1 text-sm text-slate-500">{selected.role_name.replaceAll("_", " ")} · {selected.employee_code ?? "No employee code"}</p></div><button type="button" onClick={() => startEdit(selected)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">Edit profile</button></div>
      <div className="grid gap-4 md:grid-cols-2">{Object.entries(groupedPermissions).map(([module, items]) => <div key={module} className="rounded-xl border border-slate-200 p-4"><h3 className="mb-2 text-sm font-semibold capitalize text-slate-800">{module}</h3><div className="space-y-2">{items.map((permission) => { const checked = effectivePermission(selected, permission.permission_key); const ownerOnly = permission.permission_key === "attendance.override_expired" || permission.permission_key === "staff.manage"; return <label key={permission.permission_key} className={`flex items-start gap-3 rounded-lg p-2 text-sm ${ownerOnly && !isOwner ? "opacity-60" : ""}`}><input type="checkbox" checked={checked} disabled={busy || (ownerOnly && !isOwner)} onChange={(event) => void togglePermission(selected, permission.permission_key, event.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-600" /><span><span className="font-medium text-slate-800">{permission.label}</span><span className="mt-0.5 block text-xs text-slate-500">{permission.description}</span>{Object.hasOwn(selected.permission_overrides, permission.permission_key) && <span className="mt-1 inline-block text-[11px] font-semibold uppercase tracking-wide text-primary">Custom override</span>}</span></label>; })}</div></div>)}</div>
      <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><ShieldCheck className="h-4 w-4 shrink-0" />Expired membership overrides are owner-controlled, require a reason at check-in, and create an audit record.</div>
    </section>}

    {!selected && !formOpen && <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4"><div><h2 className="font-semibold text-slate-900">Staff directory</h2><p className="mt-1 text-xs text-slate-500">{staff.length} staff memberships in this gym</p></div><label className="relative"><Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search staff" className="w-56 rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm" /></label></div>
      {loading ? <p className="p-6 text-sm text-slate-500">Loading staff…</p> : visibleStaff.length === 0 ? <div className="p-10 text-center"><Users className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-2 text-sm text-slate-500">No staff records found.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[780px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Employee</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Branches</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Access</th><th className="px-4 py-3 text-right">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{visibleStaff.map((person) => <tr key={person.tenant_user_id}><td className="px-4 py-3"><p className="font-semibold text-slate-900">{person.full_name}</p><p className="text-xs text-slate-500">{person.email ?? "No email"} · {person.employee_code ?? "Owner"}</p></td><td className="px-4 py-3 capitalize text-slate-700">{person.role_name.replaceAll("_", " ")}</td><td className="px-4 py-3 text-slate-600">{person.role_name === "gym_owner" ? "All branches" : person.branch_ids.map((id) => branches.find((branch) => branch.id === id)?.name).filter(Boolean).join(", ") || "None"}</td><td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${person.status === "active" ? "bg-emerald-50 text-emerald-700" : person.status === "suspended" ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-600"}`}>{person.status}</span></td><td className="px-4 py-3">{person.can_override_expired_attendance ? <span className="text-xs font-semibold text-amber-700">Expired override enabled</span> : <span className="text-xs text-slate-500">Role permissions</span>}</td><td className="px-4 py-3 text-right">{person.role_name === "gym_owner" ? <span className="text-xs text-slate-400">Owner</span> : <div className="flex justify-end gap-2"><button type="button" onClick={() => setSelected(person)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Permissions</button><button type="button" onClick={() => startEdit(person)} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800">Edit</button></div>}</td></tr>)}</tbody></table></div>}
    </section>}

    {!selected && !formOpen && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><h2 className="font-semibold text-slate-900">Recent staff activity</h2>{activity.length ? <ul className="mt-3 divide-y divide-slate-100">{activity.map((event) => { const actor = staff.find((person) => person.user_id === event.actor_user_id); const target = event.target_user_id ? staff.find((person) => person.user_id === event.target_user_id) : undefined; return <li key={event.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"><div><span className="font-medium text-slate-800">{actor?.full_name ?? "Staff account"}</span><span className="text-slate-600"> {event.event_type.replaceAll("_", " ")}{target ? ` · ${target.full_name}` : typeof event.details.email === "string" ? ` · ${event.details.email}` : ""}</span></div><time className="text-xs text-slate-500">{new Date(event.occurred_at).toLocaleString("en-IN")}</time></li>; })}</ul> : <p className="mt-2 text-sm text-slate-500">No staff activity recorded yet.</p>}</section>}
  </div>;
}
