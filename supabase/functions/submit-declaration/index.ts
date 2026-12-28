import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, apikey",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function serverKey() {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed.default) return parsed.default;
    } catch { /* use legacy key if present */ }
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  throw new Error("Server key is not configured");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply(405, { error: "Метод не поддерживается." });

  try {
    const body = await req.json();
    // Honeypot: bots often fill hidden fields. Return a neutral success without storing anything.
    if (typeof body.website === "string" && body.website.trim()) {
      return reply(200, { success: true });
    }

    const declarantName = typeof body.declarant_name === "string" ? body.declarant_name.trim() : "";
    const positionTitle = typeof body.position_title === "string" ? body.position_title.trim() : "";
    const authorityId = typeof body.authority_id === "string" ? body.authority_id : null;
    const municipality = typeof body.municipality === "string" ? body.municipality.trim() : "";
    const reportingYear = Number(body.reporting_year);
    const content = body.content && typeof body.content === "object" && !Array.isArray(body.content) ? body.content : null;

    if (declarantName.length < 3 || declarantName.length > 180) return reply(400, { error: "Укажите ФИО (от 3 до 180 символов)." });
    if (positionTitle.length < 3 || positionTitle.length > 220) return reply(400, { error: "Укажите должность." });
    if (!Number.isInteger(reportingYear) || reportingYear < 2000 || reportingYear > 2100) return reply(400, { error: "Проверьте отчётный год." });
    if (!content || JSON.stringify(content).length > 150000) return reply(400, { error: "Проверьте сведения декларации." });
    if (authorityId && !/^[0-9a-f-]{36}$/i.test(authorityId)) return reply(400, { error: "Проверьте выбранный орган власти." });

    const url = Deno.env.get("SUPABASE_URL");
    if (!url) throw new Error("Supabase URL is not configured");
    const admin = createClient(url, serverKey(), { auth: { autoRefreshToken: false, persistSession: false } });

    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    const { data: allowed, error: limitError } = await admin.rpc("consume_declaration_submission_attempt", {
      p_ip_hash: await sha256(ip),
    });
    if (limitError) throw limitError;
    if (allowed !== true) return reply(429, { error: "Слишком много отправок. Подождите 15 минут." });

    let authorityName = "";
    if (authorityId) {
      const { data: authority, error } = await admin.from("authorities")
        .select("id, name, municipality").eq("id", authorityId).eq("is_active", true).maybeSingle();
      if (error) throw error;
      if (!authority) return reply(400, { error: "Выбранный орган власти недоступен." });
      authorityName = authority.name;
    }

    const { error: insertError } = await admin.from("declarations").insert({
      user_id: null,
      declarant_name: declarantName,
      authority_id: authorityId,
      authority_name: authorityName,
      position_title: positionTitle,
      municipality: municipality || null,
      reporting_year: reportingYear,
      status: "submitted",
      content,
      submitted_at: new Date().toISOString(),
    });
    if (insertError) throw insertError;

    return reply(200, { success: true, message: "Декларация отправлена на проверку." });
  } catch (error) {
    console.error("submit-declaration failed:", error);
    return reply(500, { error: "Не удалось отправить декларацию. Попробуйте позже." });
  }
});
