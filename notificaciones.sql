-- EnferTest 3º · notificaciones diarias (Web Push)
-- Pégalo entero en Supabase → SQL Editor → Run. Se puede ejecutar más de una vez.

-- 1) Suscripciones: nadie las puede leer desde la web; solo se guardan o se quitan.
create table if not exists public.suscripciones (
  endpoint     text primary key check (char_length(endpoint) between 20 and 1000),
  p256dh       text not null check (char_length(p256dh) between 20 and 200),
  auth         text not null check (char_length(auth) between 10 and 100),
  hora         smallint not null check (hora between 0 and 23),
  ultimo_envio date,
  created_at   timestamptz not null default now()
);
alter table public.suscripciones enable row level security;
revoke all on public.suscripciones from anon, authenticated;
-- La función de envío usa el rol service_role (en proyectos nuevos no tiene permisos por defecto)
grant select, insert, update, delete on public.suscripciones to service_role;

create or replace function public.suscribir_push(p_endpoint text, p_p256dh text, p_auth text, p_hora int)
returns void language sql security definer set search_path = public as $$
  insert into public.suscripciones (endpoint, p256dh, auth, hora)
  values (p_endpoint, p_p256dh, p_auth, p_hora)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, hora = excluded.hora;
$$;
create or replace function public.quitar_push(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.suscripciones where endpoint = p_endpoint;
$$;
revoke all on function public.suscribir_push(text, text, text, int) from public;
revoke all on function public.quitar_push(text) from public;
grant execute on function public.suscribir_push(text, text, text, int) to anon;
grant execute on function public.quitar_push(text) to anon;

-- 2) Llamar a la función "recordatorio" al principio de cada hora.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('enfertest-recordatorio') where exists (select 1 from cron.job where jobname = 'enfertest-recordatorio');
select cron.schedule('enfertest-recordatorio', '0 * * * *', $$
  select net.http_post(
    url := 'https://okqnfnwnvtzjxllfwjrs.supabase.co/functions/v1/recordatorio',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := '{}'::jsonb
  );
$$);
