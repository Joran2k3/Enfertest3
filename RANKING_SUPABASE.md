# Activar el ranking online (5 minutos, gratis)

1. Entra en https://supabase.com y crea una cuenta (puedes usar GitHub).
2. **New project**: ponle de nombre `enfertest`, elige una contraseña cualquiera y la región **West EU (Ireland)** o la más cercana. Espera 1–2 minutos a que se cree.
3. Menú izquierdo → **SQL Editor** → **New query**. Pega todo el contenido de `supabase.sql` y pulsa **Run**. Debe decir "Success".
4. Menú izquierdo → **Project Settings** → **API** (o "Data API" / "API Keys"). Copia:
   - **Project URL** (algo como `https://abcdxyz.supabase.co`)
   - la clave **anon public** (empieza por `eyJ...` o `sb_publishable_...`)
5. Pásame las dos cosas y las pongo en `js/online.js` (o pégalas tú en `url` y `key`).

La clave anon es pública por diseño: la base de datos solo deja **ver** el ranking y **añadir** el resultado de hoy, con un intento por día, asignatura y nombre/móvil. Nadie puede editar ni borrar resultados.

Nota: en el plan gratuito, Supabase pausa el proyecto si pasa 7 días sin ninguna visita. Con la clase usándolo no pasa; si se pausa, se reactiva con un clic desde el panel.
