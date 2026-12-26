import { createBrowserRouter, Navigate } from "react-router-dom";

import { ProtectedRoute } from "@/features/auth/components/ProtectedRoute";
import { LoginPage } from "@/features/auth/pages/LoginPage";
import { SignupPage } from "@/features/auth/pages/SignupPage";
import { CompleteSignupPage } from "@/features/auth/pages/CompleteSignupPage";
import { DashboardPage } from "@/pages/DashboardPage";
import DashboardLayout from "@/layouts/DashboardLayout";
import MembersPage from "@/features/members/pages/MembersPage";
import AddMemberPage from "@/features/members/pages/AddMemberPage";
import MemberDetailsPage from "@/features/members/pages/MemberDetailsPage";
import EditMemberPage from "@/features/members/pages/EditMemberPage";
import AddMembershipPlanPage from "@/features/memberships/pages/AddMembershipPlanPage";
import MembershipPlansPage from "@/features/memberships/pages/MembershipPlansPage";
import EditMembershipPlanPage from "@/features/memberships/pages/EditMembershipPlanPage";
import MembershipPlanDetailsPage from "@/features/memberships/pages/MembershipPlanDetailsPage";
import AddMemberSubscriptionPage from "@/features/memberships/pages/AddMemberSubscriptionPage";
import { PublicRoute } from "@/features/auth/components/PublicRoute";
import MemberSubscriptionsPage from "@/features/memberships/pages/MemberSubscriptionsPage";
import MemberSubscriptionDetailsPage from "@/features/memberships/pages/MemberSubscriptionDetailsPage";
import EditMemberSubscriptionPage from "@/features/memberships/pages/EditMemberSubscriptionPage";
import RenewMemberSubscriptionPage from "@/features/memberships/pages/RenewMemberSubscriptionPage";
import PaymentsPage from "@/features/payments/pages/PaymentsPage";
import PaymentDetailsPage from "@/features/payments/pages/PaymentDetailsPage";
import AttendancePage from "@/features/attendance/pages/AttendancePage";
import StaffPage from "@/features/staff/pages/StaffPage";
import CompleteStaffInvitePage from "@/features/staff/pages/CompleteStaffInvitePage";

export const router = createBrowserRouter([
  {
    path: "/signup",
    element: <SignupPage />,
  },
  {
    path: "/complete-signup",
    element: <CompleteSignupPage />,
  },
  {
    element: <PublicRoute />,
    children: [
      {
        path: "/login",
        element: <LoginPage />,
      },
    ],
  },

  {
    element: <ProtectedRoute />,
    children: [
      {
        path: "/complete-staff-invite",
        element: <CompleteStaffInvitePage />,
      },
      {
        path: "/dashboard",
        element: <DashboardLayout />,
        children: [
          {
            index: true,
            element: <DashboardPage />,
          },
          {
            path: "members",
            element: <MembersPage />,
          },
          {
            path: "staff",
            element: <StaffPage />,
          },
          {
            path: "members/new",
            element: <AddMemberPage />,
          },
          {
            path: "members/:id",
            element: <MemberDetailsPage />,
          },
          {
            path: "members/:id/edit",
            element: <EditMemberPage />,
          },
          {
            path: "membership-plans/new",
            element: <AddMembershipPlanPage />,
          },
          {
            path: "membership-plans",
            element: <MembershipPlansPage />,
          },
          {
            path: "membership-plans/:id/edit",
            element: <EditMembershipPlanPage />,
          },
          {
            path: "membership-plans/:id",
            element: <MembershipPlanDetailsPage />,
          },
          {
            path: "subscriptions",
            element: <MemberSubscriptionsPage />,
          },
          {
            path: "subscriptions/:id",
            element: <MemberSubscriptionDetailsPage />,
          },
          {
            path: "subscriptions/:id/edit",
            element: <EditMemberSubscriptionPage />,
          },
          {
            path: "subscriptions/new",
            element: <AddMemberSubscriptionPage />,
          },
          // {
          //   path: "subscriptions/:id/renew",
          //   element: <MemberSubscriptionsPage />,
          // },
          {
            path: "subscriptions/:id/renew",
            element: <RenewMemberSubscriptionPage />,
          },
          {
            path: "payments",
            element: <PaymentsPage />,
          },
          {
            path: "payments/:id",
            element: <PaymentDetailsPage />,
          },
          {
            path: "attendance",
            element: <AttendancePage />,
          },
        ],
      },
    ],
  },
  {
    path: "*",
    element: <Navigate to="/login" replace />,
  },
  // {
  //   path: "*",
  //   element: <LoginPage />,
  // },
]);
