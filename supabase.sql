-- EnferTest 3º · tabla del simulacro diario
-- Pégalo entero en Supabase → SQL Editor → New query → Run

create table if not exists public.resultados (
  id         bigint generated always as identity primary key,
  dia        date not null default ((now() at time zone 'Europe/Madrid')::date),
  asig       text not null check (asig in ('psiquiatria','etica','obstetricia','clinica_iii','gestion')),
  nombre     text not null check (char_length(btrim(nombre)) between 2 and 20),
  device     text not null check (char_length(device) between 8 and 64),
  aciertos   int  not null check (aciertos between 0 and 20),
  fallos     int  not null check (fallos between 0 and 20 and aciertos + fallos <= 20),
  tiempo_s   int  not null check (tiempo_s between 10 and 1200),
  -- misma fórmula que js/online.js: precisión (con 3 fallos = −1 acierto) + hasta un 50 % extra por rapidez
  puntos     int generated always as (
    round(1000 * (greatest(0, aciertos - fallos / 3.0) / 20.0) * (1 + 0.5 * greatest(0, 1 - tiempo_s / 1200.0)))::int
  ) stored,
  -- huella de la IP (cifrada, no se guarda la IP tal cual); la pone el servidor, no la app
  ip_hash    text default md5(coalesce(btrim(split_part(current_setting('request.headers', true)::json->>'x-forwarded-for', ',', 1)), '')),
  created_at timestamptz not null default now()
);

-- 1 intento por día y asignatura, por dispositivo y por nombre.
-- El bloqueo por nombre vale desde cualquier IP o móvil, así que también cubre "misma IP + mismo nombre".
-- No se bloquea por IP sola porque en la wifi de la facultad mucha gente comparte IP.
create unique index if not exists resultados_1_por_dispositivo on public.resultados (dia, asig, device);
create unique index if not exists resultados_1_por_nombre on public.resultados (dia, asig, lower(btrim(nombre)));
create index if not exists resultados_asig_dia on public.resultados (asig, dia);

alter table public.resultados enable row level security;
grant usage on schema public to anon;

-- Cualquiera puede ver el ranking, pero no el identificador del dispositivo
drop policy if exists "ver ranking" on public.resultados;
create policy "ver ranking" on public.resultados for select to anon using (true);
revoke select on public.resultados from anon;
grant select (nombre, dia, asig, aciertos, fallos, tiempo_s, puntos, created_at) on public.resultados to anon;

-- Solo se puede añadir el resultado de hoy (hora de España). Sin editar ni borrar.
drop policy if exists "enviar resultado de hoy" on public.resultados;
create policy "enviar resultado de hoy" on public.resultados for insert to anon
  with check (dia = (now() at time zone 'Europe/Madrid')::date);
grant insert (dia, asig, nombre, device, aciertos, fallos, tiempo_s) on public.resultados to anon;

-- ============ Reportes de preguntas (añadido después) ============
create table if not exists public.reportes (
  id         bigint generated always as identity primary key,
  pregunta   text not null check (char_length(pregunta) between 3 and 40),
  motivo     text not null check (motivo in ('respuesta','confusa','errata','repetida','otro')),
  comentario text check (comentario is null or char_length(comentario) <= 500),
  nombre     text check (nombre is null or char_length(nombre) <= 20),
  device     text not null check (char_length(device) between 8 and 64),
  revisado   boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists reportes_1_por_dispositivo on public.reportes (pregunta, device);
alter table public.reportes enable row level security;
drop policy if exists "enviar reporte" on public.reportes;
create policy "enviar reporte" on public.reportes for insert to anon with check (true);
revoke all on public.reportes from anon;
grant insert (pregunta, motivo, comentario, nombre, device) on public.reportes to anon;
