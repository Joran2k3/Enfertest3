// Configuración de las asignaturas de 3º
// preguntas: nº de preguntas del examen real · opciones: nº de opciones por pregunta
// penalizacion: cuántos fallos restan un acierto (0 = no resta)
window.ASIGNATURAS = {
  psiquiatria: {
    nombre: 'Psiquiatría',
    icono: '🧠',
    color: '#7e57c2',
    preguntas: 50,
    opciones: 4,
    penalizacion: 3,
    aprobado: 5
  },
  etica: {
    nombre: 'Ética y Legislación',
    icono: '⚖️',
    color: '#5c6bc0',
    preguntas: 40,
    opciones: 5,
    penalizacion: 3,
    aprobado: 5
  },
  obstetricia: {
    nombre: 'Obstetricia y Ginecología',
    icono: '🤰',
    color: '#ec407a',
    preguntas: 60,
    opciones: 4,
    penalizacion: 3,
    aprobado: 5
  },
  clinica_iii: {
    nombre: 'Clínica III',
    icono: '🏥',
    color: '#26a69a',
    preguntas: 80,
    opciones: 4,
    penalizacion: 3,
    aprobado: 5
  },
  gestion: {
    nombre: 'Gestión Sanitaria',
    icono: '📊',
    color: '#ffa726',
    preguntas: 40,
    opciones: 4,
    penalizacion: 3,
    aprobado: 5
  }
};

// Nº de preguntas del repaso rápido
window.REPASO_RAPIDO = 20;
