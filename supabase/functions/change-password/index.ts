// MOQUIZ: Passwort ändern.
// Konten haben keine E-Mail-Adresse, Passwörter lassen sich also nicht zurücksetzen. Darum prüft der
// Server das aktuelle Passwort, bevor er das neue speichert. Ablauf:
//   1. Konto aus dem mitgeschickten Zugangstoken bestimmen
//   2. Aktuelles Passwort mit einer Anmeldung prüfen (diese Prüf-Sitzung wird gleich wieder beendet)
//   3. Neues Passwort mit denselben Regeln wie beim Erstellen speichern (6 bis 72 Zeichen)
// Die Person bleibt auf ihren Geräten angemeldet.
import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const opts = { auth: { persistSession: false, autoRefreshToken: false } };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Nur POST erlaubt." }, 405);
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  let body: { current?: string; password?: string };
  try { body = await req.json(); } catch { return json({ error: "Ungültige Anfrage." }, 400); }
  const current = String(body.current ?? ""), next = String(body.password ?? "");
  if (!current) return json({ error: "Bitte das aktuelle Passwort eingeben.", field: "current" }, 400);
  if (next.length < 6 || next.length > 72) return json({ error: "Das neue Passwort muss 6 bis 72 Zeichen lang sein.", field: "new" }, 400);

  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, opts);
  const { data: who, error: whoErr } = await admin.auth.getUser(jwt);
  if (whoErr || !who?.user?.email) return json({ error: "Bitte melde dich nochmals an." }, 401);

  /* Prüf-Anmeldung mit dem öffentlichen Schlüssel (alter Anon-Key oder der Publishable Key, den der Browser mitschickt) */
  const pub = Deno.env.get("SUPABASE_ANON_KEY") || req.headers.get("apikey") || "";
  const check = createClient(url, pub, opts);
  const { data: signed, error: signErr } = await check.auth.signInWithPassword({ email: who.user.email, password: current });
  if (signErr || signed?.user?.id !== who.user.id) {
    const limited = /rate|too many/i.test(signErr?.message ?? "");
    return json({ error: limited ? "Zu viele Versuche. Bitte kurz warten." : "Das aktuelle Passwort stimmt nicht.", field: "current" }, limited ? 429 : 400);
  }
  if (signed.session?.access_token) await admin.auth.admin.signOut(signed.session.access_token, "local").catch(() => {});

  const { error: upErr } = await admin.auth.admin.updateUserById(who.user.id, { password: next });
  if (upErr) return json({ error: /weak|password/i.test(upErr.message) ? "Das neue Passwort ist zu einfach." : upErr.message, field: /weak|password/i.test(upErr.message) ? "new" : undefined }, 400);
  return json({ ok: true });
});
