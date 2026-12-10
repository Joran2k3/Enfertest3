# Notificaciones diarias (Web Push)

La app guarda en Supabase la suscripción de cada móvil (tabla `suscripciones`, nadie puede leerla desde la web).
Cada hora, `pg_cron` llama a la Edge Function `recordatorio`, que envía el aviso a quien eligió esa hora.

Puesta en marcha (una sola vez):
1. **Edge Functions → Secrets**: añade `VAPID_PRIVATE` con la clave privada (no está en el repositorio).
2. **Edge Functions → Deploy a new function → Via Editor**: nombre `recordatorio`, pega `supabase/functions/recordatorio/index.ts`, Deploy.
   En los ajustes de la función, desactiva **Verify JWT** (la función no envía nada dos veces el mismo día, así que no hace falta protegerla).
3. **SQL Editor**: pega `notificaciones.sql` y pulsa Run.

En iPhone/iPad solo funciona con la app añadida a la pantalla de inicio (iOS 16.4 o posterior).
