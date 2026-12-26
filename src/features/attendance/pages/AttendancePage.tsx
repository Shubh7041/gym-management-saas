import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { AlertCircle, CalendarDays, Check, Clock3, Download, LogIn, LogOut, Search, ShieldCheck, Users } from "lucide-react";

import { membersService } from "@/features/members/services/members.service";
import type { Member } from "@/features/members/types/member.types";
import { useAppStore } from "@/stores/app.store";
import { attendanceService, type AttendanceRecord, type OverrideStaff } from "../services/attendance.service";

const localDate = () => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).formatToParts(new Date());
  return `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}-${parts.find((part) => part.type === "day")?.value}`;
};

export default function AttendancePage() {
  const tenant = useAppStore((state) => state.currentTenant);
  const branches = useAppStore((state) => state.branches);
  const selectedBranchId = useAppStore((state) => state.selectedBranchId);
  const [branchId, setBranchId] = useState(selectedBranchId ?? "");
  const [date, setDate] = useState(localDate);
  const [search, setSearch] = useState("");
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [staff, setStaff] = useState<OverrideStaff[]>([]);
  const [isOwner, setIsOwner] = useState(false);
  const [memberId, setMemberId] = useState("");
  const [overrideAllowed, setOverrideAllowed] = useState(false);
  const [override, setOverride] = useState(false);
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!tenant) { setLoading(false); return; }
    setLoading(true);
    setError("");
    try {
      const [rows, memberRows] = await Promise.all([
        attendanceService.getForDay(date, branchId || null),
        membersService.getMembers(),
      ]);
      setRecords(rows);
      setMembers(memberRows);
      try {
        setStaff(await attendanceService.getOverrideStaff(tenant.id));
        setIsOwner(true);
      } catch {
        setStaff([]);
        setIsOwner(false);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load attendance.");
    } finally { setLoading(false); }
  }, [branchId, date, tenant]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setBranchId(selectedBranchId ?? ""); }, [selectedBranchId]);

  const memberMap = useMemo(() => new Map(members.map((member) => [member.id, member])), [members]);
  const eligibleMembers = useMemo(() => members.filter((member) => member.status === "active" && (!branchId || member.branch_id === branchId)), [members, branchId]);
  const visibleRecords = useMemo(() => records.filter((record) => {
    const member = memberMap.get(record.member_id);
    const needle = search.trim().toLocaleLowerCase();
    return !needle || `${member?.first_name ?? ""} ${member?.last_name ?? ""} ${member?.member_code ?? ""}`.toLocaleLowerCase().includes(needle);
  }), [memberMap, records, search]);
  const selectedMember = eligibleMembers.find((member) => member.id === memberId);

  useEffect(() => {
    let cancelled = false;
    setOverrideAllowed(false);
    if (!tenant || !selectedMember) return;
    void attendanceService.canOverride(tenant.id, selectedMember.branch_id)
      .then((allowed) => { if (!cancelled) setOverrideAllowed(allowed); })
      .catch(() => { if (!cancelled) setOverrideAllowed(false); });
    return () => { cancelled = true; };
  }, [selectedMember, tenant]);

  const memberName = (id: string) => {
    const member = memberMap.get(id);
    return member ? `${member.first_name}${member.last_name ? ` ${member.last_name}` : ""}` : "Member";
  };
  const time = (value: string | null) => value ? new Date(value).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—";

  async function checkIn(event: FormEvent) {
    event.preventDefault();
    if (!memberId) return;
    if (override && reason.trim().length < 3) { setError("Enter an override reason (at least 3 characters)."); return; }
    setBusy(true); setError(""); setNotice("");
    try {
      await attendanceService.checkIn(memberId, override, reason);
      setNotice(`${memberName(memberId)} checked in.`);
      setMemberId(""); setOverride(false); setReason("");
      await load();
    } catch (actionError) { setError(actionError instanceof Error ? actionError.message : "Unable to check in member."); }
    finally { setBusy(false); }
  }

  async function checkOut(id: string) {
    setBusy(true); setError("");
    try { await attendanceService.checkOut(id); setNotice("Member checked out."); await load(); }
    catch (actionError) { setError(actionError instanceof Error ? actionError.message : "Unable to check out member."); }
    finally { setBusy(false); }
  }

  async function changePermission(person: OverrideStaff) {
    setBusy(true); setError("");
    try {
      await attendanceService.setOverridePermission(person.tenant_user_id, !person.permission_enabled);
      setStaff((current) => current.map((item) => item.tenant_user_id === person.tenant_user_id ? { ...item, permission_enabled: !item.permission_enabled } : item));
    } catch (actionError) { setError(actionError instanceof Error ? actionError.message : "Unable to update permission."); }
    finally { setBusy(false); }
  }

  function exportCsv() {
    const escape = (value: string) => `"${value.replaceAll('"', '""')}"`;
    const lines = ["Member,Member code,Branch,Date,Check in,Check out,Override,Reason", ...visibleRecords.map((record) => {
      const member = memberMap.get(record.member_id);
      const branch = branches.find((item) => item.id === record.branch_id);
      return [memberName(record.member_id), member?.member_code ?? "", branch?.name ?? "", date, time(record.checked_in_at), time(record.checked_out_at), record.override_used ? "Yes" : "No", record.override_reason ?? ""].map(escape).join(",");
    })];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `attendance-${date}.csv`; anchor.click(); URL.revokeObjectURL(url);
  }

  return <div className="space-y-6">
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div><h1 className="text-2xl font-bold tracking-tight text-slate-900">Attendance</h1><p className="mt-1 text-sm text-slate-500">Daily check-ins, check-outs, and membership override audit.</p></div>
      <button type="button" onClick={exportCsv} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"><Download className="h-4 w-4" /> Export report</button>
    </header>

    {error && <div role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertCircle className="h-5 w-5 shrink-0" />{error}</div>}
    {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}

    <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.75fr)]">
      <form onSubmit={(event) => void checkIn(event)} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex items-center gap-2"><LogIn className="h-5 w-5 text-primary" /><h2 className="font-semibold text-slate-900">Check in member</h2></div>
        <label className="block text-sm font-medium text-slate-700">Member
          <select required value={memberId} onChange={(event) => { setMemberId(event.target.value); setOverride(false); setReason(""); }} className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5">
            <option value="">Select an active member</option>{eligibleMembers.map((member) => <option key={member.id} value={member.id}>{member.first_name} {member.last_name ?? ""} · {member.member_code}</option>)}
          </select>
        </label>
        {selectedMember && overrideAllowed && <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"><input type="checkbox" checked={override} onChange={(event) => setOverride(event.target.checked)} className="mt-0.5 h-4 w-4 accent-amber-600" /><span><strong>Override expired membership</strong><span className="mt-0.5 block text-xs text-amber-800">Use only after owner approval and record why entry was allowed.</span></span></label>}
        {override && <label className="mt-3 block text-sm font-medium text-slate-700">Required reason<textarea required minLength={3} maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} rows={2} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2" placeholder="Why is this expired member being admitted?" /></label>}
        <button type="submit" disabled={busy || !memberId || (override && (!overrideAllowed || reason.trim().length < 3))} className="mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 disabled:shadow-none"><Check className="h-4 w-4" /> Check in</button>
      </form>

      {isOwner && <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-1 flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" /><h2 className="font-semibold text-slate-900">Expired membership override</h2></div>
        <p className="mb-3 text-xs text-slate-500">Only receptionists with this permission can admit an expired member. Changes are audited.</p>
        {staff.length ? <ul className="divide-y divide-slate-100">{staff.map((person) => <li key={person.tenant_user_id} className="flex items-center justify-between gap-3 py-3"><div className="min-w-0"><p className="truncate text-sm font-medium text-slate-800">{person.full_name}</p><p className="text-xs text-slate-500">{person.branch_name ?? "All branches"}</p></div><button type="button" disabled={busy} onClick={() => void changePermission(person)} aria-pressed={person.permission_enabled} className={`rounded-full px-3 py-1.5 text-xs font-semibold ${person.permission_enabled ? "bg-emerald-100 text-emerald-800" : "bg-slate-100 text-slate-600"}`}>{person.permission_enabled ? "Allowed" : "Not allowed"}</button></li>)}</ul> : <p className="py-3 text-sm text-slate-500">No active receptionists found.</p>}
      </section>}
    </section>

    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 p-4">
        <div><h2 className="font-semibold text-slate-900">Daily attendance</h2><p className="mt-1 text-xs text-slate-500">{visibleRecords.length} records · {visibleRecords.filter((row) => !row.checked_out_at).length} still checked in</p></div>
        <div className="flex flex-wrap gap-2">
          <label className="relative"><CalendarDays className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" /><input aria-label="Attendance date" type="date" value={date} onChange={(event) => setDate(event.target.value)} className="rounded-lg border border-slate-300 py-2 pl-9 pr-2 text-sm" /></label>
          <select aria-label="Branch filter" value={branchId} onChange={(event) => setBranchId(event.target.value)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"><option value="">All accessible branches</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select>
          <label className="relative"><Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" /><input aria-label="Search name or member code" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or member code" className="w-48 rounded-lg border border-slate-300 py-2 pl-9 pr-2 text-sm" /></label>
        </div>
      </div>
      {loading ? <p className="p-6 text-sm text-slate-500">Loading attendance…</p> : visibleRecords.length === 0 ? <div className="p-10 text-center"><Users className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-2 text-sm text-slate-500">No attendance records match these filters.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[800px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Member</th><th className="px-4 py-3">Branch</th><th className="px-4 py-3">Check in</th><th className="px-4 py-3">Check out</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Action</th></tr></thead><tbody className="divide-y divide-slate-100">{visibleRecords.map((record) => { const member = memberMap.get(record.member_id); return <tr key={record.id}><td className="px-4 py-3"><p className="font-medium text-slate-900">{memberName(record.member_id)}</p><p className="text-xs text-slate-500">{member?.member_code ?? ""}</p></td><td className="px-4 py-3 text-slate-600">{branches.find((item) => item.id === record.branch_id)?.name ?? "—"}</td><td className="px-4 py-3"><span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5 text-slate-400" />{time(record.checked_in_at)}</span></td><td className="px-4 py-3 text-slate-600">{time(record.checked_out_at)}{record.override_used && <p className="mt-1 text-xs text-amber-700" title={record.override_reason ?? ""}>Override: {record.override_reason}</p>}</td><td className="px-4 py-3"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${record.checked_out_at ? "bg-slate-100 text-slate-600" : "bg-emerald-50 text-emerald-700"}`}>{record.checked_out_at ? "Checked out" : "Checked in"}</span></td><td className="px-4 py-3 text-right">{!record.checked_out_at && <button disabled={busy} onClick={() => void checkOut(record.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><LogOut className="h-3.5 w-3.5" /> Check out</button>}</td></tr>; })}</tbody></table></div>}
    </section>
  </div>;
}
