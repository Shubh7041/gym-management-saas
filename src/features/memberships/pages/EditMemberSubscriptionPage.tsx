import { ArrowLeft, LockKeyhole } from "lucide-react";
import { Link, useParams } from "react-router-dom";

export default function EditMemberSubscriptionPage() {
  const { id } = useParams<{ id: string }>();

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Link
        to={id ? `/dashboard/subscriptions/${id}` : "/dashboard/subscriptions"}
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to subscription
      </Link>

      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
          <LockKeyhole className="h-5 w-5" />
        </div>
        <h1 className="mt-4 text-xl font-bold text-slate-900">Subscription details are locked</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          A subscription’s plan, dates, and amount are recorded when its payment is
          confirmed. To add another paid period, start a renewal from the subscription
          details page. Refunded payments are handled through the Payments page.
        </p>
      </section>
    </div>
  );
}
