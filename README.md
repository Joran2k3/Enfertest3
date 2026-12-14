# EnferTest 3º 🩺

App para preparar los exámenes de **3º de Enfermería**: tests, simulacros como el examen real, flashcards con repaso espaciado (Anki), logros, un asistente que te va animando y un **reto diario con ranking online** para toda la clase.

👉 **App:** https://joran2k3.github.io/Enfertest3/

Funciona en el móvil y en el ordenador, sin cuentas y sin conexión (es una PWA: se puede añadir a la pantalla de inicio).

---

## Asignaturas y preguntas

**1.125 preguntas**, todas con su explicación, sacadas de los exámenes de otros años y del temario de cada asignatura.

| Asignatura | Preguntas en la app | Examen real |
|---|---|---|
| 🧠 Psiquiatría | 227 | 50 preguntas · 4 opciones |
| ⚖️ Ética y Legislación | 228 | 40 preguntas · 5 opciones |
| 🤰 Obstetricia y Ginecología | 245 | 60 preguntas · 4 opciones |
| 🏥 Clínica III | 267 | 80 preguntas · 4 opciones |
| 📊 Gestión Sanitaria | 158 | 40 preguntas · 4 opciones |

En todas, **3 fallos restan 1 acierto** y se aprueba con un 5. Cada pregunta está asignada a su tema del temario. Las que vienen del temario (y no de un examen) llevan la etiqueta *Del temario*.

## Funcionalidades

### 📝 Tests de cada asignatura
Al entrar en una asignatura eliges el modo:

- **Simulacro de examen**: mismo nº de preguntas y opciones que el examen real, con cronómetro, penalización y corrección al entregar.
- **Repaso rápido**: 20 preguntas al azar con corrección al momento.
- **Mis fallos**: solo las preguntas que fallaste la última vez.
- **Preguntas sin ver**: las que todavía no has hecho.
- **Test por temas o personalizado**: eliges temas, nº de preguntas (10, 20, 40, como el examen o todas), tiempo (libre, 15, 30, 60 o 90 min), corrección al momento o al final, y filtrar solo favoritas o solo falladas.
- **Mis favoritas ⭐**: marca preguntas con la estrella para repasarlas antes del examen.

Durante el test puedes dejar preguntas en blanco, ver la explicación de cada respuesta y **🚩 reportar** una pregunta que creas que está mal (se envía al servidor, o se guarda y se envía cuando haya conexión).

Al terminar ves la nota, el tiempo y la corrección completa, y puedes repetir el test o **🤝 retar a un amigo**: se genera un enlace (WhatsApp o compartir) con las mismas preguntas y tu nota para que intente superarte. Si te retan, puedes pedir la revancha.

### 🃏 Flashcards y modo Anki
Pestaña **Estudiar**: unas 950 tarjetas generadas a partir del banco de preguntas (con opciones cuando la pregunta las necesita).

- **Flashcards al azar** (20 tarjetas) o **por tema**: piensa la respuesta, da la vuelta y marca *Lo sabía / No lo sabía*.
- **Modo Anki**: repetición espaciada (SM-2 simplificado) con los botones *Otra vez, Difícil, Bien y Fácil*. Cada tarjeta vuelve justo antes de que se te olvide. Entran hasta 20 tarjetas nuevas al día por asignatura y ves cuántas tienes pendientes hoy.

### 🥇 Reto diario y ranking online
Pestaña **Diario**:

- Cada día hay un reto de **20 preguntas por asignatura, iguales para toda la clase** (cambia a las 00:00, hora de España).
- **Un solo intento** al día por asignatura y **20 minutos**. Si sales antes de entregar, pierdes el intento.
- Puntos = aciertos netos y rapidez: `1000 · neto/20 · (1 + 0,5 · rapidez)`.
- Pones tu nombre y entras en el **top 10 del día, de la semana y del mes** (suma de puntos). Puedes navegar por días, semanas y meses anteriores.
- **Soluciones del reto de ayer** para ver en qué fallaste.

### 🏆 Logros y pegatinas
- Por asignatura: medallas de **bronce, plata y oro** por temas aprobados, simulacros aprobados, repasos aprobados y tarjetas aprendidas en Anki.
- **Supérate** (5 simulacros aprobados seguidos, cada uno más rápido) y **Platino** (todo en oro).
- **Logros especiales** de cada asignatura (temas concretos, aciertos, notas, días estudiando) y *Habitual del reto*.
- 14 **logros globales**: primer test, 100 y 1.000 preguntas, rachas de 3, 7 y 30 días, sobresaliente, matrícula, curso completo, 100 y 1.000 tarjetas Anki, retos diarios, búho…
- Cada logro es una **pegatina** que se pega en la cabecera de la asignatura y en tu **álbum**. Aviso al desbloquearlos.

### 🩺 Asistente personalizado
En Inicio y en Estudiar, un asistente que se fija en lo que haces (asignatura abandonada, tema más flojo, si subes o bajas, pendientes de Anki…) y te propone qué hacer con un botón. Comenta cada test al terminarlo y da **consejos y tips de estudio de cada asignatura**.

### 📈 Mi seguimiento y progreso
- **Mi seguimiento**: tu actividad por días, evolución de notas, temario dominado, cómo vas en cada asignatura, los temas que más te cuestan y tus hábitos de estudio.
- **Mi progreso** de cada asignatura: dominio del temario (dominadas, en progreso, falladas, sin ver), gráfica de simulacros e historial de intentos.
- **Racha** 🔥 de días seguidos estudiando.

### 📅 Cuenta atrás de exámenes
En Inicio se ve el próximo examen con los días que faltan y el **ritmo** recomendado (preguntas al día para dominar la asignatura). Cada asignatura muestra también su fecha.

### 🔔 Recordatorio diario
En **Ajustes** eliges la hora y recibes una **notificación diaria** para estudiar (Web Push; en iPhone hace falta tener la app en la pantalla de inicio, iOS 16.4+). Como alternativa, se puede añadir el recordatorio al calendario del móvil.

### Aa Accesibilidad y personalización
Tema claro, oscuro o automático; 6 colores; 4 tamaños de letra; letra fácil de leer (Atkinson Hyperlegible); más espacio entre líneas; alto contraste; reducir animaciones; sonido y vibración al corregir.

### 💾 Tu progreso es tuyo
- Todo se guarda **solo en tu dispositivo**, sin cuentas.
- **Copia de seguridad**: guarda un archivo y recupéralo en otro móvil.
- Las actualizaciones nunca borran el progreso (copia de respaldo interna y migración automática).
- La app **se actualiza sola** al abrirla cuando hay una versión nueva, y funciona sin conexión.
- **Tutorial de bienvenida** la primera vez (se puede volver a ver desde Ajustes).

---

## Para desarrollar

App web sin dependencias ni compilación (HTML, CSS y JavaScript).

| Archivo | Qué contiene |
|---|---|
| `index.html`, `css/styles.css` | Estructura y estilos |
| `js/app.js` | Toda la lógica de la app |
| `js/config.js` | Asignaturas: nº de preguntas del examen, opciones, penalización, color |
| `js/preguntas.js` | Banco de preguntas (`window.BANCO`) |
| `js/temas.js` | Temas del temario de cada asignatura |
| `js/consejos.js` | Consejos del asistente |
| `js/online.js` | Conexión con Supabase (ranking, reportes y notificaciones) |
| `sw.js`, `manifest.json` | PWA: funcionamiento sin conexión e instalación |
| `icons/logros/` | Pegatinas de los logros |
| `supabase.sql` | Tablas del ranking y de reportes |
| `notificaciones.sql`, `supabase/functions/recordatorio/` | Notificaciones diarias |
| `.github/workflows/mantener-supabase.yml` | Consulta a Supabase cada 2 días para que no se pause |

- **Al publicar cambios, sube `VERSION` en `sw.js`** para que los móviles se actualicen.
- Los `id` de las preguntas no se pueden cambiar: el progreso de cada usuario depende de ellos. Las preguntas nuevas se añaden al final.
- Las fechas de los exámenes están en `EXAMENES` dentro de `js/app.js`.
- Preguntas pendientes de revisar: [`REVISAR.md`](REVISAR.md).
- Poner en marcha el ranking: [`RANKING_SUPABASE.md`](RANKING_SUPABASE.md). Notificaciones: [`NOTIFICACIONES.md`](NOTIFICACIONES.md).
