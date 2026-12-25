import { useEffect, useState } from "react";
import { CheckCircle2, Dumbbell, Loader2 } from "lucide-react";
import { Link, Navigate, useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/Button";
import { LoadingState } from "@/components/common/LoadingState";
import { useAuth } from "../hooks/useAuth";
import { authService } from "../services/auth.service";

export function CompleteSignupPage() {
  const { user, isLoading } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!user) return;

    const fullName = user.user_metadata.full_name;
    const gymName = user.user_metadata.gym_name;

    if (typeof fullName !== "string" || typeof gymName !== "string") {
      setError("Signup details were missing. Please create your account again.");
      return;
    }

    let isActive = true;
    setIsSubmitting(true);

    authService
      .completeOwnerSignup(fullName, gymName)
      .then(() => {
        if (isActive) navigate("/dashboard", { replace: true });
      })
      .catch((completionError: unknown) => {
        if (isActive) {
          setError(
            completionError instanceof Error
              ? completionError.message
              : "Unable to finish setting up your gym account.",
          );
        }
      })
      .finally(() => {
        if (isActive) setIsSubmitting(false);
      });

    return () => {
      isActive = false;
    };
  }, [navigate, user]);

  if (isLoading) return <LoadingState />;

  if (!user) {
    return <Navigate to="/login" replace state={{ message: "Confirm your email, then sign in to finish account setup." }} />;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm sm:p-8">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Dumbbell className="h-7 w-7" />
        </div>
        {isSubmitting ? (
          <>
            <h1 className="mt-5 text-xl font-bold text-slate-900">Setting up your gym</h1>
            <p className="mt-2 text-sm text-slate-500">Creating your owner profile, gym workspace, and first branch.</p>
            <Loader2 className="mx-auto mt-5 h-5 w-5 animate-spin text-primary" />
          </>
        ) : error ? (
          <>
            <h1 className="mt-5 text-xl font-bold text-slate-900">Setup needs attention</h1>
            <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>
            <Button className="mt-5" onClick={() => window.location.reload()}>Try again</Button>
          </>
        ) : (
          <>
            <CheckCircle2 className="mx-auto mt-5 h-6 w-6 text-emerald-600" />
            <h1 className="mt-3 text-xl font-bold text-slate-900">Account ready</h1>
            <Link className="mt-4 inline-block text-sm font-medium text-primary hover:underline" to="/dashboard">Open dashboard</Link>
          </>
        )}
      </div>
    </div>
  );
}
