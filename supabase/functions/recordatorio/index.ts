// EnferTest 3º · envío de recordatorios diarios (Supabase Edge Function "recordatorio")
// Se llama cada hora desde pg_cron (ver notificaciones.sql). Envía la notificación a quien
// eligió esa hora (hora de España) y todavía no la ha recibido hoy. Llamarla de más no hace daño.
// Secreto necesario en Supabase → Edge Functions → Secrets: VAPID_PRIVATE
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

const VAPID_PUBLIC = "BGQuszMyXLY0qVgeM0LtBBjvunwkJmSicrgI6dGe8qhY5Fis8CrBL13yIg-KArSdwT1ZHylgmFUlsIbd1vfBNW8";
const WEB = "https://joran2k3.github.io/Enfertest3/";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

const EXAMENES = [
  ["Obstetricia y Ginecología", "2027-01-08T10:00:00+01:00"],
  ["Gestión Sanitaria", "2027-01-13T10:00:00+01:00"],
  ["Ética", "2027-01-15T10:00:00+01:00"],
  ["Psiquiatría", "2027-01-20T16:00:00+01:00"],
  ["Enfermería Clínica III", "2027-01-22T16:00:00+01:00"],
];
const FRASES = [
  "10 minutos hoy valen más que 3 horas el día antes.",
  "Tus tarjetas de Anki te esperan. ¡No pierdas la racha!",
  "Haz el reto diario y mira dónde quedas en el ranking.",
  "Un test rápido y a descansar. Constancia > intensidad.",
  "Repasa tus fallos: ahí están los puntos más fáciles de ganar.",
];

function ahoraMadrid() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour) };
}

function mensaje() {
  const ahora = Date.now();
  const prox = EXAMENES.map(([n, f]) => [n, new Date(f).getTime()] as const).find(([, t]) => t > ahora);
  const frase = FRASES[Math.floor(Math.random() * FRASES.length)];
  if (!prox) return { title: "📚 EnferTest", body: frase, url: WEB };
  const dias = Math.ceil((prox[1] - ahora) / 86400000);
  const cuando = dias <= 1 ? "¡mañana es el examen!" : `faltan ${dias} días`;
  return { title: `📚 ${prox[0]}: ${cuando}`, body: frase, url: WEB };
}

const responder = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    return await enviar(req);
  } catch (e) {
    console.error("fallo general", e);
    return responder({ error: String(e) }, 500);
  }
});

async function enviar(req: Request) {
  if (!Deno.env.get("VAPID_PRIVATE")) return responder({ error: "Falta el secreto VAPID_PRIVATE" }, 500);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  webpush.setVapidDetails(WEB, VAPID_PUBLIC, Deno.env.get("VAPID_PRIVATE")!);
  const { dia, hora } = ahoraMadrid();

  let body: { test?: string } = {};
  try { body = await req.json(); } catch { /* sin cuerpo: envío programado */ }

  let subs, error;
  if (body.test) { // botón "Enviar una de prueba" de la app
    ({ data: subs, error } = await sb.from("suscripciones").select("*").eq("endpoint", body.test));
  } else {
    ({ data: subs, error } = await sb.from("suscripciones").select("*").eq("hora", hora)
      .or(`ultimo_envio.is.null,ultimo_envio.lt.${dia}`).limit(1000));
  }
  if (error) return responder({ error: "Base de datos: " + error.message }, 500);
  if (body.test && !subs?.length) return responder({ error: "Este móvil no está en la tabla suscripciones" }, 404);

  let enviadas = 0, borradas = 0, errores = 0;
  const detalle: string[] = [];
  for (const s of subs ?? []) {
    const msg = body.test ? { title: "🔔 ¡Funciona!", body: "Así te llegará el recordatorio cada día.", url: WEB } : mensaje();
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(msg), { TTL: 3600 });
      enviadas++;
      if (!body.test) await sb.from("suscripciones").update({ ultimo_envio: dia }).eq("endpoint", s.endpoint);
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) { await sb.from("suscripciones").delete().eq("endpoint", s.endpoint); borradas++; }
      else {
        errores++;
        const txt = `${code ?? ""} ${(e as { body?: string }).body ?? String(e)}`.slice(0, 300);
        detalle.push(txt); console.error(txt);
      }
    }
  }
  return responder({ dia, hora, enviadas, borradas, errores, detalle });
}
