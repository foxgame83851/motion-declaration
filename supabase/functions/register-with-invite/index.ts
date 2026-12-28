import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value.trim());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function getSecretKey(): string {
  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (secretKeys) {
    try {
      const parsed = JSON.parse(secretKeys);
      if (parsed.default) return parsed.default;
    } catch {
      // Fall back to the legacy environment variable below.
    }
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  throw new Error("Supabase server secret is not configured");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse(405, { error: "Метод не поддерживается." });
  }

  let reservationToken: string | null = null;
  let createdUserId: string | null = null;
  let admin: ReturnType<typeof createClient> | null = null;

  try {
    const body = await req.json();
    const code = typeof body.code === "string" ? body.code.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!/^[A-Za-z0-9-]{8,64}$/.test(code)) {
      return jsonResponse(400, { error: "Проверьте код приглашения." });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return jsonResponse(400, { error: "Укажите корректную электронную почту." });
    }
    if (password.length < 10 || password.length > 128) {
      return jsonResponse(400, { error: "Пароль должен содержать не менее 10 символов." });
    }

    const projectUrl = Deno.env.get("SUPABASE_URL");
    if (!projectUrl) throw new Error("Supabase URL is not configured");

    admin = createClient(projectUrl, getSecretKey(), {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const forwardedIp = req.headers.get("cf-connecting-ip")
      ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
      ?? "unknown";
    const { data: allowed, error: rateLimitError } = await admin.rpc("consume_registration_attempt", {
      p_ip_hash: await sha256(forwardedIp),
    });
    if (rateLimitError) throw rateLimitError;
    if (allowed !== true) return jsonResponse(429, {
      error: "Слишком много попыток. Подождите 15 минут и попробуйте снова.",
    });

    reservationToken = crypto.randomUUID();
    const codeHash = await sha256(code);
    const { data: reservations, error: reserveError } = await admin
      .schema("private")
      .rpc("reserve_invitation", {
        p_code_hash: codeHash,
        p_reservation_token: reservationToken,
      });

    if (reserveError) throw reserveError;
    const invitation = Array.isArray(reservations) ? reservations[0] : null;
    if (!invitation) {
      return jsonResponse(400, {
        error: "Приглашение недействительно, уже использовано или срок его действия истёк.",
      });
    }

    const { data: userResult, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: invitation.full_name },
      app_metadata: { invitation_verified: true },
    });

    if (createError || !userResult.user) {
      await admin.rpc("release_invitation", {
        p_reservation_token: reservationToken,
      });
      reservationToken = null;
      const message = createError?.message ?? "Не удалось создать учётную запись.";
      if (message.toLowerCase().includes("already")) {
        return jsonResponse(409, { error: "Аккаунт с такой почтой уже существует." });
      }
      return jsonResponse(400, { error: "Не удалось создать аккаунт. Проверьте данные и попробуйте снова." });
    }

    createdUserId = userResult.user.id;

    const { error: profileError } = await admin.from("profiles").upsert({
      id: createdUserId,
      full_name: invitation.full_name,
      role: invitation.account_role,
      authority_id: invitation.authority_id,
      position_title: invitation.position_title,
      municipality: invitation.municipality,
    });

    if (profileError) throw profileError;

    const { data: completed, error: completeError } = await admin
      .schema("private")
      .rpc("complete_invitation", {
        p_reservation_token: reservationToken,
        p_user_id: createdUserId,
      });

    if (completeError || completed !== true) {
      throw completeError ?? new Error("Invitation reservation expired");
    }

    return jsonResponse(200, {
      success: true,
      message: "Учётная запись создана. Теперь можно войти.",
    });
  } catch (error) {
    if (admin && reservationToken) {
      await admin.rpc("release_invitation", {
        p_reservation_token: reservationToken,
      });
    }
    if (admin && createdUserId) {
      await admin.auth.admin.deleteUser(createdUserId);
    }
    console.error("register-with-invite failed:", error);
    return jsonResponse(500, {
      error: "Не удалось завершить регистрацию. Попробуйте позже.",
    });
  }
});
