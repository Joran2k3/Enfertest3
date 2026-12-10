// EnferTest 3º · envío de recordatorios diarios (Supabase Edge Function "recordatorio")
// Se llama cada hora desde pg_cron (ver notificaciones.sql). Envía la notificación a quien
// eligió esa hora (hora de España) y todavía no la ha recibido hoy. Llamarla de más no hace daño.
// Secreto necesario en Supabase → Edge Functions → Secrets: VAPID_PRIVATE
import { createClient } from "npm:@supabase/supabase-js@2";


// Web Push sin dependencias (WebCrypto): VAPID (RFC 8292) + cifrado aes128gcm (RFC 8291)
const te = new TextEncoder();
const b64u = (buf: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - s.length % 4) % 4)), (c) => c.charCodeAt(0));
const concat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bits: number) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, bits));
}
async function vapidHeader(endpoint: string, subject: string, pubB64: string, privB64: string) {
  const pub = deb64u(pubB64);
  const jwk = { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: privB64, ext: true };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const enc = (o: unknown) => b64u(te.encode(JSON.stringify(o)));
  const unsigned = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: subject })}`;
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(unsigned));
  return `vapid t=${unsigned}.${b64u(sig)}, k=${pubB64}`;
}
async function cifrar(p256dhB64: string, authB64: string, payload: string) {
  const ua = deb64u(p256dhB64), auth = deb64u(authB64);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(auth, secret, concat(te.encode("WebPush: info\0"), ua, asPub), 256);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te.encode("Content-Encoding: aes128gcm\0"), 128);
  const nonce = await hkdf(salt, ikm, te.encode("Content-Encoding: nonce\0"), 96);
  const k = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, k, concat(te.encode(payload), new Uint8Array([2]))));
  return concat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([65]), asPub, ct);
}
async function enviarPush(sub: { endpoint: string; p256dh: string; auth: string }, payload: string, { subject, pub, priv, ttl = 3600 }: { subject: string; pub: string; priv: string; ttl?: number }) {
  const body = await cifrar(sub.p256dh, sub.auth, payload);
  const res = await fetch(sub.endpoint, {
    method: "POST", body, signal: AbortSignal.timeout(10000),
    headers: { Authorization: await vapidHeader(sub.endpoint, subject, pub, priv), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: String(ttl), Urgency: "normal" },
  });
  return { status: res.status, texto: res.ok ? "" : (await res.text()).slice(0, 200) };
}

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
      const r = await enviarPush(s, JSON.stringify(msg), { subject: WEB, pub: VAPID_PUBLIC, priv: Deno.env.get("VAPID_PRIVATE")! });
      if (r.status >= 200 && r.status < 300) {
        enviadas++;
        if (!body.test) await sb.from("suscripciones").update({ ultimo_envio: dia }).eq("endpoint", s.endpoint);
      } else if (r.status === 404 || r.status === 410) {
        await sb.from("suscripciones").delete().eq("endpoint", s.endpoint); borradas++;
      } else {
        errores++; detalle.push(`${r.status} ${r.texto}`); console.error(r.status, r.texto);
      }
    } catch (e) {
      errores++; detalle.push(String(e).slice(0, 200)); console.error(e);
    }
  }
  return responder({ dia, hora, enviadas, borradas, errores, detalle });
}
