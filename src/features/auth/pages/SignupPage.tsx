import { Dumbbell, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";

import { SignupForm } from "../components/SignupForm";

export function SignupPage() {
  return (
    <div className="min-h-screen bg-slate-50">
      <div className="flex min-h-screen items-center justify-center px-4 py-8 sm:px-6">
        <div className="w-full max-w-md">
          <div className="mb-7 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary shadow-sm">
              <Dumbbell className="h-7 w-7" />
            </div>
            <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
              Gym Management
            </h1>
            <p className="mt-2 text-sm text-slate-500">
              Create your gym workspace and owner account
            </p>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-8">
            <div className="mb-6">
              <h2 className="text-xl font-bold tracking-tight text-slate-900">
                Create an account
              </h2>
              <p className="mt-1.5 text-sm text-slate-500">
                Your first branch will be created with your gym workspace.
              </p>
            </div>
            <SignupForm />
            <p className="mt-5 text-center text-sm text-slate-500">
              Already have an account?{" "}
              <Link to="/login" className="font-medium text-primary hover:underline">
                Sign in
              </Link>
            </p>
          </div>

          <div className="mt-5 flex items-center justify-center gap-2 text-xs text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Your account is protected by Supabase Auth</span>
          </div>
        </div>
      </div>
    </div>
  );
}
