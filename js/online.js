// EnferTest 3º · simulacro diario online
// Para activar el ranking compartido, pega aquí los datos de tu proyecto de Supabase
// (Project Settings → API). La clave "anon public" es pública, no pasa nada por dejarla aquí.
window.ONLINE = {
  url: 'https://okqnfnwnvtzjxllfwjrs.supabase.co',   // p. ej. 'https://abcdxyz.supabase.co'
  key: 'sb_publishable_0H78nVfkPBHWcN1sTAd4fQ__Xe7OYTf'    // clave publishable (pública)
};

// Clave pública para las notificaciones (la privada está solo en Supabase, como secreto VAPID_PRIVATE)
window.VAPID_PUBLIC = 'BGQuszMyXLY0qVgeM0LtBBjvunwkJmSicrgI6dGe8qhY5Fis8CrBL13yIg-KArSdwT1ZHylgmFUlsIbd1vfBNW8';

window.DIARIO = {
  preguntas: 20,          // preguntas del simulacro diario
  limite: 20 * 60,        // segundos máximos
  zona: 'Europe/Madrid'   // el día cambia a las 00:00 de España
};

// Capa de datos: Supabase si está configurado; si no, modo de prueba guardado en este dispositivo
window.Ranking = (() => {
  const cfg = window.ONLINE;
  const online = !!(cfg.url && cfg.key);
  const LOCAL = 'enfertest3-ranking-local';
  // Las claves nuevas (sb_publishable_) van solo en apikey; las antiguas (JWT) también como Bearer
  const headers = () => ({ apikey: cfg.key, ...(cfg.key.startsWith('sb_') ? {} : { Authorization: `Bearer ${cfg.key}` }), 'Content-Type': 'application/json' });

  // Misma fórmula que la columna "puntos" de supabase.sql
  const puntos = (aciertos, fallos, tiempo) => {
    const n = DIARIO.preguntas;
    const neto = Math.max(0, aciertos - fallos / 3);
    const rapidez = Math.max(0, 1 - tiempo / DIARIO.limite);
    return Math.round(1000 * (neto / n) * (1 + 0.5 * rapidez));
  };

  const localAll = () => { try { return JSON.parse(localStorage.getItem(LOCAL)) || []; } catch { return []; } };

  async function enviar(r) {
    if (!online) {
      const all = localAll();
      if (all.some(x => x.dia === r.dia && x.asig === r.asig && x.device === r.device)) throw new Error('ya');
      all.push({ ...r, puntos: puntos(r.aciertos, r.fallos, r.tiempo_s) });
      localStorage.setItem(LOCAL, JSON.stringify(all));
      return;
    }
    const res = await fetch(`${cfg.url}/rest/v1/resultados`, { method: 'POST', headers: { ...headers(), Prefer: 'return=minimal' }, body: JSON.stringify(r) });
    if (res.status === 409) throw new Error('ya');
    if (!res.ok) throw new Error('red');
  }

  // Resultados de una asignatura entre dos fechas (YYYY-MM-DD, ambas incluidas)
  async function leer(asig, desde, hasta) {
    if (!online) return localAll().filter(x => x.asig === asig && x.dia >= desde && x.dia <= hasta);
    const q = `asig=eq.${encodeURIComponent(asig)}&dia=gte.${desde}&dia=lte.${hasta}&select=nombre,dia,aciertos,fallos,tiempo_s,puntos&order=puntos.desc,tiempo_s.asc&limit=5000`;
    const res = await fetch(`${cfg.url}/rest/v1/resultados?${q}`, { headers: headers() });
    if (!res.ok) throw new Error('red');
    return res.json();
  }

  // Reportes de preguntas dudosas (tabla "reportes" en Supabase; solo se pueden enviar, no leer)
  async function reportar(r) {
    if (!online) return false;
    try {
      const res = await fetch(`${cfg.url}/rest/v1/reportes`, { method: 'POST', headers: { ...headers(), Prefer: 'return=minimal' }, body: JSON.stringify(r) });
      return res.ok || res.status === 409; // 409 = ya lo habías reportado
    } catch { return false; }
  }

  // Notificaciones diarias (tabla "suscripciones" + función "recordatorio"; ver notificaciones.sql)
  async function rpc(fn, args) {
    const res = await fetch(`${cfg.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: headers(), body: JSON.stringify(args) });
    if (!res.ok) throw new Error('red ' + res.status);
  }
  const suscribir = (sub, hora) => { const j = sub.toJSON(); return rpc('suscribir_push', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_hora: hora }); };
  const quitarSuscripcion = endpoint => rpc('quitar_push', { p_endpoint: endpoint });
  async function pruebaPush(endpoint) {
    const res = await fetch(`${cfg.url}/functions/v1/recordatorio`, { method: 'POST', headers: { apikey: cfg.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ test: endpoint }) });
    let j = {};
    try { j = await res.json(); } catch { /* sin JSON */ }
    if (!res.ok) throw new Error(`Error ${res.status}: ${j.error || j.msg || j.message || j.code || 'sin detalle'}`);
    return j;
  }

  return { online, puntos, enviar, leer, reportar, suscribir, quitarSuscripcion, pruebaPush };
})();
