import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  // This endpoint still verifies the caller's JWT and database permissions.
  // CORS is not the authorization boundary; a wildcard avoids APP_URL/origin mismatches.
  "Access-Control-Allow-Origin": "*",
};

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return Response.json({ error: "Method not allowed." }, { status: 405, headers: corsHeaders });

  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return Response.json({ error: "Sign in to invite staff." }, { status: 401, headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const legacyServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  let secretKey = legacyServiceRoleKey;
  if (!secretKey) {
    const secretKeysJson = Deno.env.get("SUPABASE_SECRET_KEYS");
    if (secretKeysJson) {
      try {
        const secretKeys = JSON.parse(secretKeysJson) as Record<string, string>;
        secretKey = secretKeys.default ?? null;
      } catch {
        secretKey = null;
      }
    }
  }
  const appUrl = Deno.env.get("APP_URL");
  if (!supabaseUrl || !anonKey || !secretKey || !appUrl) return Response.json({ error: "Staff invitation service is not configured." }, { status: 500, headers: corsHeaders });

  try {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return Response.json({ error: "Your session is invalid. Sign in again." }, { status: 401, headers: corsHeaders });

    const body = await request.json();
    const { data: invitation, error: invitationError } = await userClient.rpc("create_staff_invitation", {
      p_tenant_id: body.tenant_id,
      p_email: body.email,
      p_full_name: body.full_name,
      p_phone: body.phone || null,
      p_role_name: body.role_name,
      p_branch_ids: body.branch_ids,
      p_employee_code: body.employee_code,
      p_address: body.address || null,
      p_joined_on: body.joined_on || null,
    });
    if (invitationError) return Response.json({ error: invitationError.message }, { status: 400, headers: corsHeaders });
    const row = invitation?.[0];
    if (!row?.invite_token) return Response.json({ error: "The staff invitation could not be created." }, { status: 500, headers: corsHeaders });

    const adminClient = createClient(supabaseUrl, secretKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const redirectTo = `${appUrl.replace(/\/$/, "")}/complete-staff-invite?token=${encodeURIComponent(row.invite_token)}`;
    const { error: inviteError } = await adminClient.auth.admin.inviteUserByEmail(String(body.email).trim().toLowerCase(), { redirectTo });
    if (inviteError) {
      await userClient.rpc("cancel_staff_invitation", { p_invitation_id: row.invitation_id });
      return Response.json({ error: inviteError.message }, { status: 400, headers: corsHeaders });
    }
    return Response.json({ invited: true }, { headers: corsHeaders });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to send staff invitation.";
    return Response.json({ error: message }, { status: 500, headers: corsHeaders });
  }
});
