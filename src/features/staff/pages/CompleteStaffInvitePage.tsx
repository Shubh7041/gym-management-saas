import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AlertCircle, CheckCircle2, LoaderCircle } from "lucide-react";
import { staffService } from "../services/staff.service";

export default function CompleteStaffInvitePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [working, setWorking] = useState(true);

  useEffect(() => {
    let active = true;
    const token = params.get("token");
    if (!token) { setError("This invitation link is missing its invitation token."); setWorking(false); return; }
    void staffService.acceptInvitation(token).then(() => {
      if (active) navigate("/dashboard", { replace: true });
    }).catch((acceptError: unknown) => {
      if (active) setError(acceptError instanceof Error ? acceptError.message : "Unable to accept this invitation.");
    }).finally(() => { if (active) setWorking(false); });
    return () => { active = false; };
  }, [navigate, params]);

  return <main className="flex min-h-screen items-center justify-center bg-slate-50 p-4"><section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm">{working ? <><LoaderCircle className="mx-auto h-8 w-8 animate-spin text-slate-600" /><h1 className="mt-4 text-lg font-semibold text-slate-900">Activating staff account</h1><p className="mt-2 text-sm text-slate-500">Linking your confirmed Auth account to the gym.</p></> : error ? <><AlertCircle className="mx-auto h-8 w-8 text-red-600" /><h1 className="mt-4 text-lg font-semibold text-slate-900">Invitation could not be accepted</h1><p role="alert" className="mt-2 text-sm text-red-700">{error}</p></> : <><CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" /><h1 className="mt-4 text-lg font-semibold text-slate-900">Invitation accepted</h1></>}</section></main>;
}
