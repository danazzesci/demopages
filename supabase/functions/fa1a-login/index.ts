import { createClient } from "jsr:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://fa1a.danschaupner.com",
  "https://danschaupner.com",
  "https://www.danschaupner.com",
  "http://localhost:8000",
]);
const genericFailure = { error: "Username or password is incorrect, or administrator access is unavailable." };

function headers(origin: string | null) {
  const result = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "vary": "Origin",
  });
  if (origin && allowedOrigins.has(origin)) {
    result.set("access-control-allow-origin", origin);
    result.set("access-control-allow-methods", "POST, OPTIONS");
    result.set("access-control-allow-headers", "apikey, content-type");
    result.set("access-control-max-age", "600");
  }
  return result;
}

function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), { status, headers: headers(origin) });
}

Deno.serve(async (request) => {
  const origin = request.headers.get("origin");
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: headers(origin) });
  if (request.method !== "POST" || !origin || !allowedOrigins.has(origin)) return json(genericFailure, 404, origin);

  let username = "";
  let password = "";
  try {
    const body = await request.json();
    username = typeof body?.username === "string" ? body.username.trim().toLowerCase() : "";
    password = typeof body?.password === "string" ? body.password : "";
  } catch {
    return json(genericFailure, 401, origin);
  }

  if (!/^[a-z0-9][a-z0-9._-]{19,63}$/.test(username) || password.length < 1 || password.length > 256) {
    return json(genericFailure, 401, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publishableKey = request.headers.get("apikey");
  if (!supabaseUrl || !serviceKey || !publishableKey) return json({ error: "Administrative sign-in is temporarily unavailable." }, 503, origin);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const { data: login, error: loginError } = await admin
      .from("fa1a_admin_logins")
      .select("user_id")
      .eq("username_key", username)
      .maybeSingle();

    let email = "fa1a-invalid-login@invalid.example";
    if (!loginError && login?.user_id) {
      const [roleResult, accessResult, securityResult, quarantineResult, userResult] = await Promise.all([
        admin.from("member_roles").select("role").eq("user_id", login.user_id).maybeSingle(),
        admin.from("member_access").select("active").eq("user_id", login.user_id).maybeSingle(),
        admin.from("member_security_control").select("admin_locked").eq("singleton", true).maybeSingle(),
        admin.from("member_quarantine").select("user_id").eq("user_id", login.user_id).maybeSingle(),
        admin.auth.admin.getUserById(login.user_id),
      ]);

      const permitted = roleResult.data?.role === "superadmin" &&
        accessResult.data?.active === true &&
        securityResult.data?.admin_locked === false &&
        !quarantineResult.data?.user_id &&
        !userResult.error &&
        !!userResult.data.user?.email &&
        !!userResult.data.user?.email_confirmed_at;
      if (permitted) email = userResult.data.user.email!;
    }

    // Always perform one Auth password request and return the same failure shape so the
    // endpoint does not disclose whether a username is registered.
    const authResponse = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: publishableKey, "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    if (!authResponse.ok) return json(genericFailure, 401, origin);
    const session = await authResponse.json();
    if (!session?.access_token || !session?.refresh_token) return json(genericFailure, 401, origin);

    return json({ access_token: session.access_token, refresh_token: session.refresh_token }, 200, origin);
  } catch {
    return json(genericFailure, 401, origin);
  }
});
