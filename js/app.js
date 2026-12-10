// EnferTest 3º · lógica principal
(() => {
  'use strict';

  const $ = (sel, el = document) => el.querySelector(sel);
  const app = () => $('#app');
  const LETRAS = 'ABCDEFGH';

  // ---------- ALMACENAMIENTO ----------
  // El progreso vive en localStorage con una clave fija que las actualizaciones NUNCA borran
  // (el service worker solo limpia su caché de archivos). Además se guarda una copia
  // espejo por si algo saliera mal, y DATA_V permite migrar el formato en el futuro.
  const KEY = 'enfertest3', KEY_RESPALDO = 'enfertest3-respaldo', DATA_V = 1;
  const leer = k => { try { const x = JSON.parse(localStorage.getItem(k)); return x && typeof x === 'object' ? x : null; } catch { return null; } };
  const Store = {
    data: null,
    load() {
      this.data = leer(KEY);
      let recuperado = false;
      if (!this.data) { const r = leer(KEY_RESPALDO); this.data = r ? (recuperado = true, r) : {}; } // datos dañados: recupera el respaldo
      this.migrar();
      if (recuperado) try { localStorage.setItem(KEY, JSON.stringify(this.data)); } catch {}
      this.data.settings ??= {};
      this.data.settings = { theme: 'light', font: 'normal', accent: 'verde', contrast: false, legible: false, motion: false, spacing: false, sound: false, vibrate: true, ...this.data.settings };
      this.data.subjects ??= {};
      for (const id of Object.keys(ASIGNATURAS)) this.data.subjects[id] ??= { attempts: [], q: {} };
      this.data.srs ??= {};        // tarjetas Anki: id -> {due, ivl, ef, reps, lapses}
      this.data.days ??= {};       // días con actividad: nº de día -> acciones
      this.data.reviews ??= 0;     // tarjetas repasadas en total
      this.data.ankiNew ??= {};    // nuevas vistas hoy: asig -> {day, n}
      this.data.flashSeen ??= 0;   // flashcards vistas en modo libre
      this.data.diario ??= {};     // reto diario: 'YYYY-MM-DD|asig' -> resultado
      this.data.device ??= (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
    },
    migrar() {
      const v = this.data._v || 0;
      // Aquí irán los cambios de formato de versiones futuras: if (v < 2) { ... }
      this.data._v = Math.max(v, DATA_V);
    },
    save() {
      try {
        const nuevo = JSON.stringify(this.data);
        localStorage.setItem(KEY, nuevo);
        localStorage.setItem(KEY_RESPALDO, nuevo); // copia espejo por si la principal se estropea
      } catch {}
    },
    subj(id) { return this.data.subjects[id]; }
  };

  // ---------- UTILIDADES ----------
  const shuffle = arr => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  const fmtTime = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const preguntasDe = id => BANCO.filter(q => q.a === id);
  const temasDe = id => (window.TEMAS && TEMAS[id]) || [];
  const fmtNota = n => n.toFixed(2).replace('.', ',');

  function calcNota(cfg, correct, wrong, total) {
    const neto = cfg.penalizacion ? correct - wrong / cfg.penalizacion : correct;
    return Math.max(0, (neto / total) * 10);
  }

  function dominio(id) {
    const qs = preguntasDe(id), st = Store.subj(id).q;
    const vistas = qs.filter(q => st[q.id]).length;
    const dominadas = qs.filter(q => st[q.id] && st[q.id].last === 1 && st[q.id].ok >= 2).length;
    const fallos = qs.filter(q => st[q.id] && st[q.id].last === 0).length;
    return { total: qs.length, vistas, dominadas, fallos };
  }

  // Diálogo propio (confirm() no funciona dentro de algunas apps)
  function ask(msg, okText = 'Sí', cancelText = 'Cancelar') {
    return new Promise(res => {
      const d = document.createElement('div');
      d.className = 'modal center-modal';
      d.innerHTML = `<div class="modal-content dialog"><p>${esc(msg)}</p><div class="row mt"><button class="btn outline" data-r="0">${cancelText}</button><button class="btn primary" data-r="1">${okText}</button></div></div>`;
      d.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (!b && e.target !== d) return; d.remove(); res(b ? b.dataset.r === '1' : false); });
      document.body.appendChild(d);
    });
  }

  // ---------- DÍAS Y RACHA ----------
  const hoy = () => { const d = new Date(); return Math.floor((d.getTime() - d.getTimezoneOffset() * 6e4) / 864e5); };
  function marcarDia() { const d = hoy(); Store.data.days[d] = (Store.data.days[d] || 0) + 1; }
  function rachas() {
    const set = new Set(Object.keys(Store.data.days).map(Number));
    let actual = 0, d = hoy();
    if (!set.has(d)) d--;
    while (set.has(d)) { actual++; d--; }
    let mejor = 0, run = 0, prev = null;
    [...set].sort((a, b) => a - b).forEach(x => { run = prev !== null && x === prev + 1 ? run + 1 : 1; mejor = Math.max(mejor, run); prev = x; });
    return { actual, mejor, hoy: set.has(hoy()) };
  }

  // ---------- TARJETAS (flashcards y Anki) ----------
  // Se generan a partir de las preguntas que tienen sentido como tarjeta (pregunta -> respuesta correcta).
  const NO_CARD_Q = /\b(NO|EXCEPTO|FALSA|FALSO|INCORRECTA|INCORRECTO)\b/i;
  const NO_CARD_A = /anteriores|^(a|b|c|d)\)?\s*y\s*(b|c|d|e)\)?\b|^todas|^ninguna|ambas|^las dos/i;
  // Tarjetas que solo se entienden viendo las opciones ("¿cuál de las siguientes es cierta?", "la a y la b son correctas"...):
  // se muestran con sus opciones delante y la correcta marcada detrás.
  const CON_OPC_Q = /siguiente|afirmaci|ciert[oa]|verdader|correct|opci[oó]n|respuesta|señal|indiqu|indica\b|marqu|elig|elij|enunciado|frase|mejor define|se ajusta/i;
  const CON_OPC_A = /\b(son correctas|es correcta|correctas? la|son verdaderas|^la [a-e]\b|^s[oó]lo la|[a-e]\s*y\s*[a-e]\b)/i;
  const CON_OPC_STMT = /^(respecto|en relaci[oó]n|en cuanto|con relaci[oó]n|sobre|acerca|en el |en la |en las |en los |en un |en una )[^?]*[:.]\s*$/i;
  const CARDS = BANCO.filter(q => !NO_CARD_Q.test(q.q) && !NO_CARD_A.test(q.o[q.c]) && q.o[q.c].length < 220)
    .map(q => ({ id: q.id, a: q.a, t: q.t, front: q.q, back: q.o[q.c], e: q.e, r: q.r, g: q.g,
      opts: CON_OPC_Q.test(q.q) || CON_OPC_A.test(q.o[q.c]) || CON_OPC_STMT.test(q.q) ? q.o : null, c: q.c }));
  const cardsDe = (id, tema) => CARDS.filter(c => c.a === id && (!tema || c.t === tema));
  const NUEVAS_DIA = 20;

  function ankiEstado(id) {
    const cards = cardsDe(id), srs = Store.data.srs, d = hoy();
    const pend = cards.filter(c => srs[c.id] && srs[c.id].due <= d);
    const nuevasTotal = cards.filter(c => !srs[c.id]);
    const n = Store.data.ankiNew[id];
    const hechasHoy = n && n.day === d ? n.n : 0;
    const nuevas = nuevasTotal.slice(0, Math.max(0, NUEVAS_DIA - hechasHoy));
    const aprendidas = cards.filter(c => srs[c.id] && srs[c.id].ivl >= 7).length;
    return { total: cards.length, pend, nuevas, nuevasTotal: nuevasTotal.length, aprendidas };
  }

  // Repetición espaciada (SM-2 simplificado). r: 0 otra vez, 1 difícil, 2 bien, 3 fácil
  function proximo(card, r) {
    const c = card ? { ...card } : { ivl: 0, ef: 2.5, reps: 0, lapses: 0 };
    if (r === 0) { c.lapses++; c.reps = 0; c.ef = Math.max(1.3, c.ef - 0.2); c.ivl = 0; }
    else if (r === 1) { c.ef = Math.max(1.3, c.ef - 0.15); c.ivl = c.reps === 0 ? 1 : Math.max(c.ivl + 1, Math.round(c.ivl * 1.2)); c.reps++; }
    else if (r === 2) { c.ivl = c.reps === 0 ? 1 : c.reps === 1 ? 3 : Math.max(c.ivl + 1, Math.round(c.ivl * c.ef)); c.reps++; }
    else { c.ef += 0.15; c.ivl = c.reps === 0 ? 4 : Math.max(c.ivl + 2, Math.round(c.ivl * c.ef * 1.3)); c.reps++; }
    c.due = hoy() + c.ivl;
    return c;
  }
  const fmtIvl = d => d === 0 ? '<10 min' : d === 1 ? '1 día' : d < 30 ? `${d} días` : d < 365 ? `${Math.round(d / 30)} mes${Math.round(d / 30) > 1 ? 'es' : ''}` : `${(d / 365).toFixed(1).replace('.', ',')} años`;

  // ---------- LOGROS ----------
  // Logros propios de cada asignatura. tema: dominar ese tema (80 % acertadas la última vez)
  const ESPECIALES = {
    psiquiatria: [
      { k: 'sueno', name: 'Guardián del sueño', desc: 'Domina el tema de trastornos del sueño', tema: '5' },
      { k: 'pastilla', name: 'Mente farmacológica', desc: 'Domina farmacoterapia y psicoterapia', tema: '10' },
      { k: 'cerebro', name: 'Diván de oro', desc: 'Acierta 150 preguntas de Psiquiatría', aciertos: 150 }
    ],
    etica: [
      { k: 'candado', name: 'Secreto profesional', desc: 'Domina confidencialidad y secreto profesional', tema: '8' },
      { k: 'firma', name: 'Consentimiento firmado', desc: 'Domina información y consentimiento informado', tema: '7' },
      { k: 'balanza', name: 'Juez de la bioética', desc: 'Saca un 9 o más en un simulacro de Ética', nota: 9, veces: 1 }
    ],
    obstetricia: [
      { k: 'pie', name: 'Matrona de honor', desc: 'Domina el tema del parto', tema: '13' },
      { k: 'ciclo', name: 'Ciclo perfecto', desc: 'Domina el ciclo menstrual', tema: '3' },
      { k: 'calendario', name: 'Nueve meses', desc: 'Estudia Obstetricia en 9 días distintos', dias: 9 }
    ],
    clinica_iii: [
      { k: 'ecg', name: 'Ritmo sinusal', desc: 'Domina las arritmias cardíacas', tema: '9' },
      { k: 'ictus', name: 'Código ictus', desc: 'Domina los accidentes cerebrovasculares', tema: '4' },
      { k: 'gota', name: 'Dulce control', desc: 'Domina diabetes y sus complicaciones', tema: '12' }
    ],
    gestion: [
      { k: 'calidad', name: 'Calidad total', desc: 'Domina calidad asistencial', tema: '10' },
      { k: 'escudo', name: 'Paciente seguro', desc: 'Domina gestión del riesgo y seguridad del paciente', tema: '11' },
      { k: 'grafica', name: 'Gestión de 10', desc: 'Saca un 8 o más en 3 simulacros de Gestión', nota: 8, veces: 3 }
    ]
  };
  function especiales(id) {
    const subj = Store.subj(id), st = subj.q, cfg = ASIGNATURAS[id];
    const lista = (ESPECIALES[id] || []).map(e => {
      let cur, max;
      if (e.tema) { const qs = preguntasDe(id).filter(q => q.t === e.tema); cur = qs.filter(q => st[q.id] && st[q.id].last === 1).length; max = Math.ceil(qs.length * 0.8); }
      else if (e.aciertos) { cur = Object.values(st).reduce((n, r) => n + r.ok, 0); max = e.aciertos; }
      else if (e.nota) { cur = subj.attempts.filter(a => a.mode === 'simulacro' && a.score >= e.nota).length; max = e.veces; }
      else if (e.dias) { cur = new Set(subj.attempts.map(a => new Date(a.date).toDateString())).size; max = e.dias; }
      return { ...e, img: `icons/logros/${id}_${e.k}.svg`, cur: Math.min(cur, max), max, ok: max > 0 && cur >= max };
    });
    const retos = Object.entries(Store.data.diario || {}).filter(([k, v]) => k.endsWith('|' + id) && v.aciertos !== undefined).length;
    lista.push({ k: 'reto', name: 'Habitual del reto', desc: `Completa 5 retos diarios de ${cfg.nombre}`, img: `icons/logros/${id}_reto.svg`, cur: Math.min(retos, 5), max: 5, ok: retos >= 5 });
    return lista;
  }

  const TIER = ['Bronce', 'Plata', 'Oro'], TIER_COL = ['#cd7f32', '#a8a9ad', '#e6b800'];
  function medallas(id) {
    const cfg = ASIGNATURAS[id], subj = Store.subj(id), atts = subj.attempts;
    const pass = a => a.score >= cfg.aprobado;
    const temasCon = temasDe(id).map((_, i) => String(i + 1)).filter(t => preguntasDe(id).some(q => q.t === t));
    const temasAprob = new Set(atts.filter(a => a.mode === 'tema' && pass(a)).map(a => a.tema)).size;
    const simAprob = atts.filter(a => a.mode === 'simulacro' && pass(a)).length;
    const repAprob = atts.filter(a => ['repaso', 'fallos', 'nuevas'].includes(a.mode) && pass(a)).length;
    const ak = ankiEstado(id);
    // Supérate: 5 simulacros aprobados seguidos, cada uno más rápido que el anterior
    let run = 0, prevT = null;
    atts.filter(a => a.mode === 'simulacro').forEach(a => {
      if (!pass(a)) { run = 0; prevT = null; return; }
      run = prevT !== null && a.time < prevT ? run + 1 : 1; prevT = a.time;
      if (run >= 5) subj.superate = true;
    });
    const n = temasCon.length;
    const rows = [
      { key: 'temas', img: 'icons/logros/temas.svg', icon: '📚', name: 'Temas aprobados', cur: temasAprob, th: [Math.ceil(n * 0.4), Math.ceil(n * 0.7), n], unit: 'temas', how: 'Aprueba el test de cada tema' },
      { key: 'sim', img: 'icons/logros/simulacros.svg', icon: '📝', name: 'Simulacros aprobados', cur: simAprob, th: [5, 10, 15], unit: 'simulacros', how: 'Aprueba simulacros completos' },
      { key: 'rep', img: 'icons/logros/repasos.svg', icon: '⚡', name: 'Repasos aprobados', cur: repAprob, th: [10, 25, 50], unit: 'repasos', how: 'Aprueba repasos rápidos, de fallos o de preguntas sin ver' },
      { key: 'anki', img: 'icons/logros/anki.svg', icon: '🃏', name: 'Tarjetas aprendidas', cur: ak.aprendidas, th: [Math.ceil(ak.total * 0.2), Math.ceil(ak.total * 0.5), Math.ceil(ak.total * 0.8)], unit: 'tarjetas', how: 'Tarjetas de Anki con intervalo de 7 días o más' }
    ];
    rows.forEach(r => { r.level = r.th.filter(t => r.cur >= t && t > 0).length; });
    const platino = rows.every(r => r.level === 3);
    return { rows, superate: !!subj.superate, platino };
  }

  function logrosGlobales() {
    const subs = Object.keys(ASIGNATURAS).map(id => Store.subj(id));
    const atts = subs.flatMap(s => s.attempts);
    const sims = Object.keys(ASIGNATURAS).flatMap(id => Store.subj(id).attempts.filter(a => a.mode === 'simulacro').map(a => ({ ...a, id })));
    const respondidas = subs.reduce((n, s) => n + Object.values(s.q).reduce((m, r) => m + r.s, 0), 0);
    const r = rachas();
    const retos = Object.values(Store.data.diario).filter(x => x.aciertos !== undefined).length;
    const aprobTodas = Object.keys(ASIGNATURAS).every(id => sims.some(a => a.id === id && a.score >= ASIGNATURAS[id].aprobado));
    return [
      { key: 'g_primero', icon: '🌱', name: 'Primer paso', desc: 'Termina tu primer test', ok: atts.length > 0 },
      { key: 'g_100', icon: '💯', name: 'Cien', desc: 'Responde 100 preguntas', ok: respondidas >= 100, cur: respondidas, max: 100 },
      { key: 'g_1000', icon: '🧠', name: 'Mil', desc: 'Responde 1.000 preguntas', ok: respondidas >= 1000, cur: respondidas, max: 1000 },
      { key: 'g_racha3', icon: '🔥', name: 'En racha', desc: 'Estudia 3 días seguidos', ok: r.mejor >= 3, cur: r.mejor, max: 3 },
      { key: 'g_racha7', icon: '🔥', name: 'Semana perfecta', desc: 'Estudia 7 días seguidos', ok: r.mejor >= 7, cur: r.mejor, max: 7 },
      { key: 'g_racha30', icon: '🌋', name: 'Imparable', desc: 'Estudia 30 días seguidos', ok: r.mejor >= 30, cur: r.mejor, max: 30 },
      { key: 'g_sobre', icon: '⭐', name: 'Sobresaliente', desc: 'Saca un 9 o más en un simulacro', ok: sims.some(a => a.score >= 9) },
      { key: 'g_diez', icon: '👑', name: 'Matrícula', desc: 'Saca un 10 en un simulacro', ok: sims.some(a => a.score >= 9.995) },
      { key: 'g_todas', icon: '🎓', name: 'Curso completo', desc: 'Aprueba un simulacro de cada asignatura', ok: aprobTodas },
      { key: 'g_anki100', icon: '🃏', name: 'Memoria de elefante', desc: 'Repasa 100 tarjetas en modo Anki', ok: Store.data.reviews >= 100, cur: Store.data.reviews, max: 100 },
      { key: 'g_anki1000', icon: '🐘', name: 'Mente maestra', desc: 'Repasa 1.000 tarjetas en modo Anki', ok: Store.data.reviews >= 1000, cur: Store.data.reviews, max: 1000 },
      { key: 'g_diario1', icon: '🥇', name: 'Al ruedo', desc: 'Completa tu primer reto diario', ok: retos >= 1 },
      { key: 'g_diario20', icon: '📅', name: 'Fiel al reto', desc: 'Completa 20 retos diarios', ok: retos >= 20, cur: retos, max: 20 },
      { key: 'g_buho', icon: '🦉', name: 'Búho', desc: 'Termina un test entre las 0:00 y las 5:00', ok: atts.some(a => new Date(a.date).getHours() < 5) }
    ];
  }

  // Lista plana de todo lo desbloqueado, para avisar de lo nuevo
  function desbloqueados() {
    const out = [];
    for (const [id, cfg] of Object.entries(ASIGNATURAS)) {
      const m = medallas(id);
      m.rows.forEach(r => { for (let l = 1; l <= r.level; l++) out.push({ key: `${id}_${r.key}_${l}`, icon: r.icon, name: `${r.name} · ${TIER[l - 1]}`, sub: cfg.nombre }); });
      if (m.superate) out.push({ key: `${id}_superate`, icon: '⏱️', name: '¡Supérate!', sub: cfg.nombre });
      if (m.platino) out.push({ key: `${id}_platino`, icon: '💎', name: 'Platino', sub: cfg.nombre });
      especiales(id).filter(e => e.ok).forEach(e => out.push({ key: `${id}_x_${e.k}`, icon: '🏅', name: e.name, sub: cfg.nombre }));
    }
    logrosGlobales().filter(g => g.ok).forEach(g => out.push({ key: g.key, icon: g.icon, name: g.name, sub: g.desc }));
    return out;
  }
  function comprobarLogros(silencioso = false) {
    const all = desbloqueados(), prev = Store.data.unlocked;
    if (!Array.isArray(prev)) { Store.data.unlocked = all.map(x => x.key); Store.save(); return; }
    const nuevos = all.filter(x => !prev.includes(x.key));
    if (!nuevos.length) return;
    Store.data.unlocked = prev.concat(nuevos.map(x => x.key)); Store.save();
    if (!silencioso) nuevos.forEach((x, i) => setTimeout(() => toast(`${x.icon} <b>¡Logro desbloqueado!</b><br>${esc(x.name)}<small>${esc(x.sub)}</small>`), i * 1800));
  }
  function toast(html, ms = 3200) {
    const t = document.createElement('div');
    t.className = 'toast'; t.innerHTML = html;
    document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 400); }, ms);
  }

  // ---------- ASISTENTE ----------
  // Consejo al azar (sin repetir el último) de la asignatura o general
  let ultimoConsejo = '';
  function consejoDe(id) {
    const C = window.CONSEJOS || {};
    let list = id && C[id] ? C[id].concat(C.general || []) : (C.general || []);
    if (id && C[id] && Math.random() < 0.6) list = C[id]; // más peso a los de la asignatura
    if (!list.length) return '';
    let c; do { c = list[Math.floor(Math.random() * list.length)]; } while (list.length > 1 && c === ultimoConsejo);
    return (ultimoConsejo = c);
  }

  // ---------- SEGUIMIENTO (todo en este dispositivo) ----------
  // act[día][asig][modo] = preguntas/tarjetas hechas · horas[h] = sesiones a esa hora
  function registrar(asig, modo, n = 1) {
    const d = hoy(), act = Store.data.act ??= {};
    const a = ((act[d] ??= {})[asig] ??= {});
    a[modo] = (a[modo] || 0) + n;
    const h = new Date().getHours(), hs = Store.data.horas ??= Array(24).fill(0);
    hs[h]++;
  }
  const MODOS_TXT = { personalizado: 'tests personalizados', favoritas: 'favoritas', reto: 'retos de amigos', simulacro: 'simulacros', repaso: 'repasos rápidos', fallos: 'repaso de fallos', nuevas: 'preguntas sin ver', tema: 'tests por tema', anki: 'Anki', flash: 'flashcards', diario: 'retos diarios' };
  // Actividad por día: lo registrado y, para días anteriores al registro, lo que se deduce de los tests
  function actividadCompleta() {
    const act = Store.data.act || {}, out = {};
    for (const [d, a] of Object.entries(act)) out[d] = a;
    for (const id of Object.keys(ASIGNATURAS)) Store.subj(id).attempts.forEach(a => {
      const d = Math.floor((a.date - new Date(a.date).getTimezoneOffset() * 6e4) / 864e5);
      if (act[d]) return;
      const m = ((out[d] ??= {})[id] ??= {}); m[a.mode] = (m[a.mode] || 0) + a.correct + a.wrong;
    });
    return out;
  }
  function seguimiento() {
    const ids = Object.keys(ASIGNATURAS), act = actividadCompleta(), d0 = hoy();
    const suma = (desde, hasta, filtro = () => true) => {
      let n = 0;
      for (let d = desde; d <= hasta; d++) for (const [a, ms] of Object.entries(act[d] || {})) for (const [m, v] of Object.entries(ms)) if (filtro(a, m)) n += v;
      return n;
    };
    const porAsig = ids.map(id => {
      const subj = Store.subj(id);
      let ultimo = -1;
      for (const d of Object.keys(act)) if (act[d][id] && +d > ultimo) ultimo = +d;
      subj.attempts.forEach(a => { const dd = Math.floor((a.date - new Date(a.date).getTimezoneOffset() * 6e4) / 864e5); if (dd > ultimo) ultimo = dd; });
      const sims = subj.attempts.filter(a => a.mode === 'simulacro');
      const media = arr => arr.length ? arr.reduce((x, y) => x + y.score, 0) / arr.length : null;
      const ult3 = media(sims.slice(-3)), prev3 = media(sims.slice(-6, -3));
      const resp = Object.values(subj.q).reduce((m, r) => m + r.ok + r.w, 0), ok = Object.values(subj.q).reduce((m, r) => m + r.ok, 0);
      return { id, n14: suma(d0 - 13, d0, a => a === id), dias: ultimo < 0 ? null : d0 - ultimo, ult3, prev3, nSims: sims.length, acierto: resp ? ok / resp : null, resp };
    });
    // temas flojos: % de acierto con al menos 5 respuestas
    const temas = [];
    for (const id of ids) {
      const st = Store.subj(id).q, por = {};
      preguntasDe(id).forEach(q => { const r = st[q.id]; if (!r || !q.t) return; const x = por[q.t] ??= { ok: 0, n: 0 }; x.ok += r.ok; x.n += r.ok + r.w; });
      for (const [t, x] of Object.entries(por)) if (x.n >= 5) temas.push({ id, t, pct: x.ok / x.n, n: x.n, nombre: temasDe(id)[+t - 1] || `Tema ${t}` });
    }
    temas.sort((a, b) => a.pct - b.pct);
    const modos = {};
    for (const d of Object.keys(act)) for (const ms of Object.values(act[d])) for (const [m, v] of Object.entries(ms)) modos[m] = (modos[m] || 0) + v;
    const hs = Store.data.horas || [];
    const hMax = hs.length ? hs.indexOf(Math.max(...hs)) : -1;
    return {
      porAsig, temas, modos,
      semana: suma(d0 - 6, d0), semanaPrev: suma(d0 - 13, d0 - 7),
      hora: hMax >= 0 && hs[hMax] >= 3 ? hMax : null,
      total: Object.values(modos).reduce((a, b) => a + b, 0)
    };
  }
  const franja = h => h < 6 ? 'de madrugada 🦉' : h < 13 ? 'por la mañana ☀️' : h < 16 ? 'a mediodía' : h < 21 ? 'por la tarde' : 'por la noche 🌙';

  function asistente() {
    const msgs = [], r = rachas(), ids = Object.keys(ASIGNATURAS), S = seguimiento();
    const nom = id => ASIGNATURAS[id].nombre;
    const irA = (id, modo) => () => { state.subject = id; startTest(id, modo); };
    // 1. Reto diario pendiente
    const sinReto = ids.filter(id => !miDiario(id));
    if (Object.keys(Store.data.days).length && sinReto.length && sinReto.length < ids.length + 1 && Math.random() < 0.5)
      msgs.push({ p: 2, txt: `El reto diario de ${nom(sinReto[0])} sigue abierto. 20 preguntas contra el resto de la clase. 🥇`, btn: 'Ir al reto', act: () => go('ranking', { rk: { asig: sinReto[0], tipo: 'dia', off: 0 }, subject: null }, false) });
    // 1b. Examen cercano: ritmo de estudio
    const ex = examenes()[0];
    if (ex && ex.dias <= 30 && ex.dias >= 0) {
      const rr = ritmo(ex.id, ex.dias);
      if (ex.dias <= 1) msgs.push({ p: 9, txt: `📅 ¡${nom(ex.id)} es ${txtDias(ex.dias)}! Repasa tus fallos y favoritas y descansa bien. ¡Mucha suerte! 🍀`, btn: 'Mis fallos', act: irA(ex.id, 'fallos') });
      else if (rr.falta) msgs.push({ p: 7, txt: `📅 ${nom(ex.id)} ${txtDias(ex.dias)}. Para dominarla te tocan unas <b>${rr.porDia} preguntas al día</b>.`, btn: rr.porDia > 40 ? 'Simulacro' : 'Repaso', act: irA(ex.id, rr.porDia > 40 ? 'simulacro' : 'repaso') });
    }
    // 2. Anki pendiente
    const pend = ids.map(id => ({ id, n: ankiEstado(id).pend.length })).filter(x => x.n).sort((a, b) => b.n - a.n);
    if (pend.length) msgs.push({ p: 4, txt: `Tienes <b>${pend[0].n} tarjetas</b> pendientes de ${nom(pend[0].id)}. Con 10 minutos las quitas.`, btn: 'Repasar', act: () => startAnki(pend[0].id) });
    // 3. Asignatura abandonada
    const olvidada = S.porAsig.filter(x => x.dias !== null && x.dias >= 5).sort((a, b) => b.dias - a.dias)[0];
    if (olvidada) msgs.push({ p: 5, txt: `Hace <b>${olvidada.dias} días</b> que no tocas ${nom(olvidada.id)}. Un repaso rápido para no perder el hilo.`, btn: 'Repaso', act: irA(olvidada.id, 'repaso') });
    // 4. Desequilibrio: lo que más y lo que menos tocas
    const activos = S.porAsig.filter(x => x.n14 > 0).sort((a, b) => b.n14 - a.n14);
    if (activos.length >= 2 && activos[0].n14 > 3 * (S.porAsig.slice().sort((a, b) => a.n14 - b.n14)[0].n14 + 5)) {
      const menos = S.porAsig.slice().sort((a, b) => a.n14 - b.n14)[0];
      msgs.push({ p: 3, txt: `Estas dos semanas le has dado caña a <b>${nom(activos[0].id)}</b> (${activos[0].n14}), pero ${nom(menos.id)} se queda atrás (${menos.n14}). ¿Equilibramos?`, btn: `Ir a ${nom(menos.id).split(' ')[0]}`, act: () => go('subject', { subject: menos.id }) });
    }
    // 5. Tema más flojo
    const flojo = S.temas.find(t => t.pct < 0.6);
    if (flojo) msgs.push({ p: 4, txt: `Tu tema más flojo es <b>${esc(flojo.nombre)}</b> (${nom(flojo.id)}): aciertas un ${Math.round(flojo.pct * 100)} %. Un test de ese tema te vendrá bien.`, btn: 'Test del tema', act: () => { state.subject = flojo.id; startTest(flojo.id, 'tema', flojo.t); } });
    // 6. Fallos acumulados
    const fallos = ids.map(id => ({ id, n: dominio(id).fallos })).filter(x => x.n >= 5).sort((a, b) => b.n - a.n);
    if (fallos.length) msgs.push({ p: 3, txt: `Te quedan <b>${fallos[0].n} fallos</b> en ${nom(fallos[0].id)}. Repasarlos es lo que más sube la nota.`, btn: 'Mis fallos', act: irA(fallos[0].id, 'fallos') });
    // 7. Tendencia de simulacros
    for (const x of S.porAsig) {
      if (x.ult3 === null || x.prev3 === null) continue;
      const dif = x.ult3 - x.prev3;
      if (dif >= 0.75) msgs.push({ p: 2, txt: `📈 En ${nom(x.id)} tu media de simulacros ha subido <b>${fmtNota(dif)} puntos</b>. ¡Se nota el trabajo!` });
      else if (dif <= -0.75) msgs.push({ p: 4, txt: `📉 En ${nom(x.id)} tu media de simulacros ha bajado ${fmtNota(-dif)} puntos. Repasa tus fallos antes del siguiente.`, btn: 'Mis fallos', act: irA(x.id, 'fallos') });
    }
    // 8. Modos que nunca usa
    if (S.total > 60) {
      if (!S.modos.anki && !Object.keys(Store.data.srs).length) msgs.push({ p: 1, txt: 'Aún no has probado el modo <b>Anki</b>: te pregunta cada tarjeta justo antes de que la olvides.', btn: 'Probar', act: () => go('estudiar') });
      else if (!S.modos.simulacro && !ids.some(id => Store.subj(id).attempts.some(a => a.mode === 'simulacro'))) msgs.push({ p: 2, txt: 'Mucho repaso, pero ningún <b>simulacro</b> todavía. Haz uno para saber de verdad cómo vas.' });
    }
    // 9. Sin empezar
    const sinEmpezar = ids.filter(id => !Store.subj(id).attempts.length && !S.porAsig.find(x => x.id === id).n14);
    if (sinEmpezar.length && sinEmpezar.length < ids.length) msgs.push({ p: 2, txt: `Aún no has empezado ${nom(sinEmpezar[0])}. ¿Un repaso rápido de 20 preguntas para romper el hielo?`, btn: 'Empezar', act: irA(sinEmpezar[0], 'repaso') });
    // 10. Semana
    if (S.semana && S.semanaPrev && S.semana > S.semanaPrev * 1.2) msgs.push({ p: 1, txt: `Esta semana llevas <b>${S.semana}</b> preguntas y tarjetas, más que la anterior (${S.semanaPrev}). 💪` });

    // Ordenar por prioridad con un poco de azar para que no salga siempre lo mismo
    msgs.forEach(m => m.s = m.p + Math.random() * 1.5);
    msgs.sort((a, b) => b.s - a.s);

    let saludo;
    if (!Object.keys(Store.data.days).length) saludo = '¡Hola! Soy tu asistente. Empieza por un repaso rápido o por las tarjetas de la asignatura que más te cueste y te iré guiando.';
    else if (r.actual >= 2 && !r.hoy) saludo = `Llevas <b>${r.actual} días</b> seguidos estudiando. ¡No rompas la racha hoy! 🔥`;
    else if (r.hoy) saludo = r.actual >= 3 ? `¡${r.actual} días seguidos! Vas como un tiro. 🔥` : 'Buen trabajo hoy. Cada día suma.';
    else saludo = 'Hoy aún no has estudiado. Con un repaso de 10 minutos ya cuenta.';
    if (S.hora !== null && Math.random() < 0.35) saludo += ` Sueles estudiar ${franja(S.hora)}.`;
    return { saludo, msgs: msgs.slice(0, 3), consejo: consejoDe(state.subject) };
  }
  function asistenteHTML() {
    const a = state.asis = asistente();
    return `<section class="card assistant">
      <div class="assistant-head"><span class="assistant-avatar">🩺</span><div><strong>Tu asistente</strong><p>${a.saludo}</p></div></div>
      ${a.msgs.map((m, i) => `<div class="assistant-msg"><p>${m.txt}</p>${m.btn ? `<button class="btn primary sm" data-asis="${i}">${m.btn}</button>` : ''}</div>`).join('')}
      ${a.consejo ? `<p class="assistant-tip"><span id="tip-txt">💡 ${esc(a.consejo)}</span> <button class="link-btn" id="btn-tip">Otro consejo ↻</button></p>` : ''}
      <button class="btn outline full sm" id="btn-seg">📊 Ver mi seguimiento</button>
    </section>`;
  }
  function bindAsistente() {
    const a = state.asis;
    app().querySelectorAll('[data-asis]').forEach(b => b.onclick = () => a.msgs[+b.dataset.asis].act());
    $('#btn-tip')?.addEventListener('click', () => { $('#tip-txt').textContent = '💡 ' + consejoDe(state.subject); });
    $('#btn-seg')?.addEventListener('click', () => go('seguimiento'));
  }

  // Comentario del asistente al terminar un test
  function comentarioTest(t, r) {
    const cfg = ASIGNATURAS[t.subject], prev = Store.subj(t.subject).attempts.filter(a => a.mode === t.mode && a !== r);
    const frases = [];
    const ant = prev[prev.length - 1];
    if (ant) {
      const dif = r.score - ant.score;
      if (dif >= 0.5) frases.push(`Has mejorado <b>${fmtNota(dif)} puntos</b> respecto a tu anterior ${MODE_NAMES[t.mode].toLowerCase()}. 👏`);
      else if (dif <= -0.5) frases.push(`Has bajado ${fmtNota(-dif)} puntos respecto a la última vez. Pasa por tus fallos y verás cómo remonta.`);
      else frases.push('Muy parecido a tu última vez: estás consolidando.');
      if (ant.total === r.total && r.time && ant.time) {
        const v = (r.time / r.total) - (ant.time / ant.total);
        if (v < -5) frases.push(`Además vas más rápido: ${Math.round(-v)} s menos por pregunta.`);
      }
    } else frases.push(`Tu primer ${MODE_NAMES[t.mode].toLowerCase()} de ${cfg.nombre}. Ya tienes una referencia para mejorar.`);
    // temas con más fallos en este test
    const malTema = {};
    t.questions.forEach((q, i) => { if (q.t && t.answers[i] !== null && t.answers[i] !== q.c) malTema[q.t] = (malTema[q.t] || 0) + 1; });
    const peor = Object.entries(malTema).sort((a, b) => b[1] - a[1])[0];
    if (peor && peor[1] >= 2) frases.push(`Donde más has fallado: <b>${esc(temasDe(t.subject)[+peor[0] - 1] || 'tema ' + peor[0])}</b> (${peor[1]} fallos).`);
    if (r.blank > r.total * 0.25) frases.push(`Has dejado ${r.blank} en blanco. Recuerda: si descartas una opción, contestar suele compensar.`);
    return frases.join(' ');
  }

  // ---------- GRÁFICAS DEL SEGUIMIENTO (SVG propio, sin librerías) ----------
  const diaDe = ts => Math.floor((ts - new Date(ts).getTimezoneOffset() * 6e4) / 864e5);
  const fmtDiaN = d => { const x = new Date(d * 864e5); return `${x.getUTCDate()} ${MESES[x.getUTCMonth()].slice(0, 3)}`; };
  function actividadDias(n = 30) {
    const act = actividadCompleta(), d0 = hoy(), porDia = {};
    for (const [d, asigs] of Object.entries(act)) porDia[d] = (porDia[d] || 0) + Object.values(asigs).reduce((m, ms) => m + Object.values(ms).reduce((x, y) => x + y, 0), 0);
    return Array.from({ length: n }, (_, i) => { const d = d0 - n + 1 + i; return { d, v: porDia[d] || 0 }; });
  }
  function graficaActividad() {
    const datos = actividadDias(30), W = 340, H = 150, L = 28, B = 22, T = 10, max = Math.max(5, ...datos.map(x => x.v));
    const paso = Math.pow(10, Math.floor(Math.log10(max))), top = Math.ceil(max / paso) * paso;
    const bw = (W - L) / datos.length, y = v => T + (H - T - B) * (1 - v / top);
    const ticks = [0, top / 2, top];
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Preguntas y tarjetas por día en los últimos 30 días">
      ${ticks.map(t => `<line x1="${L}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${L - 4}" y="${y(t) + 3}" class="ax" text-anchor="end">${t}</text>`).join('')}
      ${datos.map((x, i) => x.v ? `<rect class="bar" data-tip="${fmtDiaN(x.d)}: ${x.v}" x="${L + i * bw + 1}" y="${y(x.v)}" width="${Math.max(2, bw - 2)}" height="${y(0) - y(x.v)}" rx="2"><title>${fmtDiaN(x.d)}: ${x.v}</title></rect>` : '').join('')}
      ${datos.map((x, i) => `<rect class="hit" data-tip="${fmtDiaN(x.d)}: ${x.v}" x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}"/>`).join('')}
      ${[0, 14, 29].map(i => `<text x="${L + i * bw + bw / 2}" y="${H - 6}" class="ax" text-anchor="${i === 0 ? 'start' : i === 29 ? 'end' : 'middle'}">${i === 29 ? 'hoy' : fmtDiaN(datos[i].d)}</text>`).join('')}
    </svg>`;
  }
  function graficaNotas(id) {
    const cfg = ASIGNATURAS[id], atts = Store.subj(id).attempts.filter(a => ['simulacro', 'repaso', 'tema', 'fallos', 'nuevas'].includes(a.mode)).slice(-20);
    if (atts.length < 2) return `<p class="muted center small chart-vacio">Haz al menos 2 tests de ${esc(cfg.nombre)} para ver tu evolución.</p>`;
    const W = 340, H = 170, L = 28, B = 20, T = 12, R = 10;
    const x = i => L + (W - L - R) * (atts.length === 1 ? 0.5 : i / (atts.length - 1)), y = v => T + (H - T - B) * (1 - v / 10);
    const pts = atts.map((a, i) => `${x(i).toFixed(1)},${y(a.score).toFixed(1)}`).join(' ');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Notas de tus últimos tests de ${esc(cfg.nombre)}">
      ${[0, 5, 10].map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" class="grid ${t === 5 ? 'aprob' : ''}"/><text x="${L - 4}" y="${y(t) + 3}" class="ax" text-anchor="end">${t}</text>`).join('')}
      <text x="${W - R}" y="${y(5) - 4}" class="ax" text-anchor="end">aprobado</text>
      <polyline points="${pts}" fill="none" stroke="${cfg.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
      ${atts.map((a, i) => { const tip = `${MODE_NAMES[a.mode]} · ${fmtDiaN(diaDe(a.date))}: ${fmtNota(a.score)}`;
        return `<circle cx="${x(i)}" cy="${y(a.score)}" r="${a.mode === 'simulacro' ? 5.5 : 4}" fill="${a.mode === 'simulacro' ? cfg.color : 'var(--surface)'}" stroke="${cfg.color}" stroke-width="2" class="pt"><title>${tip}</title></circle><circle cx="${x(i)}" cy="${y(a.score)}" r="12" class="hit" data-tip="${tip}"/>`; }).join('')}
      <text x="${L}" y="${H - 4}" class="ax">más antiguo</text><text x="${W - R}" y="${H - 4}" class="ax" text-anchor="end">último</text>
    </svg>
    <p class="chart-ley"><span class="ley-dot fill" style="--c:${cfg.color}"></span>simulacro <span class="ley-dot" style="--c:${cfg.color}"></span>otros tests</p>`;
  }
  function graficaDominio() {
    return Object.entries(ASIGNATURAS).map(([id, c]) => {
      const d = dominio(id), pv = d.vistas / d.total * 100, pd = d.dominadas / d.total * 100;
      return `<div class="dom-row" data-tip="${esc(c.nombre)}: ${d.vistas} vistas, ${d.dominadas} dominadas de ${d.total}"><span>${c.icono} ${c.nombre.split(' ')[0]}</span>
        <div class="dom-bar"><i class="v" style="width:${pv}%;background:color-mix(in srgb, ${c.color} 35%, var(--surface))"></i><i class="d" style="width:${pd}%;background:${c.color}"></i></div><b>${Math.round(pd)} %</b></div>`;
    }).join('') + `<p class="chart-ley"><span class="ley-sq" style="background:var(--muted)"></span>dominadas <span class="ley-sq light"></span>vistas</p>`;
  }
  function bindTips(root) {
    root.querySelectorAll('[data-tip]').forEach(el => {
      const show = () => { const box = el.closest('.card').querySelector('.chart-tip'); if (box) box.textContent = el.dataset.tip; };
      el.addEventListener('mouseenter', show); el.addEventListener('click', show);
    });
  }

  // Pantalla de seguimiento personal
  function renderSeguimiento() {
    const S = seguimiento(), ids = Object.keys(ASIGNATURAS);
    const max = Math.max(1, ...S.porAsig.map(x => x.n14));
    const modosOrd = Object.entries(S.modos).sort((a, b) => b[1] - a[1]);
    const r = rachas();
    const barra = x => { const c = ASIGNATURAS[x.id]; return `<div class="seg-row"><span>${c.icono} ${c.nombre.split(' ')[0]}</span><div class="seg-bar"><i style="width:${x.n14 / max * 100}%;background:${c.color}"></i></div><b>${x.n14}</b></div>`; };
    app().innerHTML = `
      <section class="streak-card card">
        <div><b>${S.semana}</b><small>esta semana</small></div>
        <div><b>${S.semanaPrev}</b><small>semana pasada</small></div>
        <div><b>🔥 ${r.actual}</b><small>racha</small></div>
      </section>
      <div class="card"><h3>Tu actividad</h3><p class="muted small">Preguntas y tarjetas por día, últimos 30 días</p>
        ${graficaActividad()}<p class="chart-tip muted small center">Toca una barra para ver el día</p></div>
      <div class="card"><h3>Evolución de tus notas</h3>
        <div class="chips">${ids.map(id => `<button class="chip ${id === (state.segAsig || ids[0]) ? 'active' : ''}" data-sa="${id}" style="--c:${ASIGNATURAS[id].color}">${ASIGNATURAS[id].icono} ${ASIGNATURAS[id].nombre.split(' ')[0]}</button>`).join('')}</div>
        <div id="graf-notas">${graficaNotas(state.segAsig || ids[0])}</div><p class="chart-tip muted small center">Toca un punto para ver la nota</p></div>
      <div class="card"><h3>Temario dominado</h3><p class="muted small">Preguntas acertadas al menos 2 veces y la última bien</p>${graficaDominio()}<p class="chart-tip muted small center"></p></div>
      <div class="card"><h3>Lo que más y menos tocas</h3><p class="muted small">Preguntas y tarjetas de los últimos 14 días</p>${S.porAsig.slice().sort((a, b) => b.n14 - a.n14).map(barra).join('')}</div>
      <div class="card"><h3>Cómo vas en cada asignatura</h3>
        ${S.porAsig.map(x => { const c = ASIGNATURAS[x.id]; const tend = x.ult3 !== null && x.prev3 !== null ? (x.ult3 - x.prev3 >= 0.25 ? ' 📈' : x.ult3 - x.prev3 <= -0.25 ? ' 📉' : ' ➡️') : '';
          return `<div class="seg-asig"><strong>${c.icono} ${c.nombre}</strong><small>${x.acierto !== null ? `${Math.round(x.acierto * 100)} % de acierto · ` : ''}${x.nSims ? `media simulacros ${fmtNota(x.ult3)}${tend}` : 'sin simulacros'} · ${x.dias === null ? 'sin empezar' : x.dias === 0 ? 'hoy' : x.dias === 1 ? 'ayer' : `hace ${x.dias} días`}</small></div>`; }).join('')}
      </div>
      <div class="card"><h3>Temas que más te cuestan</h3>
        ${S.temas.length ? S.temas.slice(0, 5).map(t => `<button class="seg-tema" data-tt="${t.id}|${t.t}"><span>${ASIGNATURAS[t.id].icono} ${esc(t.nombre)}</span><b class="${t.pct < 0.5 ? 'ko' : t.pct < 0.7 ? '' : 'ok'}">${Math.round(t.pct * 100)} %</b></button>`).join('') : '<p class="muted">Responde algunas preguntas más y te diré qué temas reforzar.</p>'}
      </div>
      <div class="card"><h3>Tus hábitos</h3>
        ${modosOrd.length ? `<p>Tu modo favorito: <b>${MODOS_TXT[modosOrd[0][0]] || modosOrd[0][0]}</b>.${modosOrd.length > 1 ? ` El que menos usas: ${MODOS_TXT[modosOrd[modosOrd.length - 1][0]] || modosOrd[modosOrd.length - 1][0]}.` : ''}</p>` : '<p class="muted">Aún no hay datos.</p>'}
        ${S.hora !== null ? `<p>Sueles estudiar <b>${franja(S.hora)}</b> (sobre las ${S.hora}:00).</p>` : ''}
        <p>Mejor racha: <b>${r.mejor} día${r.mejor === 1 ? "" : "s"}</b>.</p>
      </div>
      <p class="muted small center">Todo esto se calcula y se guarda solo en tu móvil.</p>`;
    bindTips(app());
    app().querySelectorAll('[data-sa]').forEach(b => b.onclick = () => { state.segAsig = b.dataset.sa; const y = window.scrollY; renderSeguimiento(); window.scrollTo(0, y); });
    app().querySelectorAll('[data-tt]').forEach(b => b.onclick = () => { const [id, t] = b.dataset.tt.split('|'); state.subject = id; startTest(id, 'tema', t); });
  }

  // ---------- NAVEGACIÓN ----------
  const state = { view: 'home', subject: null, test: null, timer: null };
  const history = [];

  function go(view, params = {}, push = true) {
    if (push && state.view !== view) history.push({ view: state.view, subject: state.subject });
    Object.assign(state, params, { view });
    render();
    window.scrollTo(0, 0);
  }
  async function back() {
    if (state.view === 'test' && !(await ask(state.test.mode === 'diario' ? '¿Salir del reto? Perderás el intento de hoy.' : '¿Salir del test? Se perderá el progreso.', 'Salir'))) return;
    const eraDiario = state.view === 'test' && state.test.mode === 'diario';
    if (state.view === 'flash' && state.flash.anki) comprobarLogros(); // lo repasado ya está guardado
    stopTimer();
    const prev = history.pop() || { view: 'home' };
    Object.assign(state, prev);
    if (state.view === 'test' || state.view === 'results') { state.view = 'subject'; }
    if (state.view === 'flash') { state.view = 'deck'; }
    if (eraDiario) { state.view = 'ranking'; state.subject = null; }
    render();
  }

  function render() {
    const v = state.view;
    if (actualizacionPendiente && !['test', 'flash'].includes(v)) setTimeout(aplicarActualizacion, 400);
    $('#btn-back').classList.toggle('hidden', ['home', 'estudiar', 'logros', 'settings', 'soon', 'ranking', 'diariofin'].includes(v));
    const cfg = state.subject && ASIGNATURAS[state.subject];
    $('#header-title').textContent = (v === 'home' || !cfg) ? 'EnferTest' : cfg.nombre;
    document.documentElement.style.setProperty('--subject-color', cfg ? cfg.color : 'var(--primary)');
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === v || (v === 'soon' && b.dataset.view === state.soon) || (b.dataset.view === 'home' && ['subject', 'stats', 'results'].includes(v))));
    $('#bottom-nav').classList.toggle('hidden', v === 'test' || v === 'flash');
    if (v === 'estudiar') $('#header-title').textContent = 'Estudiar';
    if (v === 'logros') $('#header-title').textContent = 'Logros';
    if (v === 'seguimiento') $('#header-title').textContent = 'Mi seguimiento';
    if (['ranking', 'diariofin', 'ayer'].includes(v)) { $('#header-title').textContent = 'Reto diario'; document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.view === 'ranking')); }
    document.querySelectorAll('.nav-btn').forEach(b => { if (['deck', 'flash'].includes(v)) b.classList.toggle('active', b.dataset.view === 'estudiar'); });
    ({ home: renderHome, subject: renderSubject, test: renderTest, results: renderResults, stats: renderStats, settings: renderSettings, soon: renderSoon, estudiar: renderEstudiar, deck: renderDeck, flash: renderFlash, logros: renderLogros, ranking: renderRanking, diariofin: renderDiarioFin, ayer: renderAyer, seguimiento: renderSeguimiento })[v]();
  }

  // ---------- INICIO ----------
  function renderHome() {
    const cards = Object.entries(ASIGNATURAS).map(([id, c]) => {
      const d = dominio(id);
      const pct = d.total ? Math.round((d.dominadas / d.total) * 100) : 0;
      const last = Store.subj(id).attempts.filter(a => a.mode === 'simulacro').slice(-1)[0];
      return `
        <button class="subject-card" data-subject="${id}" style="--c:${c.color}">
          <span class="subject-icon">${c.icono}</span>
          <span class="subject-info">
            <strong>${c.nombre}</strong>
            <small>${d.total} preguntas · examen de ${c.preguntas}</small>
            <span class="mini-bar"><span style="width:${pct}%"></span></span>
          </span>
          <span class="subject-side">${last ? `<b>${fmtNota(last.score)}</b><small>último</small>` : `<small>${pct}%</small>`}</span>
        </button>`;
    }).join('');
    const r = rachas();
    app().innerHTML = `
      <section class="hero">
        <div><h2>¡Hola! ¿Qué estudiamos hoy?</h2>
        <p>Elige una asignatura para hacer simulacros, repasar o atacar tus fallos.</p></div>
        ${r.actual ? `<span class="streak-pill" title="Días seguidos estudiando">🔥 ${r.actual}</span>` : ''}
      </section>
      ${cuentaAtrasHTML()}
      ${asistenteHTML()}
      <div class="subject-list">${cards}</div>`;
    bindAsistente();
    app().querySelectorAll('[data-subject]').forEach(b => b.onclick = () => go('subject', { subject: b.dataset.subject }));
  }

  // ---------- MENÚ DE ASIGNATURA ----------
  // ---------- PEGATINAS ----------
  // Una pegatina por cada logro de la asignatura; las ganadas se pegan en la cabecera y en el álbum
  function pegatinas(id) {
    const m = medallas(id), out = [];
    m.rows.forEach(r => [1, 2, 3].forEach(l => out.push({ key: `${id}_${r.key}_${l}`, img: r.img, name: `${r.name} · ${TIER[l - 1]}`, tier: TIER_COL[l - 1], ok: r.level >= l })));
    especiales(id).forEach(e => out.push({ key: `${id}_x_${e.k}`, img: e.img, name: e.name, ok: e.ok }));
    out.push({ key: `${id}_superate`, img: 'icons/logros/superate.svg', name: '¡Supérate!', ok: m.superate });
    out.push({ key: `${id}_platino`, img: 'icons/logros/platino.svg', name: 'Platino', ok: m.platino, big: true });
    return out;
  }
  const rnd01 = str => (semilla(str) % 1000) / 1000; // posición/giro estable para cada pegatina
  function stickerHTML(p, extra = '') {
    const rot = Math.round(rnd01(p.key + 'r') * 36 - 18);
    return `<button class="sticker ${p.big ? 'big' : ''} ${extra}" style="--rot:${rot}deg" data-stk="${esc(p.name)}" aria-label="Pegatina: ${esc(p.name)}"><img src="${p.img}" alt="">${p.tier ? `<i style="background:${p.tier}"></i>` : ''}</button>`;
  }
  // Huecos de la cabecera donde se pegan (top/left en %, por orden de importancia)
  const SLOTS = [[-16, 50], [-10, 88], [-12, 12], [-6, 70], [-14, 31], [-4, 93], [-8, 59], [-12, 8], [-2, 22], [-10, 79]]; // top en px, left en %
  function stickersCabecera(id) {
    const gan = pegatinas(id).filter(p => p.ok);
    // las mejores primero: platino, especiales y oros
    gan.sort((a, b) => (b.big ? 3 : 0) + (b.tier === TIER_COL[2] ? 2 : 0) + (b.key.includes('_x_') ? 1 : 0) - ((a.big ? 3 : 0) + (a.tier === TIER_COL[2] ? 2 : 0) + (a.key.includes('_x_') ? 1 : 0)));
    const vistos = Store.data.stickersSeen ??= {};
    const html = gan.slice(0, SLOTS.length).map((p, i) => {
      const nuevo = !vistos[p.key]; vistos[p.key] = 1;
      return stickerHTML(p, nuevo ? 'nuevo' : '').replace('style="', `style="top:${SLOTS[i][0]}px;left:${SLOTS[i][1]}%;animation-delay:${i * 0.12}s;`);
    }).join('');
    Store.save();
    return html;
  }
  function albumHTML(id) {
    const ps = pegatinas(id), n = ps.filter(p => p.ok).length;
    return `<section class="card album">
      <div class="album-head"><h3>Álbum de pegatinas</h3><span class="badge">${n} / ${ps.length}</span></div>
      <div class="album-grid">${ps.map(p => p.ok ? stickerHTML(p) : `<span class="sticker-hueco" title="${esc(p.name)}">?</span>`).join('')}</div>
      ${n === 0 ? '<p class="muted small center">Consigue logros de esta asignatura para llenar el álbum.</p>' : ''}
    </section>`;
  }
  function bindStickers() {
    app().querySelectorAll('[data-stk]').forEach(b => b.onclick = () => toast(`<b>${b.dataset.stk}</b>`));
  }

  function renderSubject() {
    const id = state.subject, cfg = ASIGNATURAS[id], d = dominio(id);
    const qs = preguntasDe(id);
    const nSim = Math.min(cfg.preguntas, qs.length);
    const temas = temasDe(id);
    const sims = Store.subj(id).attempts.filter(a => a.mode === 'simulacro');
    const best = sims.length ? Math.max(...sims.map(a => a.score)) : null;
    const noVistas = d.total - d.vistas;

    app().innerHTML = `
      ${(() => { const st = stickersCabecera(id); return `<section class="subject-head ${st ? 'con-pegatinas' : ''}" style="--c:${cfg.color}">
        <div class="sticker-layer">${st}</div>`; })()}
        <span class="subject-icon big">${cfg.icono}</span>
        <div class="kpis">
          <div><b>${d.total}</b><small>preguntas</small></div>
          <div><b>${d.dominadas}</b><small>dominadas</small></div>
          <div><b>${best !== null ? fmtNota(best) : '–'}</b><small>mejor nota</small></div>
        </div>
      </section>
      ${(() => { const ex = examenes().find(x => x.id === id); if (!ex) return ''; const r = ritmo(id, ex.dias);
        return `<p class="exam-badge" style="--c:${cfg.color}">📅 Examen ${txtDias(ex.dias)} · ${fmtFechaEx(ex.ts)}${ex.dias > 0 && r.falta ? ` · ritmo: ~${r.porDia} preguntas/día` : ''}</p>`; })()}

      <div class="mode-list">
        <button class="mode-card primary" data-mode="simulacro">
          <span class="mode-icon">📝</span>
          <span><strong>Simulacro de examen</strong>
          <small>${nSim} preguntas · ${cfg.opciones} opciones · ${cfg.penalizacion} mal restan 1 bien · con tiempo</small>
          ${qs.length < cfg.preguntas ? `<small class="warn">De momento hay ${qs.length} preguntas de las ${cfg.preguntas} del examen real.</small>` : ''}</span>
        </button>
        <button class="mode-card" data-mode="diario">
          <span class="mode-icon">🥇</span>
          <span><strong>Reto diario y ranking</strong><small>${miDiario(id)?.aciertos !== undefined ? `Hoy: ${miDiario(id).puntos} puntos · mira tu puesto` : miDiario(id) ? 'Intento de hoy perdido · mira el ranking' : '20 preguntas iguales para toda la clase · 1 intento al día'}</small></span>
        </button>
        <button class="mode-card" data-mode="repaso">
          <span class="mode-icon">⚡</span>
          <span><strong>Repaso rápido</strong><small>${Math.min(REPASO_RAPIDO, qs.length)} preguntas al azar con corrección al momento</small></span>
        </button>
        <button class="mode-card" data-mode="fallos" ${d.fallos ? '' : 'disabled'}>
          <span class="mode-icon">🎯</span>
          <span><strong>Mis fallos</strong><small>${d.fallos ? `${d.fallos} preguntas que fallaste la última vez` : 'Aún no tienes fallos guardados'}</small></span>
        </button>
        <button class="mode-card" data-mode="nuevas" ${noVistas ? '' : 'disabled'}>
          <span class="mode-icon">✨</span>
          <span><strong>Preguntas sin ver</strong><small>${noVistas ? `${noVistas} preguntas que todavía no has hecho` : '¡Ya las has visto todas!'}</small></span>
        </button>
        <button class="mode-card" data-mode="custom">
          <span class="mode-icon">🎛️</span>
          <span><strong>Test por temas o personalizado</strong><small>Tú eliges temas, nº de preguntas y tiempo</small></span>
        </button>
        ${favsDe(id).length ? `
        <button class="mode-card" data-mode="favoritas">
          <span class="mode-icon">⭐</span>
          <span><strong>Mis favoritas</strong><small>${favsDe(id).length} preguntas marcadas con la estrella</small></span>
        </button>` : ''}
        <button class="mode-card" data-mode="deck">
          <span class="mode-icon">🃏</span>
          <span><strong>Flashcards y Anki</strong><small>${ankiEstado(id).total} tarjetas${ankiEstado(id).pend.length ? ` · ${ankiEstado(id).pend.length} pendientes hoy` : ''}</small></span>
        </button>
        <button class="mode-card" data-mode="stats">
          <span class="mode-icon">📈</span>
          <span><strong>Mi progreso</strong><small>Historial de simulacros y dominio del temario</small></span>
        </button>
      </div>
      <p class="assistant-tip card"><span id="tip-txt">💡 ${esc(consejoDe(id))}</span> <button class="link-btn" id="btn-tip">Otro ↻</button></p>
      ${albumHTML(id)}
      <div id="modal-root"></div>`;
    bindStickers();
    $('#btn-tip').onclick = () => { $('#tip-txt').textContent = '💡 ' + consejoDe(id); };

    app().querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
      const m = b.dataset.mode;
      if (m === 'stats') return go('stats');
      if (m === 'deck') return go('deck');
      if (m === 'diario') return go('ranking', { rk: { asig: id, tipo: 'dia', off: 0 }, subject: null }, false);
      if (m === 'tema') return showTemaPicker(id, temas);
      if (m === 'custom') return showCustom(id);
      startTest(id, m);
    });
  }

  function showTemaPicker(id, temas) {
    const qs = preguntasDe(id), st = Store.subj(id).q;
    $('#modal-root').innerHTML = `
      <div class="modal"><div class="modal-content">
        <h3>Elige un tema</h3>
        <div class="tema-list">${temas.map((nombre, i) => {
          const t = String(i + 1), tq = qs.filter(q => q.t === t);
          const ok = tq.filter(q => st[q.id] && st[q.id].last === 1).length;
          return `<button class="tema-row" data-t="${t}" ${tq.length ? '' : 'disabled'}>
            <span class="tema-num">${t}</span>
            <span class="tema-name">${esc(nombre)}<small>${tq.length ? `${tq.length} preguntas${ok ? ` · ${ok} acertadas` : ''}` : 'Aún sin preguntas'}</small></span>
          </button>`;
        }).join('')}</div>
        <button class="btn outline full" id="close-modal">Cancelar</button>
      </div></div>`;
    $('#close-modal').onclick = () => $('#modal-root').innerHTML = '';
    $('#modal-root').querySelectorAll('[data-t]').forEach(b => b.onclick = () => startTest(id, 'tema', b.dataset.t));
  }

  // ---------- CUENTA ATRÁS DE EXÁMENES ----------
  // Fechas de los exámenes (hora de España). Tras el último, todo esto se oculta solo.
  const EXAMENES = {
    obstetricia: '2027-01-08T10:00:00+01:00',
    gestion: '2027-01-13T10:00:00+01:00',
    etica: '2027-01-15T10:00:00+01:00',
    psiquiatria: '2027-01-20T16:00:00+01:00',
    clinica_iii: '2027-01-22T16:00:00+01:00'
  };
  const FIN_EXAMENES = Math.max(...Object.values(EXAMENES).map(f => Date.parse(f))) + 3 * 3600e3;
  const diasHasta = ts => { const a = new Date(), b = new Date(ts); a.setHours(0, 0, 0, 0); b.setHours(0, 0, 0, 0); return Math.round((b - a) / 864e5); };
  function examenes() {
    if (Date.now() > FIN_EXAMENES) return [];
    return Object.entries(EXAMENES).map(([id, f]) => ({ id, ts: Date.parse(f), dias: diasHasta(Date.parse(f)) }))
      .filter(x => x.ts + 3 * 3600e3 > Date.now()).sort((a, b) => a.ts - b.ts);
  }
  const fmtFechaEx = ts => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'numeric', hour: 'numeric', minute: '2-digit', hour12: false }).formatToParts(new Date(ts)).map(x => [x.type, x.value]));
    return `${p.day} ${MESES[+p.month - 1].slice(0, 3)} · ${+p.hour}:${p.minute}`;
  };
  const txtDias = n => n <= 0 ? '¡hoy!' : n === 1 ? 'mañana' : `en ${n} días`;
  function ritmo(id, dias) {
    const d = dominio(id), falta = d.total - d.dominadas;
    return { falta, porDia: Math.ceil(falta / Math.max(1, dias)) };
  }
  function cuentaAtrasHTML() {
    const ex = examenes();
    if (!ex.length) return '';
    const p = ex[0], c = ASIGNATURAS[p.id], r = ritmo(p.id, p.dias);
    return `<section class="card countdown" style="--c:${c.color}">
      <div class="cd-main"><span class="cd-num"><b>${Math.max(0, p.dias)}</b><small>${p.dias === 1 ? 'día' : 'días'}</small></span>
        <div><small class="muted">Próximo examen</small><strong>${c.icono} ${c.nombre}</strong><small>${fmtFechaEx(p.ts)} · ${txtDias(p.dias)}</small>
        ${p.dias > 0 && r.falta ? `<small class="cd-ritmo">Ritmo: unas <b>${r.porDia} preguntas al día</b> para dominarla</small>` : ''}</div></div>
      ${ex.length > 1 ? `<div class="cd-rest">${ex.slice(1).map(x => `<span style="--c:${ASIGNATURAS[x.id].color}">${ASIGNATURAS[x.id].icono} ${x.dias} d</span>`).join('')}</div>` : ''}
    </section>`;
  }

  // ---------- FAVORITAS ----------
  const esFav = id => !!(Store.data.favs && Store.data.favs[id]);
  function toggleFav(id) {
    const f = Store.data.favs ??= {};
    if (f[id]) delete f[id]; else f[id] = Date.now();
    Store.save();
    return !!f[id];
  }
  const favsDe = asig => preguntasDe(asig).filter(q => esFav(q.id));
  const starHTML = id => `<button class="q-star ${esFav(id) ? 'on' : ''}" data-star="${id}" aria-label="${esFav(id) ? 'Quitar de favoritas' : 'Añadir a favoritas'}" title="Favorita">${esFav(id) ? '★' : '☆'}</button>`;
  function bindStars(root = app()) {
    root.querySelectorAll('[data-star]').forEach(b => b.onclick = e => {
      e.stopPropagation();
      const on = toggleFav(b.dataset.star);
      b.classList.toggle('on', on); b.textContent = on ? '★' : '☆';
      b.setAttribute('aria-label', on ? 'Quitar de favoritas' : 'Añadir a favoritas');
      toast(on ? '⭐ <b>Añadida a favoritas</b>' : 'Quitada de favoritas');
    });
  }

  // ---------- TEST PERSONALIZADO ----------
  function showCustom(id) {
    const cfg = ASIGNATURAS[id], qs = preguntasDe(id), temas = temasDe(id);
    const prev = Store.data.custom?.[id] || {};
    const sel = new Set(prev.temas || []);
    $('#modal-root').innerHTML = `
      <div class="modal"><div class="modal-content custom">
        <h3>🎛️ Test personalizado</h3>
        <p class="muted small">Elige los temas (o ninguno para todos), cuántas preguntas y cuánto tiempo.</p>
        <h4>Temas</h4>
        <div class="tema-checks">${temas.map((n, i) => { const t = String(i + 1), k = qs.filter(q => q.t === t).length;
          return k ? `<label class="tema-check"><input type="checkbox" value="${t}" ${sel.has(t) ? 'checked' : ''}><span><b>${t}</b> ${esc(n)} <small>(${k})</small></span></label>` : ''; }).join('')}</div>
        <label class="setting"><span>Solo mis favoritas ⭐ <small>(${favsDe(id).length})</small></span><input type="checkbox" id="cu-fav" ${prev.fav ? 'checked' : ''} ${favsDe(id).length ? '' : 'disabled'}></label>
        <label class="setting"><span>Solo las que he fallado</span><input type="checkbox" id="cu-fall" ${prev.fall ? 'checked' : ''}></label>
        <h4>Número de preguntas</h4>
        <div class="seg" id="cu-n">${[10, 20, 40, cfg.preguntas, 0].filter((v, i, a) => a.indexOf(v) === i).map(v => `<button data-v="${v}" class="${(prev.n ?? 20) === v ? 'active' : ''}">${v || 'Todas'}</button>`).join('')}</div>
        <h4>Tiempo</h4>
        <div class="seg" id="cu-t">${[0, 15, 30, 60, 90].map(v => `<button data-v="${v}" class="${(prev.t ?? 0) === v ? 'active' : ''}">${v ? v + "'" : 'Libre'}</button>`).join('')}</div>
        <h4>Corrección</h4>
        <div class="seg" id="cu-c"><button data-v="1" class="${prev.fb !== false ? 'active' : ''}">Al momento</button><button data-v="0" class="${prev.fb === false ? 'active' : ''}">Al final</button></div>
        <p class="muted small center mt" id="cu-info"></p>
        <div class="row mt"><button class="btn outline" id="cu-cancel">Cancelar</button><button class="btn primary" id="cu-go">Empezar</button></div>
      </div></div>`;
    const root = $('#modal-root');
    const opts = () => ({
      temas: [...root.querySelectorAll('.tema-check input:checked')].map(i => i.value),
      fav: $('#cu-fav').checked, fall: $('#cu-fall').checked,
      n: +root.querySelector('#cu-n .active').dataset.v, t: +root.querySelector('#cu-t .active').dataset.v,
      fb: root.querySelector('#cu-c .active').dataset.v === '1'
    });
    const pool = o => {
      const st = Store.subj(id).q;
      return qs.filter(q => (!o.temas.length || o.temas.includes(q.t)) && (!o.fav || esFav(q.id)) && (!o.fall || (st[q.id] && st[q.id].last === 0)));
    };
    const info = () => { const o = opts(), p = pool(o).length, n = o.n ? Math.min(o.n, p) : p;
      $('#cu-info').textContent = p ? `${n} preguntas${o.t ? ` · ${o.t} minutos` : ''}${o.fb ? '' : ' · corrección al final'}` : 'No hay preguntas con esos filtros';
      $('#cu-go').disabled = !p; };
    root.querySelectorAll('.seg button').forEach(b => b.onclick = () => { b.parentElement.querySelectorAll('button').forEach(x => x.classList.remove('active')); b.classList.add('active'); info(); });
    root.querySelectorAll('input').forEach(i => i.onchange = info);
    $('#cu-cancel').onclick = () => root.innerHTML = '';
    $('#cu-go').onclick = () => {
      const o = opts(); (Store.data.custom ??= {})[id] = o; Store.save();
      const p = shuffle(pool(o)), questions = o.n ? p.slice(0, o.n) : p;
      root.innerHTML = '';
      const unTema = o.temas.length === 1 && !o.fav && !o.fall && !o.n ? o.temas[0] : null; // equivale a "test por tema" (cuenta para logros)
      iniciarTest(id, unTema ? 'tema' : 'personalizado', questions, { feedback: o.fb, limite: o.t * 60, tema: unTema });
    };
    info();
  }

  // Arranque común de un test con preguntas ya elegidas
  function iniciarTest(id, mode, questions, { feedback = true, limite = 0, tema = null, reto = null } = {}) {
    if (!questions.length) return;
    state.subject = id;
    state.test = { subject: id, mode, tema, feedback, limite, reto, questions, answers: Array(questions.length).fill(null), checked: Array(questions.length).fill(false), idx: 0, seconds: 0 };
    stopTimer();
    state.timer = setInterval(() => {
      const t = state.test; t.seconds++;
      const el = $('#timer'); if (el) el.textContent = fmtTime(t.limite ? Math.max(0, t.limite - t.seconds) : t.seconds);
      if (t.limite && t.seconds >= t.limite) { document.querySelectorAll('.modal').forEach(m => m.remove()); toast('⏰ <b>Se acabó el tiempo</b>'); finishTest(); }
    }, 1000);
    go('test');
  }

  // ---------- RETAR A UN AMIGO ----------
  // El enlace lleva la asignatura, las preguntas (por número) y la nota de quien reta. Nada pasa por el servidor.
  const numId = id => parseInt(id.split('-').pop(), 10);
  function enlaceReto(t, r) {
    const nums = t.questions.map(q => numId(q.id).toString(36)).join('.');
    const nombre = (Store.data.nombre || '').slice(0, 20);
    const datos = [t.subject, nums, Math.round(r.score * 100), r.time, encodeURIComponent(nombre), t.feedback ? 1 : 0].join('~');
    return `${location.origin}${location.pathname}#reto=${datos}`;
  }
  async function retar(t, r) {
    const url = enlaceReto(t, r), cfg = ASIGNATURAS[t.subject];
    const texto = `🤝 Te reto en EnferTest: ${t.questions.length} preguntas de ${cfg.nombre}. Yo he sacado un ${fmtNota(r.score)}. ¿Me superas?`;
    if (navigator.share) { try { await navigator.share({ title: 'Reto EnferTest', text: texto, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    window.open(`https://wa.me/?text=${encodeURIComponent(texto + ' ' + url)}`, '_blank');
  }
  async function comprobarReto() {
    const m = location.hash.match(/^#reto=(.+)$/);
    if (!m) return;
    history.replaceState ? window.history.replaceState(null, '', location.pathname) : (location.hash = '');
    const [asig, nums, nota, tiempo, nombre, fb] = m[1].split('~');
    const cfg = ASIGNATURAS[asig];
    if (!cfg) return;
    const mapa = new Map(BANCO.map(q => [numId(q.id), q]));
    const questions = nums.split('.').map(n => mapa.get(parseInt(n, 36))).filter(q => q && q.a === asig);
    if (!questions.length) return;
    const quien = decodeURIComponent(nombre || '') || 'Alguien';
    const reto = { quien, nota: +nota / 100, tiempo: +tiempo };
    if (!(await ask(`🤝 ${quien} te reta: ${questions.length} preguntas de ${cfg.nombre}. Sacó un ${fmtNota(reto.nota)}. ¿Aceptas el reto?`, '¡Acepto!', 'Ahora no'))) return;
    iniciarTest(asig, 'reto', questions, { feedback: fb === '1', reto });
  }

  // ---------- REPORTAR PREGUNTA ----------
  const MOTIVOS = { respuesta: 'La respuesta correcta está mal', confusa: 'La pregunta es confusa', errata: 'Tiene una errata', repetida: 'Está repetida', otro: 'Otro motivo' };
  function reportar(qid) {
    const d = document.createElement('div');
    d.className = 'modal';
    d.innerHTML = `<div class="modal-content">
      <h3>🚩 Reportar pregunta</h3>
      <p class="muted small">Avisa si ves algo raro y se revisará. Gracias por ayudar a mejorar la app.</p>
      <div class="motivos">${Object.entries(MOTIVOS).map(([k, v], i) => `<label class="tema-check"><input type="radio" name="motivo" value="${k}" ${i === 0 ? 'checked' : ''}><span>${v}</span></label>`).join('')}</div>
      <textarea id="rep-txt" maxlength="500" rows="3" placeholder="Opcional: cuéntalo (p. ej. «según el temario la correcta es la C»)"></textarea>
      <div class="row mt"><button class="btn outline" data-c>Cancelar</button><button class="btn primary" data-s>Enviar</button></div>
    </div>`;
    d.addEventListener('click', async e => {
      if (e.target === d || e.target.closest('[data-c]')) return d.remove();
      if (!e.target.closest('[data-s]')) return;
      const rep = { pregunta: qid, motivo: d.querySelector('input[name=motivo]:checked').value, comentario: d.querySelector('#rep-txt').value.trim().slice(0, 500), nombre: (Store.data.nombre || '').slice(0, 20) || null, device: Store.data.device };
      d.remove();
      const ok = await Ranking.reportar(rep);
      if (!ok) { (Store.data.reportesPend ??= []).push(rep); Store.save(); }
      (Store.data.reportados ??= {})[qid] = 1; Store.save();
      toast(ok ? '🚩 <b>Reporte enviado</b><small>¡Gracias!</small>' : '🚩 <b>Reporte guardado</b><small>Se enviará cuando haya conexión</small>');
    });
    document.body.appendChild(d);
  }
  async function enviarReportesPendientes() {
    const p = Store.data.reportesPend;
    if (!p || !p.length || !navigator.onLine) return;
    const quedan = [];
    for (const r of p) if (!(await Ranking.reportar(r))) quedan.push(r);
    Store.data.reportesPend = quedan; Store.save();
  }
  function bindReport(root = app()) {
    root.querySelectorAll('[data-rep]').forEach(b => b.onclick = e => { e.stopPropagation(); reportar(b.dataset.rep); });
  }

  // ---------- RECORDATORIO DIARIO (evento en el calendario del móvil) ----------
  function descargarRecordatorio(hora) {
    const [h, m] = hora.split(':').map(Number), hoyD = new Date();
    const p = n => String(n).padStart(2, '0');
    const inicio = `${hoyD.getFullYear()}${p(hoyD.getMonth() + 1)}${p(hoyD.getDate())}T${p(h)}${p(m)}00`;
    const fin = `${hoyD.getFullYear()}${p(hoyD.getMonth() + 1)}${p(hoyD.getDate())}T${p(h)}${p(Math.min(59, m + 15))}00`;
    const url = `${location.origin}${location.pathname}`;
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//EnferTest//ES', 'BEGIN:VEVENT', `UID:enfertest-${Date.now()}@enfertest`,
      `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`, `DTSTART:${inicio}`, `DTEND:${fin}`, 'RRULE:FREQ=DAILY',
      'SUMMARY:📚 EnferTest: ¡no pierdas la racha!', `DESCRIPTION:10 minutos de repaso y tarjetas pendientes. ${url}`, `URL:${url}`,
      'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:EnferTest: toca estudiar', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const blob = new Blob([ics], { type: 'text/calendar' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'recordatorio-enfertest.ics';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    Store.data.recordatorio = hora; Store.save();
    toast('🔔 <b>Recordatorio creado</b><small>Ábrelo y pulsa "Añadir" en tu calendario</small>');
  }

  // ---------- NOTIFICACIONES (Web Push) ----------
  const esIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const instalada = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const pushPosible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && Ranking.online;
  function claveVapid() {
    const b = (VAPID_PUBLIC + '='.repeat((4 - VAPID_PUBLIC.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/');
    return Uint8Array.from(atob(b), c => c.charCodeAt(0));
  }
  async function suscripcionActual() {
    const reg = await navigator.serviceWorker.ready;
    return reg.pushManager.getSubscription();
  }
  async function activarNotificaciones(hora) {
    if (Notification.permission === 'denied') {
      toast('🔕 <b>Notificaciones bloqueadas</b><small>Actívalas en los ajustes del móvil para esta app y vuelve a intentarlo</small>'); return false;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast('🔕 <b>No se activaron</b><small>Hace falta pulsar "Permitir"</small>'); return false; }
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveVapid() });
      await Ranking.suscribir(sub, hora);
      Store.data.notif = { on: true, hora }; Store.save();
      toast(`🔔 <b>Notificaciones activadas</b><small>Te avisaremos cada día a las ${hora}:00</small>`);
      return true;
    } catch (e) {
      toast('⚠️ <b>No se pudo activar</b><small>Revisa la conexión e inténtalo otra vez</small>'); return false;
    }
  }
  async function desactivarNotificaciones() {
    try {
      const sub = await suscripcionActual();
      if (sub) { await Ranking.quitarSuscripcion(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
    } catch { /* nada */ }
    Store.data.notif = { on: false, hora: (Store.data.notif || {}).hora || 20 }; Store.save();
    toast('🔕 Notificaciones desactivadas');
  }
  // Al abrir la app: si estaban activadas, renueva la suscripción en el servidor (puede cambiar con el tiempo)
  async function refrescarNotificaciones() {
    const n = Store.data.notif;
    if (!n || !n.on || !pushPosible() || Notification.permission !== 'granted') return;
    try {
      const sub = await suscripcionActual();
      if (sub) await Ranking.suscribir(sub, n.hora);
      else { Store.data.notif.on = false; Store.save(); }
    } catch { /* sin conexión: ya se hará */ }
  }
  function notifCardHTML() {
    const n = Store.data.notif || { on: false, hora: 20 };
    const horas = Array.from({ length: 17 }, (_, i) => i + 7).map(h => `<option value="${h}" ${h === n.hora ? 'selected' : ''}>${h}:00</option>`).join('');
    const calendario = `<details class="mt"><summary class="muted">¿Prefieres una alarma en el calendario?</summary>
        <label class="setting"><span>Hora</span><input type="time" id="rec-hora" value="${Store.data.recordatorio || '20:00'}"></label>
        <button class="btn outline full mt" id="btn-rec">Añadir al calendario</button></details>`;
    let cuerpo;
    if (!pushPosible() && !(esIOS && !instalada())) {
      cuerpo = `<p class="muted">Este navegador no admite notificaciones. Puedes crear una alarma diaria en el calendario.</p>${calendario.replace('<details class="mt">', '<details class="mt" open>')}`;
    } else if (esIOS && !instalada()) {
      cuerpo = `<p class="muted">En iPhone y iPad las notificaciones solo funcionan con la app en la pantalla de inicio:</p>
        <ol class="pasos"><li>Pulsa <b>Compartir</b> <span aria-hidden="true">⬆️</span> abajo en Safari.</li><li>Elige <b>Añadir a pantalla de inicio</b>.</li><li>Abre EnferTest desde el icono y vuelve aquí.</li></ol>${calendario}`;
    } else if (n.on) {
      cuerpo = `<p class="muted">✅ Activadas. Te llegará un aviso cada día con lo que falta para el próximo examen.</p>
        <label class="setting"><span>Hora</span><select id="notif-hora">${horas}</select></label>
        <button class="btn outline full mt" id="btn-notif-test">Enviar una de prueba</button>
        <button class="btn outline full mt" id="btn-notif-off">Desactivar</button>`;
    } else {
      cuerpo = `<p class="muted">Recibe un aviso al día para no perder la racha, con la cuenta atrás del próximo examen.</p>
        <label class="setting"><span>Hora</span><select id="notif-hora">${horas}</select></label>
        <button class="btn primary full mt" id="btn-notif-on">🔔 Activar notificaciones</button>${calendario}`;
    }
    return `<div class="card" id="card-notif"><h3>🔔 Recordatorio diario</h3>${cuerpo}</div>`;
  }
  function bindNotif() {
    const hora = () => Number(($('#notif-hora') || {}).value || 20);
    const rec = $('#btn-rec'); if (rec) rec.onclick = () => descargarRecordatorio($('#rec-hora').value || '20:00');
    const on = $('#btn-notif-on');
    if (on) on.onclick = async () => { on.disabled = true; await activarNotificaciones(hora()); renderSettings(); };
    const off = $('#btn-notif-off');
    if (off) off.onclick = async () => { await desactivarNotificaciones(); renderSettings(); };
    const sel = $('#notif-hora');
    if (sel && (Store.data.notif || {}).on) sel.onchange = async () => {
      try { const sub = await suscripcionActual(); if (sub) await Ranking.suscribir(sub, hora()); Store.data.notif.hora = hora(); Store.save(); toast(`🔔 Ahora a las ${hora()}:00`); }
      catch { toast('⚠️ Sin conexión, prueba otra vez'); }
    };
    const test = $('#btn-notif-test');
    if (test) test.onclick = async () => {
      test.disabled = true;
      const esc = t => String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
      try {
        const sub = await suscripcionActual();
        if (!sub) { toast('⚠️ <b>Este móvil no tiene suscripción</b><small>Desactiva y vuelve a activar las notificaciones</small>'); }
        else {
          const r = await Ranking.pruebaPush(sub.endpoint);
          toast(r.enviadas ? '📨 Enviada. Debería llegarte en unos segundos' : `⚠️ <b>No se pudo enviar</b><small>${esc((r.detalle || []).join(' · ') || 'sin detalle')}</small>`, 8000);
        }
      } catch (e) { toast(`⚠️ <b>No se pudo enviar</b><small>${esc(e.message || e)}</small>`, 8000); }
      test.disabled = false;
    };
  }

  // ---------- TEST ----------
  function startTest(id, mode, tema) {
    const cfg = ASIGNATURAS[id], st = Store.subj(id).q;
    let pool = preguntasDe(id);
    let n;
    if (mode === 'simulacro') n = cfg.preguntas;
    else if (mode === 'repaso') n = REPASO_RAPIDO;
    else if (mode === 'fallos') { pool = pool.filter(q => st[q.id] && st[q.id].last === 0); n = pool.length; }
    else if (mode === 'nuevas') { pool = pool.filter(q => !st[q.id]); n = Math.min(pool.length, REPASO_RAPIDO); }
    else if (mode === 'tema') { pool = pool.filter(q => q.t === tema); n = pool.length; }
    else if (mode === 'favoritas') { pool = pool.filter(q => esFav(q.id)); n = pool.length; }
    const questions = shuffle(pool).slice(0, n);
    if (!questions.length) return;
    state.test = {
      subject: id, mode, tema,
      feedback: mode !== 'simulacro', // corrección inmediata salvo en simulacro
      questions, answers: Array(questions.length).fill(null), checked: Array(questions.length).fill(false),
      idx: 0, seconds: 0
    };
    stopTimer();
    state.timer = setInterval(() => { state.test.seconds++; const t = $('#timer'); if (t) t.textContent = fmtTime(state.test.seconds); }, 1000);
    go('test');
  }
  function stopTimer() { if (state.timer) clearInterval(state.timer); state.timer = null; }

  const MODE_NAMES = { diario: 'Reto diario', reto: 'Reto de amigo', personalizado: 'Personalizado', favoritas: 'Favoritas', simulacro: 'Simulacro', repaso: 'Repaso rápido', fallos: 'Mis fallos', nuevas: 'Sin ver', tema: 'Por tema' };

  function renderTest() {
    const t = state.test, q = t.questions[t.idx], total = t.questions.length;
    const answered = t.answers.filter(a => a !== null).length;
    const sel = t.answers[t.idx], checked = t.checked[t.idx];
    const last = t.idx === total - 1;

    const opts = q.o.map((o, i) => {
      let cls = 'option';
      if (sel === i) cls += ' selected';
      if (checked) { if (i === q.c) cls += ' correct'; else if (sel === i) cls += ' wrong'; }
      return `<button class="${cls}" data-i="${i}" ${checked ? 'disabled' : ''}><span class="letter">${LETRAS[i]}</span><span>${esc(o)}</span></button>`;
    }).join('');

    let feedback = '';
    if (checked) {
      const ok = sel === q.c;
      feedback = `<div class="feedback ${ok ? 'ok' : 'ko'}">
        <strong>${ok ? '¡Correcto!' : sel === null ? 'En blanco' : 'Incorrecto'}</strong>
        ${ok ? '' : `<p>La respuesta correcta es la <b>${LETRAS[q.c]}</b>.</p>`}
        ${q.e ? `<p class="exp">${esc(q.e)}</p>` : ''}
        ${q.r ? `<p class="note">⚠️ ${esc(q.r)}</p>` : ''}
        <button class="link-btn rep-btn" data-rep="${q.id}">🚩 Reportar pregunta</button>
      </div>`;
    }

    let actions;
    if (t.feedback) {
      actions = !checked
        ? `<button class="btn primary full" id="btn-check" ${sel === null ? 'disabled' : ''}>Comprobar</button>`
        : `<button class="btn primary full" id="btn-next">${last ? 'Ver resultados' : 'Siguiente'}</button>`;
    } else {
      actions = `
        <div class="row">
          <button class="btn outline" id="btn-prev" ${t.idx === 0 ? 'disabled' : ''}>← Anterior</button>
          ${sel !== null ? '<button class="btn ghost" id="btn-clear">Dejar en blanco</button>' : ''}
          <button class="btn ${last ? 'danger' : 'primary'}" id="btn-next">${last ? 'Entregar' : 'Siguiente →'}</button>
        </div>
        ${!last ? '<button class="btn ghost full" id="btn-finish">Entregar examen</button>' : ''}`;
    }

    app().innerHTML = `
      <div class="test-top">
        <div class="test-meta">
          <span class="badge">${t.tema ? 'Tema ' + esc(t.tema) : MODE_NAMES[t.mode]}</span>
          <span class="badge">${t.idx + 1}/${total}</span>
          <span class="badge timer" id="timer">${fmtTime(t.mode === 'diario' ? Math.max(0, DIARIO.limite - t.seconds) : t.limite ? Math.max(0, t.limite - t.seconds) : t.seconds)}</span>
        </div>
        <div class="progress"><span style="width:${((t.feedback ? t.idx + (checked ? 1 : 0) : answered) / total) * 100}%"></span></div>
      </div>
      <div class="card question">
        <div class="q-top"><span class="q-source ${q.g ? 'gen' : 'exam'}">${q.g ? '📖 Del temario' : '📝 De examen'}</span>${starHTML(q.id)}</div>
        <h3>${esc(q.q)}</h3>
      </div>
      <div class="options">${opts}</div>
      ${feedback}
      <div class="test-actions">${actions}</div>
      ${!t.feedback ? `<div class="q-grid">${t.questions.map((_, i) => `<button class="q-dot ${t.answers[i] !== null ? 'done' : ''} ${i === t.idx ? 'current' : ''}" data-go="${i}">${i + 1}</button>`).join('')}</div>` : ''}`;

    bindStars(); bindReport();
    app().querySelectorAll('.option').forEach(b => b.onclick = () => {
      const i = +b.dataset.i;
      t.answers[t.idx] = (!t.feedback && t.answers[t.idx] === i) ? null : i;
      render();
    });
    app().querySelectorAll('[data-go]').forEach(b => b.onclick = () => { t.idx = +b.dataset.go; render(); });
    $('#btn-check')?.addEventListener('click', () => { t.checked[t.idx] = true; efecto(t.answers[t.idx] === q.c); render(); });
    $('#btn-prev')?.addEventListener('click', () => { t.idx--; render(); });
    $('#btn-clear')?.addEventListener('click', () => { t.answers[t.idx] = null; render(); });
    $('#btn-finish')?.addEventListener('click', () => confirmFinish());
    $('#btn-next')?.addEventListener('click', () => {
      if (last) return t.feedback ? finishTest() : confirmFinish();
      t.idx++; render();
    });
  }

  async function confirmFinish() {
    const t = state.test, blank = t.answers.filter(a => a === null).length;
    if (blank && !(await ask(`Tienes ${blank} pregunta${blank > 1 ? 's' : ''} en blanco. ¿Entregar igualmente?`, 'Entregar'))) return;
    finishTest();
  }

  function finishTest() {
    stopTimer();
    state.verTodas = false;
    if (state.test.mode === 'diario') return finishDaily();
    const t = state.test, cfg = ASIGNATURAS[t.subject], subj = Store.subj(t.subject);
    let correct = 0, wrong = 0, blank = 0;
    t.questions.forEach((q, i) => {
      const a = t.answers[i];
      const rec = subj.q[q.id] ??= { s: 0, ok: 0, w: 0, last: null };
      if (a === null) { blank++; return; }
      rec.s++;
      if (a === q.c) { correct++; rec.ok++; rec.last = 1; } else { wrong++; rec.w++; rec.last = 0; }
    });
    const total = t.questions.length;
    const score = calcNota(cfg, correct, wrong, total);
    const attempt = { mode: t.mode, date: Date.now(), score, correct, wrong, blank, total, time: t.seconds };
    const prevSims = subj.attempts.filter(a => a.mode === 'simulacro');
    attempt.record = t.mode === 'simulacro' && prevSims.length > 0 && score > Math.max(...prevSims.map(a => a.score));
    subj.attempts.push(attempt);
    registrar(t.subject, t.mode, correct + wrong);
    marcarDia();
    Store.save();
    t.result = attempt;
    go('results', {}, false);
    comprobarLogros();
  }

  // ---------- RESULTADOS ----------
  function renderResults() {
    const t = state.test, r = t.result, cfg = ASIGNATURAS[t.subject];
    const pass = r.score >= cfg.aprobado;
    const msg = r.score >= 9 ? '¡Sobresaliente! Vas a por todas 💪'
      : r.score >= 7 ? '¡Muy bien! Un par de repasos más y lo bordas.'
      : pass ? 'Aprobado. Repasa tus fallos para subir nota.'
      : 'Toca repasar. Usa "Mis fallos" para centrarte en lo que más cuesta.';
    const todas = t.questions.map((q, i) => ({ q, a: t.answers[i] }));
    const mistakes = todas.filter(x => x.a !== x.q.c);
    const verTodas = !!state.verTodas, lista = verTodas ? todas : mistakes;
    const reto = t.reto ? (() => { const gana = r.score > t.reto.nota + 1e-9, empate = Math.abs(r.score - t.reto.nota) < 1e-9;
      return `<div class="reto-vs"><div><small>${esc(t.reto.quien)}</small><b>${fmtNota(t.reto.nota)}</b></div><span>${gana ? '🏆' : empate ? '🤝' : '😅'}</span><div><small>Tú</small><b>${fmtNota(r.score)}</b></div></div>
        <p class="result-msg">${gana ? `¡Has ganado a ${esc(t.reto.quien)}!` : empate ? '¡Empate!' : `${esc(t.reto.quien)} gana esta vez. ¡Pídele la revancha!`}</p>`; })() : '';

    app().innerHTML = `
      <div class="card results">
        <p class="badge">${MODE_NAMES[t.mode]}</p>${reto}
        <div class="score ${pass ? 'pass' : 'fail'}"><span>${fmtNota(r.score)}</span><small>/10</small></div>
        ${r.record ? '<p class="record">🏆 ¡Nuevo récord personal!</p>' : ''}
        <p class="result-msg">${msg}</p>
        <div class="assistant-msg asis-res"><span class="assistant-avatar sm">🩺</span><p>${comentarioTest(t, r)}</p></div>
        <div class="stat-grid">
          <div><b class="ok">${r.correct}</b><small>Aciertos</small></div>
          <div><b class="ko">${r.wrong}</b><small>Fallos</small></div>
          <div><b>${r.blank}</b><small>En blanco</small></div>
          <div><b>${fmtTime(r.time)}</b><small>Tiempo</small></div>
        </div>
        ${cfg.penalizacion ? `<p class="hint">Nota = (aciertos − fallos/${cfg.penalizacion}) / ${r.total} × 10</p>` : ''}
        <div class="row mt">
          <button class="btn outline" id="btn-again">Repetir</button>
          <button class="btn primary" id="btn-done">Continuar</button>
        </div>
        <button class="btn ghost full" id="btn-retar">🤝 ${t.reto ? 'Pedir la revancha' : 'Retar a un amigo con estas preguntas'}</button>
      </div>
      <div class="review-head"><h3 class="section-title">Revisión (${lista.length})</h3>
        <div class="seg sm"><button class="${verTodas ? '' : 'active'}" data-vt="0">Fallos y blancas</button><button class="${verTodas ? 'active' : ''}" data-vt="1">Todas</button></div></div>
      <div class="review-list">
        ${lista.length ? lista.map(({ q, a }) => `
          <div class="card review ${a === q.c ? 'bien' : ''}">
            <div class="q-top"><p class="rq">${esc(q.q)}</p>${starHTML(q.id)}</div>
            ${a === q.c ? `<p class="ok">✓ ${LETRAS[q.c]}) ${esc(q.o[q.c])}</p>` : `${a !== null ? `<p class="ko">✗ ${LETRAS[a]}) ${esc(q.o[a])}</p>` : '<p class="muted">— En blanco</p>'}
            <p class="ok">✓ ${LETRAS[q.c]}) ${esc(q.o[q.c])}</p>`}
            ${q.e ? `<p class="exp">💡 ${esc(q.e)}</p>` : ''}
            ${q.r ? `<p class="note">⚠️ ${esc(q.r)}</p>` : ''}
            <button class="link-btn rep-btn" data-rep="${q.id}">🚩 Reportar</button>
          </div>`).join('') : '<p class="muted center">¡Sin fallos! 🎉</p>'}
      </div>`;
    bindStars(); bindReport();
    app().querySelectorAll('[data-vt]').forEach(b => b.onclick = () => { state.verTodas = b.dataset.vt === '1'; const y = window.scrollY; renderResults(); window.scrollTo(0, y); });
    $('#btn-retar').onclick = () => retar(t, r);
    $('#btn-again').onclick = () => (['simulacro', 'repaso', 'fallos', 'nuevas', 'favoritas'].includes(t.mode) || (t.mode === 'tema' && !t.limite))
      ? startTest(t.subject, t.mode, t.tema)
      : iniciarTest(t.subject, t.mode, shuffle(t.questions), { feedback: t.feedback, limite: t.limite, tema: t.tema, reto: t.reto });
    $('#btn-done').onclick = () => go('subject', { subject: t.subject }, false);
  }

  // ---------- PROGRESO ----------
  function renderStats() {
    const id = state.subject, cfg = ASIGNATURAS[id], d = dominio(id);
    const atts = Store.subj(id).attempts.slice().reverse();
    const sims = atts.filter(a => a.mode === 'simulacro');
    const avg = sims.length ? sims.reduce((s, a) => s + a.score, 0) / sims.length : null;
    const pct = v => d.total ? Math.round(v / d.total * 100) : 0;
    const chart = sims.slice(0, 12).reverse();
    app().innerHTML = `
      <div class="card">
        <h3>Dominio del temario</h3>
        <div class="stack-bar">
          <span class="ok" style="width:${pct(d.dominadas)}%"></span>
          <span class="mid" style="width:${pct(d.vistas - d.dominadas - d.fallos)}%"></span>
          <span class="ko" style="width:${pct(d.fallos)}%"></span>
        </div>
        <ul class="legend">
          <li><i class="ok"></i>Dominadas (2+ aciertos) <b>${d.dominadas}</b></li>
          <li><i class="mid"></i>En progreso <b>${d.vistas - d.dominadas - d.fallos}</b></li>
          <li><i class="ko"></i>Falladas la última vez <b>${d.fallos}</b></li>
          <li><i></i>Sin ver <b>${d.total - d.vistas}</b></li>
        </ul>
      </div>
      <div class="card">
        <h3>Simulacros</h3>
        ${sims.length ? `
          <p class="muted">${sims.length} hechos · media ${fmtNota(avg)} · mejor ${fmtNota(Math.max(...sims.map(a => a.score)))}</p>
          <div class="bars">${chart.map(a => `<span class="${a.score >= cfg.aprobado ? 'pass' : 'fail'}" style="height:${Math.max(4, a.score * 10)}%" title="${fmtNota(a.score)}"><em>${a.score.toFixed(1)}</em></span>`).join('')}</div>
        ` : '<p class="muted">Todavía no has hecho ningún simulacro.</p>'}
      </div>
      <div class="card">
        <h3>Historial</h3>
        ${atts.length ? `<table class="history"><tbody>${atts.slice(0, 30).map(a => `
          <tr><td>${new Date(a.date).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</td>
          <td>${MODE_NAMES[a.mode]}</td><td>${a.correct}/${a.total}</td><td>${fmtTime(a.time)}</td>
          <td class="${a.score >= cfg.aprobado ? 'ok' : 'ko'}"><b>${fmtNota(a.score)}</b></td></tr>`).join('')}</tbody></table>`
        : '<p class="muted">Sin intentos todavía.</p>'}
      </div>`;
  }

  // ---------- ESTUDIAR (flashcards y Anki) ----------
  function renderEstudiar() {
    const rows = Object.entries(ASIGNATURAS).map(([id, c]) => {
      const ak = ankiEstado(id);
      return `<button class="subject-card" data-deck="${id}" style="--c:${c.color}">
        <span class="subject-icon">${c.icono}</span>
        <span class="subject-info"><strong>${c.nombre}</strong>
          <small>${ak.total} tarjetas · ${ak.aprendidas} aprendidas</small>
          <span class="mini-bar"><span style="width:${ak.total ? Math.round(ak.aprendidas / ak.total * 100) : 0}%"></span></span></span>
        <span class="subject-side">${ak.pend.length ? `<b class="due">${ak.pend.length}</b><small>pendientes</small>` : `<small>${ak.nuevas.length ? ak.nuevas.length + ' nuevas' : 'al día ✓'}</small>`}</span>
      </button>`;
    }).join('');
    app().innerHTML = `${asistenteHTML()}
      <h3 class="section-title">Tarjetas por asignatura</h3>
      <div class="subject-list">${rows}</div>`;
    bindAsistente();
    app().querySelectorAll('[data-deck]').forEach(b => b.onclick = () => go('deck', { subject: b.dataset.deck }));
  }

  function renderDeck() {
    const id = state.subject, ak = ankiEstado(id), temas = temasDe(id);
    const nAnki = ak.pend.length + ak.nuevas.length;
    app().innerHTML = `
      <div class="mode-list">
        <button class="mode-card primary" data-m="anki" ${nAnki ? '' : 'disabled'}>
          <span class="mode-icon">🧠</span>
          <span><strong>Modo Anki</strong>
          <small>${nAnki ? `${ak.pend.length} para repasar · ${ak.nuevas.length} nuevas hoy` : '¡Al día! Vuelve mañana para las siguientes.'}</small>
          <small>Repetición espaciada: cada tarjeta vuelve justo antes de que la olvides.</small></span>
        </button>
        <button class="mode-card" data-m="random">
          <span class="mode-icon">🃏</span>
          <span><strong>Flashcards al azar</strong><small>20 tarjetas de toda la asignatura, sin programar repasos</small></span>
        </button>
        <button class="mode-card" data-m="tema">
          <span class="mode-icon">📚</span>
          <span><strong>Flashcards por tema</strong><small>Todas las tarjetas de un tema</small></span>
        </button>
      </div>
      <div class="card"><h3>Cómo funciona</h3>
        <p class="muted">Cada tarjeta es una pregunta con su respuesta. Piensa la respuesta, dale la vuelta y sé sincero contigo:
        en <b>Anki</b> eliges <i>Otra vez</i>, <i>Difícil</i>, <i>Bien</i> o <i>Fácil</i> y la app decide cuándo volver a enseñártela.
        Cada día entran hasta ${NUEVAS_DIA} tarjetas nuevas por asignatura.</p>
        <p class="muted mt">${ak.nuevasTotal} tarjetas sin empezar · ${ak.aprendidas} aprendidas de ${ak.total}</p></div>
      <div id="modal-root"></div>`;
    app().querySelectorAll('[data-m]').forEach(b => b.onclick = () => {
      const m = b.dataset.m;
      if (m === 'anki') return startAnki(id);
      if (m === 'random') return startFlash(id, shuffle(cardsDe(id)).slice(0, 20), 'Al azar');
      const cards = cardsDe(id);
      $('#modal-root').innerHTML = `<div class="modal"><div class="modal-content"><h3>Elige un tema</h3>
        <div class="tema-list">${temas.map((nombre, i) => { const t = String(i + 1), n = cards.filter(c => c.t === t).length;
          return `<button class="tema-row" data-t="${t}" ${n ? '' : 'disabled'}><span class="tema-num">${t}</span><span class="tema-name">${esc(nombre)}<small>${n ? n + ' tarjetas' : 'Sin tarjetas'}</small></span></button>`; }).join('')}</div>
        <button class="btn outline full" id="close-modal">Cancelar</button></div></div>`;
      $('#close-modal').onclick = () => $('#modal-root').innerHTML = '';
      $('#modal-root').querySelectorAll('[data-t]').forEach(r => r.onclick = () => startFlash(id, shuffle(cardsDe(id, r.dataset.t)), 'Tema ' + r.dataset.t));
    });
  }

  function startFlash(id, cards, label) {
    if (!cards.length) return;
    state.flash = { subject: id, anki: false, label, queue: cards.slice(), idx: 0, flipped: false, sabia: 0, nosabia: 0, fallidas: [] };
    go('flash');
  }
  function startAnki(id) {
    const ak = ankiEstado(id);
    const queue = shuffle(ak.pend).concat(ak.nuevas);
    if (!queue.length) return;
    state.subject = id;
    state.flash = { subject: id, anki: true, label: 'Anki', queue, idx: 0, flipped: false, done: 0, cont: [0, 0, 0, 0] };
    go('flash');
  }

  function renderFlash() {
    const f = state.flash;
    if (f.idx >= f.queue.length) return renderFlashEnd();
    const c = f.queue[f.idx], total = f.queue.length;
    const srs = Store.data.srs[c.id];
    let botones;
    if (!f.flipped) botones = `<button class="btn primary full" id="btn-flip">Mostrar respuesta</button>`;
    else if (f.anki) botones = `<div class="anki-btns">${['Otra vez', 'Difícil', 'Bien', 'Fácil'].map((l, r) => `<button class="anki-btn a${r}" data-r="${r}"><b>${l}</b><small>${fmtIvl(proximo(srs, r).ivl)}</small></button>`).join('')}</div>`;
    else botones = `<div class="row"><button class="btn outline ko-btn" data-k="0">✗ No lo sabía</button><button class="btn primary" data-k="1">✓ Lo sabía</button></div>`;
    app().innerHTML = `
      <div class="test-top"><div class="test-meta">
        <span class="badge">${esc(f.label)}</span><span class="badge">${f.idx + 1}/${total}</span>
        ${f.anki ? `<span class="badge">${srs ? '🔁 Repaso' : '✨ Nueva'}</span>` : ''}</div>
        <div class="progress"><span style="width:${f.idx / total * 100}%"></span></div></div>
      <div class="flashcard ${f.flipped ? 'flipped' : ''}" id="fc">
        <div class="fc-face fc-front"><div class="q-top"><span class="fc-label">Pregunta${c.t ? ' · Tema ' + esc(c.t) : ''}</span>${starHTML(c.id)}</div><h3>${esc(c.front)}</h3>
          ${c.opts ? `<ol class="fc-opts">${c.opts.map((o, i) => `<li><b>${LETRAS[i]}</b> ${esc(o)}</li>`).join('')}</ol>` : ''}<span class="fc-hint">Toca para ver la respuesta</span></div>
        <div class="fc-face fc-back"><span class="fc-label">Respuesta</span><p class="fc-q">${esc(c.front)}</p>
          ${c.opts ? `<ol class="fc-opts">${c.opts.map((o, i) => `<li class="${i === c.c ? 'ok-opt' : 'off-opt'}"><b>${LETRAS[i]}</b> ${esc(o)}</li>`).join('')}</ol>` : `<h3>${esc(c.back)}</h3>`}
          ${c.e ? `<p class="exp">${esc(c.e)}</p>` : ''}${c.r ? `<p class="note">⚠️ ${esc(c.r)}</p>` : ''}</div>
      </div>
      <div class="test-actions">${botones}</div>`;
    const flip = () => { if (!f.flipped) { f.flipped = true; renderFlash(); } };
    $('#fc').onclick = flip;
    bindStars();
    $('#btn-flip')?.addEventListener('click', flip);
    app().querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
      const r = +b.dataset.r, d = hoy();
      if (!srs) { const n = Store.data.ankiNew[f.subject]; Store.data.ankiNew[f.subject] = { day: d, n: (n && n.day === d ? n.n : 0) + 1 }; }
      Store.data.srs[c.id] = proximo(srs, r);
      Store.data.reviews++; f.cont[r]++; registrar(f.subject, 'anki');
      if (r === 0) f.queue.splice(Math.min(f.idx + 4, f.queue.length), 0, c); // vuelve en esta sesión
      else f.done++;
      marcarDia(); Store.save();
      f.idx++; f.flipped = false; renderFlash();
    });
    app().querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
      if (b.dataset.k === '1') f.sabia++; else { f.nosabia++; f.fallidas.push(c); }
      Store.data.flashSeen++; registrar(f.subject, 'flash'); marcarDia(); Store.save();
      f.idx++; f.flipped = false; renderFlash();
    });
  }

  function renderFlashEnd() {
    const f = state.flash, cfg = ASIGNATURAS[f.subject];
    $('#bottom-nav').classList.remove('hidden');
    comprobarLogros();
    const resumen = f.anki
      ? `<p class="result-msg">Has repasado <b>${f.done}</b> tarjetas.</p>
         <div class="stat-grid"><div><b class="ko">${f.cont[0]}</b><small>Otra vez</small></div><div><b>${f.cont[1]}</b><small>Difícil</small></div><div><b class="ok">${f.cont[2]}</b><small>Bien</small></div><div><b class="ok">${f.cont[3]}</b><small>Fácil</small></div></div>
         <p class="hint">Mañana te esperan las que toquen. ¡Constancia!</p>`
      : `<p class="result-msg">${f.sabia} de ${f.sabia + f.nosabia} las sabías.</p>
         <div class="stat-grid"><div><b class="ok">${f.sabia}</b><small>Lo sabía</small></div><div><b class="ko">${f.nosabia}</b><small>No lo sabía</small></div></div>`;
    app().innerHTML = `<div class="card results"><p class="badge">${cfg.icono} ${esc(cfg.nombre)}</p><h2 class="mt">${f.anki ? '¡Sesión completada! 🎉' : 'Fin de las tarjetas'}</h2>${resumen}
      <div class="row mt">${!f.anki && f.fallidas.length ? '<button class="btn outline" id="btn-rep">Repetir las que fallé</button>' : ''}<button class="btn primary" id="btn-ok">Continuar</button></div></div>`;
    $('#btn-ok').onclick = () => go('deck', { subject: f.subject }, false);
    $('#btn-rep')?.addEventListener('click', () => startFlash(f.subject, shuffle(f.fallidas), 'Repaso de fallos'));
  }

  // ---------- LOGROS (vista) ----------
  function renderLogros() {
    const id = state.logroSubj || Object.keys(ASIGNATURAS)[0], cfg = ASIGNATURAS[id], m = medallas(id);
    const r = rachas(), glob = logrosGlobales();
    const tabs = Object.entries(ASIGNATURAS).map(([k, c]) => `<button class="chip ${k === id ? 'active' : ''}" data-ls="${k}" style="--c:${c.color}">${c.icono} ${c.nombre.split(' ')[0]}</button>`).join('');
    const fila = x => {
      const max = x.th[2] || 1, pct = Math.min(100, x.cur / max * 100);
      return `<div class="ach-row ${x.level ? '' : 'locked'}">
        <div class="ach-img">${x.img ? `<img src="${x.img}" alt="">` : `<span>${x.icon}</span>`}${x.level ? `<i class="tier-badge" style="background:${TIER_COL[x.level - 1]}">${TIER[x.level - 1]}</i>` : ''}</div>
        <div class="ach-info"><strong>${x.name}</strong><small>${x.how}</small>
          <div class="tiers">${x.th.map((t, i) => `<span class="tier ${x.cur >= t && t > 0 ? 'on' : ''}" style="--tc:${TIER_COL[i]}">${TIER[i]} · ${t}</span>`).join('')}</div>
          <div class="mini-bar"><span style="width:${pct}%"></span></div><small>${x.cur} de ${max} ${x.unit}</small></div></div>`;
    };
    app().innerHTML = `
      <section class="streak-card card">
        <div><b>🔥 ${r.actual}</b><small>racha actual</small></div>
        <div><b>${r.mejor}</b><small>mejor racha</small></div>
        <div><b>${(Store.data.unlocked || []).length}</b><small>logros</small></div>
      </section>
      <div class="chips">${tabs}</div>
      <div class="card" style="--c:${cfg.color}">${m.rows.map(fila).join('')}</div>
      <div class="trophies">
        <div class="trophy ${m.superate ? '' : 'locked'}"><img src="icons/logros/superate.svg" alt=""><strong>¡Supérate!</strong><small>5 simulacros aprobados seguidos, cada uno más rápido</small></div>
        <div class="trophy ${m.platino ? '' : 'locked'}"><img src="icons/logros/platino.svg" alt=""><strong>Platino</strong><small>Oro en todo lo de ${esc(cfg.nombre)}</small></div>
      </div>
      <h3 class="section-title">Especiales de ${esc(cfg.nombre)}</h3>
      <div class="glob-grid">${especiales(id).map(e => `<div class="glob esp ${e.ok ? '' : 'locked'}"><img src="${e.img}" alt=""><strong>${e.name}</strong><small>${e.desc}</small>${!e.ok ? `<div class="mini-bar"><span style="width:${e.max ? e.cur / e.max * 100 : 0}%"></span></div><small>${e.cur} de ${e.max}</small>` : ''}</div>`).join('')}</div>
      <h3 class="section-title">Logros generales</h3>
      <div class="glob-grid">${glob.map(g => `<div class="glob ${g.ok ? '' : 'locked'}"><span>${g.icon}</span><strong>${g.name}</strong><small>${g.desc}</small>${!g.ok && g.max ? `<div class="mini-bar"><span style="width:${Math.min(100, g.cur / g.max * 100)}%"></span></div>` : ''}</div>`).join('')}</div>`;
    app().querySelectorAll('[data-ls]').forEach(b => b.onclick = () => { state.logroSubj = b.dataset.ls; renderLogros(); });
  }

  // ---------- SIMULACRO DIARIO ----------
  const diaHoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: DIARIO.zona }).format(new Date());
  const sumaDias = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const lunesDe = s => { const w = new Date(s + 'T12:00:00Z').getUTCDay(); return sumaDias(s, -((w + 6) % 7)); };
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const fmtDia = s => { const [y, m, d] = s.split('-'); return `${+d} de ${MESES[m - 1]}`; };
  function periodo(tipo, off) {
    const h = diaHoy();
    if (tipo === 'dia') { const d = sumaDias(h, -off); return { desde: d, hasta: d, label: off === 0 ? 'Hoy' : off === 1 ? 'Ayer' : fmtDia(d) }; }
    if (tipo === 'semana') { const l = sumaDias(lunesDe(h), -7 * off); const f = sumaDias(l, 6); return { desde: l, hasta: f, label: off === 0 ? 'Esta semana' : `${fmtDia(l)} – ${fmtDia(f)}` }; }
    const [y, m] = h.split('-').map(Number), t = new Date(Date.UTC(y, m - 1 - off, 1));
    const desde = t.toISOString().slice(0, 10), hasta = sumaDias(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1)).toISOString().slice(0, 10), -1);
    return { desde, hasta, label: off === 0 ? 'Este mes' : `${MESES[t.getUTCMonth()]} ${t.getUTCFullYear()}` };
  }
  // Mismas preguntas para todo el mundo: barajado con semilla = día + asignatura
  function semilla(str) { let h = 2166136261; for (const c of str) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
  function preguntasDiario(asig, dia) {
    let s = semilla(`${dia}|${asig}`);
    const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const pool = preguntasDe(asig).filter(q => !q.r).sort((a, b) => a.id - b.id);
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    return pool.slice(0, DIARIO.preguntas);
  }
  const claveDiario = (asig, dia = diaHoy()) => `${dia}|${asig}`;
  const miDiario = asig => Store.data.diario[claveDiario(asig)];

  function startDaily(asig) {
    const dia = diaHoy();
    Store.data.diario[claveDiario(asig, dia)] = { started: Date.now() }; // salir a mitad gasta el intento
    Store.save();
    const questions = preguntasDiario(asig, dia);
    state.test = { subject: asig, mode: 'diario', dia, feedback: false, questions, answers: Array(questions.length).fill(null), checked: Array(questions.length).fill(false), idx: 0, seconds: 0 };
    stopTimer();
    state.timer = setInterval(() => {
      const t = state.test; t.seconds++;
      const el = $('#timer'); if (el) el.textContent = fmtTime(Math.max(0, DIARIO.limite - t.seconds));
      if (t.seconds >= DIARIO.limite) { closeModals(); finishTest(); }
    }, 1000);
    go('test', { subject: asig });
  }
  const closeModals = () => document.querySelectorAll('.modal').forEach(m => m.remove());

  function finishDaily() {
    const t = state.test, asig = t.subject, subj = Store.subj(asig);
    let aciertos = 0, fallos = 0;
    t.questions.forEach((q, i) => {
      const a = t.answers[i]; if (a === null) return;
      const rec = subj.q[q.id] ??= { s: 0, ok: 0, w: 0, last: null };
      rec.s++;
      if (a === q.c) { aciertos++; rec.ok++; rec.last = 1; } else { fallos++; rec.w++; rec.last = 0; }
    });
    const tiempo = Math.min(DIARIO.limite, Math.max(10, t.seconds));
    const r = { aciertos, fallos, tiempo, puntos: Ranking.puntos(aciertos, fallos, tiempo), nombre: Store.data.nombre, enviado: false, fin: Date.now() };
    Store.data.diario[claveDiario(asig, t.dia)] = r;
    registrar(asig, 'diario', aciertos + fallos);
    marcarDia(); Store.save();
    t.result = r;
    go('diariofin', {}, false);
    enviarDiario(asig, t.dia);
    comprobarLogros();
  }
  async function enviarDiario(asig, dia) {
    const r = Store.data.diario[claveDiario(asig, dia)];
    if (!r || r.enviado || dia !== diaHoy()) return;
    try {
      await Ranking.enviar({ dia, asig, nombre: r.nombre, device: Store.data.device, aciertos: r.aciertos, fallos: r.fallos, tiempo_s: r.tiempo });
      r.enviado = true;
    } catch (e) {
      if (e.message === 'ya') { r.enviado = true; r.duplicado = true; } else r.error = true;
    }
    Store.save();
    if (['diariofin', 'ranking'].includes(state.view)) render();
  }

  function renderDiarioFin() {
    const t = state.test, r = t.result, cfg = ASIGNATURAS[t.subject];
    const estado = r.enviado ? (r.duplicado ? '⚠️ Ese nombre ya ha jugado hoy en esta asignatura: este resultado no cuenta.' : (Ranking.online ? '✅ Enviado al ranking' : '📱 Guardado en este móvil (ranking sin conectar)'))
      : r.error ? '❌ No se pudo enviar. Lo reintento al abrir el Diario.' : '⏳ Enviando…';
    app().innerHTML = `
      <div class="card results">
        <p class="badge">${cfg.icono} Diario · ${esc(fmtDia(t.dia))}</p>
        <div class="score pass"><span>${r.puntos}</span><small>puntos</small></div>
        <p class="result-msg">${estado}</p>
        <div class="stat-grid">
          <div><b class="ok">${r.aciertos}</b><small>Aciertos</small></div>
          <div><b class="ko">${r.fallos}</b><small>Fallos</small></div>
          <div><b>${t.questions.length - r.aciertos - r.fallos}</b><small>En blanco</small></div>
          <div><b>${fmtTime(r.tiempo)}</b><small>Tiempo</small></div>
        </div>
        <p class="hint">Las soluciones se ven mañana, para no chafar el reto a nadie.</p>
        <button class="btn primary full mt" id="btn-rk">Ver ranking</button>
      </div>`;
    $('#btn-rk').onclick = () => go('ranking', { rk: { ...(state.rk || {}), asig: t.subject, tipo: 'dia', off: 0 } }, false);
  }

  function renderRanking() {
    state.rk ??= { asig: Object.keys(ASIGNATURAS)[0], tipo: 'dia', off: 0 };
    const rk = state.rk, cfg = ASIGNATURAS[rk.asig], mio = miDiario(rk.asig), hoyS = diaHoy();
    if (mio && !mio.enviado && mio.aciertos !== undefined) enviarDiario(rk.asig, hoyS);
    const tabs = Object.entries(ASIGNATURAS).map(([k, c]) => `<button class="chip ${k === rk.asig ? 'active' : ''}" data-ra="${k}" style="--c:${c.color}">${c.icono} ${c.nombre.split(' ')[0]}${miDiario(k)?.aciertos !== undefined ? ' ✓' : ''}</button>`).join('');
    let reto;
    if (mio && mio.aciertos !== undefined) reto = `<p>Hoy has hecho <b>${mio.puntos} puntos</b> (${mio.aciertos} aciertos, ${fmtTime(mio.tiempo)}).</p><p class="muted">Vuelve mañana a por otro.</p>`;
    else if (mio) reto = `<p>Saliste del reto de hoy antes de entregarlo, así que este intento se ha perdido.</p><p class="muted">Vuelve mañana.</p>`;
    else reto = `
      <p class="muted">${DIARIO.preguntas} preguntas, iguales para toda la clase. Un intento al día y ${DIARIO.limite / 60} minutos. Puntúan los aciertos (3 fallos restan 1) y la rapidez.</p>
      <label class="name-field"><span>Tu nombre en el ranking</span><input id="rk-name" maxlength="20" placeholder="Ej.: Lucía G." value="${esc(Store.data.nombre || '')}"></label>
      <button class="btn primary full mt" id="btn-daily">Empezar el reto de ${esc(cfg.nombre)}</button>`;
    const p = periodo(rk.tipo, rk.off);
    const tipos = { dia: 'Día', semana: 'Semana', mes: 'Mes' };
    app().innerHTML = `
      <div class="chips">${tabs}</div>
      <div class="card daily-card" style="--c:${cfg.color}">
        <h3>${cfg.icono} Reto diario · ${esc(fmtDia(hoyS))}</h3>${reto}
        <button class="btn ghost full" id="btn-ayer">Ver las soluciones de ayer</button>
      </div>
      ${Ranking.online ? '' : '<p class="note-box">📱 Ranking sin conectar: de momento solo ves tus propios resultados en este móvil.</p>'}
      <div class="card">
        <div class="seg">${Object.entries(tipos).map(([k, v]) => `<button class="${k === rk.tipo ? 'active' : ''}" data-rt="${k}">${v}</button>`).join('')}</div>
        <div class="period"><button class="btn ghost" id="rk-prev">‹</button><strong>${esc(p.label)}</strong><button class="btn ghost" id="rk-next" ${rk.off === 0 ? 'disabled' : ''}>›</button></div>
        <div id="rk-list"><p class="muted center">Cargando…</p></div>
      </div>`;
    app().querySelectorAll('[data-ra]').forEach(b => b.onclick = () => { rk.asig = b.dataset.ra; renderRanking(); });
    app().querySelectorAll('[data-rt]').forEach(b => b.onclick = () => { rk.tipo = b.dataset.rt; rk.off = 0; renderRanking(); });
    $('#rk-prev').onclick = () => { rk.off++; renderRanking(); };
    $('#rk-next').onclick = () => { if (rk.off > 0) { rk.off--; renderRanking(); } };
    $('#btn-daily')?.addEventListener('click', async () => {
      const nombre = $('#rk-name').value.trim().replace(/\s+/g, ' ');
      if (nombre.length < 2) { $('#rk-name').focus(); $('#rk-name').classList.add('bad'); return; }
      if (!(await ask(`¿Empezar el reto de ${cfg.nombre} como "${nombre}"? Tienes un solo intento hoy: si sales antes de entregar, lo pierdes.`, 'Empezar'))) return;
      Store.data.nombre = nombre; Store.save();
      startDaily(rk.asig);
    });
    $('#btn-ayer').onclick = () => go('ayer');
    cargarRanking(rk.asig, p, `${rk.asig}|${rk.tipo}|${rk.off}`);
  }
  async function cargarRanking(asig, p, tag) {
    const box = () => state.view === 'ranking' && `${state.rk.asig}|${state.rk.tipo}|${state.rk.off}` === tag && $('#rk-list');
    let filas;
    try { filas = await Ranking.leer(asig, p.desde, p.hasta); }
    catch { const b = box(); if (b) b.innerHTML = '<p class="muted center">No se pudo cargar el ranking. Revisa la conexión.</p>'; return; }
    // Agrupa por nombre: suma de puntos del periodo (en el día, una fila por persona)
    const por = new Map();
    for (const f of filas) {
      if (f.dia < p.desde || f.dia > p.hasta) continue;
      const k = f.nombre.trim().toLowerCase();
      const x = por.get(k) || { nombre: f.nombre.trim(), puntos: 0, aciertos: 0, tiempo: 0, retos: 0 };
      x.puntos += f.puntos; x.aciertos += f.aciertos; x.tiempo += f.tiempo_s; x.retos++;
      por.set(k, x);
    }
    const lista = [...por.values()].sort((a, b) => b.puntos - a.puntos || a.tiempo - b.tiempo);
    const yo = (Store.data.nombre || '').trim().toLowerCase();
    const miPos = lista.findIndex(x => x.nombre.toLowerCase() === yo);
    const medal = i => ['🥇', '🥈', '🥉'][i] || `${i + 1}.`;
    const fila = (x, i) => `<li class="${x.nombre.toLowerCase() === yo ? 'me' : ''}"><span class="pos">${medal(i)}</span><span class="who">${esc(x.nombre)}<small>${state.rk.tipo === 'dia' ? `${x.aciertos} aciertos · ${fmtTime(x.tiempo)}` : `${x.retos} reto${x.retos > 1 ? 's' : ''}`}</small></span><b>${x.puntos}</b></li>`;
    const b = box(); if (!b) return;
    b.innerHTML = lista.length
      ? `<ol class="rank-list">${lista.slice(0, 10).map(fila).join('')}</ol>${miPos >= 10 ? `<ol class="rank-list mine">${fila(lista[miPos], miPos)}</ol>` : ''}<p class="muted center small">${lista.length} participante${lista.length > 1 ? 's' : ''}</p>`
      : '<p class="muted center">Nadie ha jugado todavía en este periodo.</p>';
  }

  // Soluciones del reto de ayer
  function renderAyer() {
    const asig = state.rk.asig, dia = sumaDias(diaHoy(), -1), qs = preguntasDiario(asig, dia), cfg = ASIGNATURAS[asig];
    app().innerHTML = `<h3 class="section-title">${cfg.icono} Soluciones del ${esc(fmtDia(dia))}</h3><div class="review-list">${qs.map((q, i) => `
      <div class="card review"><p class="rq">${i + 1}. ${esc(q.q)}</p><p class="ok">✓ ${LETRAS[q.c]}) ${esc(q.o[q.c])}</p>${q.e ? `<p class="exp">${esc(q.e)}</p>` : ''}</div>`).join('')}</div>`;
  }

  // ---------- TUTORIAL ----------
  const TUTORIAL = [
    { ico: '👋', t: '¡Te damos la bienvenida a EnferTest 3º!', p: `Más de ${'${n}'} preguntas de las 5 asignaturas de 3º, sacadas de exámenes y del temario. Te enseño la app en un minuto.` },
    { ico: '📝', t: 'Tests de cada asignatura', p: 'Entra en una asignatura y elige modo:', l: ['<b>Simulacro</b>: como el examen real, con su nº de preguntas, tiempo y 3 mal restan 1 bien. La corrección, al entregar.', '<b>Repaso rápido</b>: 20 preguntas con la corrección al momento.', '<b>Mis fallos</b> y <b>Sin ver</b>: para atacar lo que te falta.', '<b>Test por temas o personalizado</b>: eliges temas, nº de preguntas y tiempo.', 'Marca con la <b>☆</b> las preguntas que quieras repasar antes del examen.'] },
    { ico: '🃏', t: 'Flashcards', p: 'En la pestaña <b>Estudiar</b> tienes tarjetas de cada asignatura. Lee la pregunta, piensa la respuesta y toca la tarjeta para darle la vuelta. Luego marca <b>✓ Lo sabía</b> o <b>✗ No lo sabía</b>. Puedes hacer 20 al azar o las de un tema.' },
    { ico: '🧠', t: 'Modo Anki', p: 'Las mismas tarjetas, pero con repaso espaciado: tras ver la respuesta eliges <b>Otra vez</b>, <b>Difícil</b>, <b>Bien</b> o <b>Fácil</b>, y la app te la vuelve a enseñar justo antes de que se te olvide (en minutos, días o semanas).', l: ['Cada día entran hasta 20 tarjetas nuevas por asignatura.', 'Entra a diario a quitar las pendientes: 10 minutos bastan.'] },
    { ico: '🥇', t: 'Reto diario y ranking', p: 'Cada día hay un reto de 20 preguntas por asignatura, <b>iguales para toda la clase</b>. Un solo intento y 20 minutos. Puntúan los aciertos y la rapidez. Mira el top 10 del día, la semana y el mes en la pestaña <b>Diario</b>.' },
    { ico: '🏆', t: 'Logros y pegatinas', p: 'Aprobar temas y simulacros, aprender tarjetas o mantener la racha te da logros de bronce, plata y oro, y especiales de cada asignatura. Cada uno es una <b>pegatina</b> que se pega en la asignatura y en tu álbum.' },
    { ico: '🩺', t: 'Tu asistente', p: 'En Inicio, el asistente se fija en lo que haces: qué asignatura tienes abandonada, tu tema más flojo, si subes o bajas… y te propone qué hacer con un botón. Toca <b>📊 Ver mi seguimiento</b> para ver tus estadísticas.' },
    { ico: 'Aa', t: 'Hazla a tu gusto', p: 'Con el botón <b>Aa</b> de arriba a la derecha cambias tema claro u oscuro, color, tamaño de letra, letra fácil de leer, alto contraste, sonido y vibración.' },
    { ico: '📱', t: 'Tu progreso es tuyo', p: 'Todo se guarda solo en tu móvil, sin cuentas. Para no perderlo:', l: ['Añade la app a la pantalla de inicio (en iPhone: Compartir → Añadir a pantalla de inicio).', 'Haz de vez en cuando una <b>copia de seguridad</b> en Ajustes.'] },
    { ico: '🚀', t: '¡A por todas!', p: 'Puedes volver a ver esta guía cuando quieras desde <b>Ajustes</b>. Mucho ánimo con los exámenes. 💚' }
  ];
  function abrirTutorial() {
    document.querySelector('.modal.tuto')?.remove();
    let i = 0;
    const d = document.createElement('div');
    d.className = 'modal tuto'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Tutorial');
    const cerrar = () => { d.remove(); const primera = !Store.data.tutorialVisto; Store.data.tutorialVisto = true; Store.save(); if (primera) comprobarReto(); };
    const pintar = () => {
      const s = TUTORIAL[i], last = i === TUTORIAL.length - 1;
      d.innerHTML = `<div class="modal-content tuto-card">
        <button class="tuto-skip" data-x>${last ? '' : 'Saltar'}</button>
        <div class="tuto-ico ${s.ico === 'Aa' ? 'aa' : ''}">${s.ico}</div>
        <h2>${s.t}</h2>
        <p>${s.p.replace('${n}', Math.floor(BANCO.length / 100) * 100)}</p>
        ${s.l ? `<ul>${s.l.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}
        <div class="tuto-dots">${TUTORIAL.map((_, k) => `<span class="${k === i ? 'on' : ''}"></span>`).join('')}</div>
        <div class="row">
          <button class="btn outline" data-prev ${i === 0 ? 'disabled' : ''}>← Atrás</button>
          <button class="btn primary" data-next>${last ? '¡Empezar!' : 'Siguiente →'}</button>
        </div>
      </div>`;
      d.querySelector('[data-next]').focus();
    };
    d.addEventListener('click', e => {
      if (e.target.closest('[data-x]')) return cerrar();
      if (e.target.closest('[data-next]')) { if (i === TUTORIAL.length - 1) return cerrar(); i++; pintar(); }
      if (e.target.closest('[data-prev]') && i > 0) { i--; pintar(); }
    });
    let x0 = null;
    d.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
    d.addEventListener('touchend', e => {
      if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (dx < -50 && i < TUTORIAL.length - 1) { i++; pintar(); } else if (dx > 50 && i > 0) { i--; pintar(); }
    });
    d.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight' && i < TUTORIAL.length - 1) { i++; pintar(); }
      else if (e.key === 'ArrowLeft' && i > 0) { i--; pintar(); }
      else if (e.key === 'Escape') cerrar();
    });
    pintar();
    document.body.appendChild(d);
  }

  // ---------- AJUSTES ----------
  function renderSettings() {
    const s = Store.data.settings;
    app().innerHTML = `
      ${notifCardHTML()}
      <div class="card">
        <h3>Ayuda</h3>
        <p class="muted">Cómo funciona la app y sus modos: tests, flashcards, Anki, reto diario, logros…</p>
        <button class="btn outline full mt" id="btn-tuto">📖 Ver el tutorial</button>
      </div>
      <div class="card">
        <h3>Apariencia y accesibilidad</h3>
        <p class="muted">Tema, color, tamaño y tipo de letra, contraste, animaciones, sonido y vibración. También desde el botón Aa de arriba a la derecha.</p>
        <button class="btn primary full mt" id="btn-a11y">Aa · Abrir opciones</button>
      </div>
      <div class="card">
        <h3>Datos</h3>
        <p class="muted">Tu progreso se guarda solo en este dispositivo. Haz una copia para no perderlo o para pasarlo a otro móvil.</p>
        <button class="btn primary full" id="btn-export">💾 Guardar copia de seguridad</button>
        <button class="btn outline full mt" id="btn-import">📂 Recuperar una copia</button>
        <input type="file" id="file-import" accept=".json,application/json" hidden>
        <hr class="sep">
        <button class="btn danger full" id="btn-reset">Borrar todo mi progreso</button>
      </div>
      <p class="muted center">EnferTest 3º · ${BANCO.length} preguntas</p>`;
    $('#btn-a11y').onclick = openPanel;
    $('#btn-tuto').onclick = abrirTutorial;
    bindNotif();
    $('#btn-export').onclick = async () => {
      Store.save();
      const fecha = new Date().toISOString().slice(0, 10);
      const blob = new Blob([JSON.stringify({ app: 'enfertest3', v: 1, fecha, data: Store.data })], { type: 'application/json' });
      const nombre = `enfertest3-copia-${fecha}.json`;
      const file = new File([blob], nombre, { type: 'application/json' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        try { await navigator.share({ files: [file], title: 'Copia de EnferTest 3º' }); return; } catch (e) { if (e.name === 'AbortError') return; }
      }
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nombre;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast('💾 <b>Copia guardada</b><small>Búscala en Descargas</small>');
    };
    $('#btn-import').onclick = () => $('#file-import').click();
    $('#file-import').onchange = async e => {
      const f = e.target.files[0]; e.target.value = '';
      if (!f) return;
      let copia;
      try { copia = JSON.parse(await f.text()); } catch { copia = null; }
      if (!copia || copia.app !== 'enfertest3' || !copia.data || !copia.data.subjects) return ask('Ese archivo no es una copia de EnferTest 3º.', 'Vale', 'Cerrar');
      if (!(await ask(`¿Recuperar la copia del ${copia.fecha || 'archivo'}? Sustituirá el progreso que tienes ahora en este móvil.`, 'Recuperar'))) return;
      const device = Store.data.device;
      try { localStorage.setItem(KEY, JSON.stringify({ ...copia.data, device })); } catch {}
      Store.load(); applySettings(); comprobarLogros(true);
      toast('✅ <b>Progreso recuperado</b>');
      go('home', {}, false);
    };
    $('#btn-reset').onclick = async () => {
      if (!(await ask('¿Seguro? Se borrarán todos tus intentos y estadísticas.', 'Borrar'))) return;
      try { localStorage.removeItem(KEY); localStorage.removeItem(KEY_RESPALDO); } catch {} Store.load(); applySettings(); go('home', {}, false);
    };
  }

  function renderSoon() {
    const what = state.soon;
    const info = {
      ranking: ['🥇', 'Simulacro diario', 'Un simulacro al día por asignatura, igual para todos, con ranking top 10 y histórico. Llega en el paso 3.']
    }[what];
    app().innerHTML = `<div class="card soon"><span class="soon-icon">${info[0]}</span><h3>${info[1]}</h3><p class="muted">${info[2]}</p></div>`;
  }

  // ---------- ACCESIBILIDAD Y PERSONALIZACIÓN ----------
  const ACENTOS = { verde: '#2e7d32', azul: '#1565c0', morado: '#6a1b9a', rosa: '#c2185b', naranja: '#e65100', turquesa: '#00796b' };
  const darkMQ = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  const oscuro = s => s.theme === 'dark' || (s.theme === 'auto' && darkMQ && darkMQ.matches);
  function applySettings() {
    const s = Store.data.settings, dark = oscuro(s);
    document.body.className = [`theme-${dark ? 'dark' : 'light'}`, `font-${s.font}`, `accent-${s.accent}`,
      s.contrast && 'hc', s.legible && 'legible', s.motion && 'reduce-motion', s.spacing && 'spacing-wide'].filter(Boolean).join(' ');
    if (s.legible && !$('#font-legible')) {
      const l = document.createElement('link'); l.id = 'font-legible'; l.rel = 'stylesheet';
      l.href = 'https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&display=swap';
      document.head.appendChild(l);
    }
    $('meta[name=theme-color]').content = dark ? '#121212' : ACENTOS[s.accent] || '#2e7d32';
  }
  if (darkMQ && darkMQ.addEventListener) darkMQ.addEventListener('change', () => Store.data && Store.data.settings.theme === 'auto' && applySettings());

  // Sonido y vibración al corregir
  let audioCtx;
  function efecto(ok) {
    const s = Store.data.settings;
    if (s.vibrate && navigator.vibrate) try { navigator.vibrate(ok ? 30 : [60, 50, 60]); } catch {}
    if (!s.sound) return;
    try {
      audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
      const t0 = audioCtx.currentTime;
      (ok ? [660, 880] : [300, 220]).forEach((f, i) => {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain();
        o.type = ok ? 'sine' : 'triangle'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + i * 0.11); g.gain.exponentialRampToValueAtTime(0.18, t0 + i * 0.11 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.11 + 0.16);
        o.connect(g).connect(audioCtx.destination); o.start(t0 + i * 0.11); o.stop(t0 + i * 0.11 + 0.18);
      });
    } catch {}
  }

  function openPanel() {
    document.querySelector('.modal.a11y')?.remove();
    const d = document.createElement('div');
    d.className = 'modal a11y';
    d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Accesibilidad y personalización');
    const pintar = () => {
      const s = Store.data.settings;
      const seg = (key, opts) => `<div class="seg" role="radiogroup">${opts.map(([v, l]) => `<button role="radio" aria-checked="${s[key] === v}" class="${s[key] === v ? 'active' : ''}" data-set="${key}" data-val="${v}">${l}</button>`).join('')}</div>`;
      const sw = (key, label, help) => `<label class="setting"><span>${label}${help ? `<small>${help}</small>` : ''}</span><input type="checkbox" data-sw="${key}" ${s[key] ? 'checked' : ''}></label>`;
      d.innerHTML = `<div class="modal-content panel">
        <div class="panel-head"><h3>Aa · Accesibilidad y personalización</h3><button class="icon-btn" data-close aria-label="Cerrar">✕</button></div>
        <h4>Tema</h4>${seg('theme', [['light', '☀️ Claro'], ['dark', '🌙 Oscuro'], ['auto', '📱 Auto']])}
        <h4>Color</h4>
        <div class="swatches">${Object.entries(ACENTOS).map(([k, c]) => `<button class="swatch ${s.accent === k ? 'active' : ''}" style="--sw:${c}" data-set="accent" data-val="${k}" aria-label="${k}" title="${k}"></button>`).join('')}</div>
        <h4>Tamaño de letra</h4>${seg('font', [['small', 'A'], ['normal', 'A'], ['large', 'A'], ['xl', 'A']])}
        <h4>Lectura</h4>
        ${sw('legible', 'Letra fácil de leer', 'Tipografía pensada para baja visión y dislexia')}
        ${sw('spacing', 'Más espacio entre líneas')}
        ${sw('contrast', 'Alto contraste')}
        ${sw('motion', 'Reducir animaciones')}
        <h4>Al corregir</h4>
        ${sw('sound', 'Sonido de acierto y fallo')}
        ${sw('vibrate', 'Vibración', 'Solo en móviles Android')}
        <button class="btn ghost full mt" data-reset-look>Restablecer apariencia</button>
      </div>`;
      d.querySelectorAll('.seg[role=radiogroup]')[1]?.querySelectorAll('button').forEach((b, i) => b.style.fontSize = ['.85em', '1em', '1.2em', '1.4em'][i]);
    };
    pintar();
    d.addEventListener('click', e => {
      if (e.target === d || e.target.closest('[data-close]')) return d.remove();
      const b = e.target.closest('[data-set]');
      if (b) { Store.data.settings[b.dataset.set] = b.dataset.val; Store.save(); applySettings(); pintar(); }
      if (e.target.closest('[data-reset-look]')) {
        Object.assign(Store.data.settings, { theme: 'light', font: 'normal', accent: 'verde', contrast: false, legible: false, motion: false, spacing: false });
        Store.save(); applySettings(); pintar();
      }
    });
    d.addEventListener('change', e => {
      const k = e.target.dataset.sw; if (!k) return;
      Store.data.settings[k] = e.target.checked; Store.save(); applySettings();
      if (k === 'sound' && e.target.checked) efecto(true);
    });
    document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { d.remove(); document.removeEventListener('keydown', esc); } });
    document.body.appendChild(d);
    d.querySelector('[data-close]').focus();
  }

  // ---------- ACTUALIZACIÓN AUTOMÁTICA ----------
  // Compara la versión de sw.js en el servidor con la que se cargó. Si hay una nueva, recarga
  // en cuanto no estés en mitad de un test, unas tarjetas o un reto.
  let swReg = null, versionCargada = null, actualizacionPendiente = false;
  const vistaSegura = () => !['test', 'flash'].includes(state.view) && !document.querySelector('.modal');
  async function buscarActualizacion(inicial = false) {
    if (!navigator.onLine || location.protocol === 'file:') return;
    try {
      const txt = await (await fetch('sw.js?v=' + Date.now(), { cache: 'no-store' })).text();
      const v = (txt.match(/VERSION = '([^']+)'/) || [])[1];
      if (!v) return;
      if (inicial || !versionCargada) { versionCargada = v; return; }
      if (v !== versionCargada) { actualizacionPendiente = true; aplicarActualizacion(); }
    } catch {}
  }
  async function aplicarActualizacion() {
    if (!actualizacionPendiente || !vistaSegura()) return;
    actualizacionPendiente = false;
    Store.save();
    toast('✨ <b>Nueva versión</b><small>Tu progreso se mantiene. Actualizando…</small>');
    try { if (swReg) await swReg.update(); } catch {}
    setTimeout(() => location.reload(), 900);
  }

  // ---------- INICIO APP ----------
  document.addEventListener('DOMContentLoaded', () => {
    Store.load();
    applySettings();
    comprobarLogros(true);
    // Primera vez: tutorial
    if (!Store.data.tutorialVisto) setTimeout(abrirTutorial, 300);
    else setTimeout(comprobarReto, 300);
    setTimeout(enviarReportesPendientes, 3000);
    setTimeout(refrescarNotificaciones, 4000);
    $('#btn-back').onclick = back;
    $('#btn-a11y-top').onclick = openPanel;
    document.querySelectorAll('.nav-btn').forEach(b => b.onclick = async () => {
      const v = b.dataset.view;
      if (state.view === 'test' && !(await ask(state.test.mode === 'diario' ? '¿Salir del reto? Perderás el intento de hoy.' : '¿Salir del test? Se perderá el progreso.', 'Salir'))) return;
      stopTimer();
      history.length = 0;
      go(v, { subject: null }, false);
    });
    render();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => {});
    buscarActualizacion(true);
    // Al volver a la app (iPad/iPhone la dejan abierta en segundo plano) y cada 20 min
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') buscarActualizacion(); });
    setInterval(buscarActualizacion, 20 * 60 * 1000);
  });
})();
