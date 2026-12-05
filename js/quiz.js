/**
 * quiz.js
 * ----------------------------------------------------------------------
 * Presentación del examen por parte del estudiante:
 *   - Solicita 12 preguntas aleatorias del pool de 20 vía RPC (el
 *     servidor nunca envía la respuesta correcta al navegador).
 *   - Navegación pregunta por pregunta con barra de progreso y temporizador.
 *   - Envía las respuestas a la función calificar_examen(), que califica
 *     en el servidor y guarda el resultado en Supabase.
 * ----------------------------------------------------------------------
 */

const QUIZ_DURATION_SECONDS = 15 * 60; // 15 minutos por evaluación

APP.quiz = {
    moduloId: null,
    moduloNombre: '',
    tipo: 'normal',   // 'normal' | 'recuperacion'
    questions: [],
    currentIndex: 0,
    answers: {},      // { pregunta_id: 'A' | 'B' | 'C' | 'D' }
    secondsLeft: 0,
    timerId: null,
    submitting: false,
};

async function startQuiz(moduloId, moduloNombre, tipo = 'normal') {
    const userId = APP.user?.id;
    if (!userId || APP.profile?.rol !== 'estudiante') return;
    clearQuizSession();
    try {
        const { data, error } = await db.rpc('obtener_preguntas_examen', { p_modulo_id: moduloId, p_tipo: tipo });
        if (error) throw error;
        if (APP.user?.id !== userId) return;

        if (!data || data.length < 12) {
            showToast('Este módulo necesita al menos 12 preguntas activas para presentar el examen.', 'error', 5000);
            return;
        }

        APP.quiz.moduloId = moduloId;
        APP.quiz.moduloNombre = moduloNombre;
        APP.quiz.tipo = tipo;
        APP.quiz.questions = data;
        APP.quiz.currentIndex = 0;
        APP.quiz.answers = {};
        APP.quiz.secondsLeft = QUIZ_DURATION_SECONDS;
        APP.quiz.submitting = false;

        document.getElementById('quizModuleName').textContent =
            tipo === 'recuperacion' ? `${moduloNombre} · Recuperación` : moduloNombre;
        switchView('quizView');
        renderQuizQuestion();
        renderQuizDots();
        startQuizTimer();
    } catch (error) {
        if (APP.user?.id === userId) {
            showToast(friendlyError(error), 'error', 6000);
        }
    }
}

function renderQuizQuestion() {
    const { questions, currentIndex, answers } = APP.quiz;
    const q = questions[currentIndex];
    const selected = answers[q.id];

    document.getElementById('quizProgress').textContent = `Pregunta ${currentIndex + 1} de ${questions.length}`;
    document.getElementById('quizProgressFill').style.width = `${((currentIndex + 1) / questions.length) * 100}%`;

    const opciones = [
        { letra: 'A', texto: q.opcion_a },
        { letra: 'B', texto: q.opcion_b },
        { letra: 'C', texto: q.opcion_c },
        { letra: 'D', texto: q.opcion_d },
    ];

    document.getElementById('quizBody').innerHTML = `
        <div class="quiz-question-text">${currentIndex + 1}. ${escapeHTML(q.pregunta)}</div>
        <div class="quiz-options">
            ${opciones.map(o => `
                <button type="button" class="quiz-option-btn ${selected === o.letra ? 'selected' : ''}" onclick="selectQuizAnswer('${o.letra}')">
                    <span class="opt-letter">${o.letra}</span>
                    <span>${escapeHTML(o.texto)}</span>
                </button>
            `).join('')}
        </div>
    `;

    updateQuizNavButtons();
}

function renderQuizDots() {
    const { questions, currentIndex, answers } = APP.quiz;
    document.getElementById('quizDots').innerHTML = questions.map((q, i) => {
        let cls = '';
        if (i === currentIndex) cls = 'current';
        else if (answers[q.id]) cls = 'answered';
        return `<span class="quiz-dot ${cls}"></span>`;
    }).join('');
}

function selectQuizAnswer(letra) {
    const q = APP.quiz.questions[APP.quiz.currentIndex];
    APP.quiz.answers[q.id] = letra;
    renderQuizQuestion();
    renderQuizDots();
}

function updateQuizNavButtons() {
    const { questions, currentIndex } = APP.quiz;
    const btnPrev = document.getElementById('btnPrevQuestion');
    const btnNext = document.getElementById('btnNextQuestion');

    btnPrev.disabled = currentIndex === 0;

    if (currentIndex === questions.length - 1) {
        btnNext.innerHTML = 'Finalizar examen <i class="fa-solid fa-check-double"></i>';
    } else {
        btnNext.innerHTML = 'Siguiente <i class="fa-solid fa-arrow-right"></i>';
    }
}

function goPrevQuestion() {
    if (APP.quiz.currentIndex > 0) {
        APP.quiz.currentIndex--;
        renderQuizQuestion();
        renderQuizDots();
    }
}

function goNextOrSubmit() {
    const { questions, currentIndex } = APP.quiz;
    if (currentIndex < questions.length - 1) {
        APP.quiz.currentIndex++;
        renderQuizQuestion();
        renderQuizDots();
    } else {
        submitQuiz();
    }
}

/** Detiene y elimina el estado sensible del examen actual. */
function clearQuizSession() {
    if (!APP.quiz) return;
    if (APP.quiz.timerId) clearInterval(APP.quiz.timerId);
    APP.quiz.timerId = null;
    APP.quiz.moduloId = null;
    APP.quiz.moduloNombre = '';
    APP.quiz.tipo = 'normal';
    APP.quiz.questions = [];
    APP.quiz.currentIndex = 0;
    APP.quiz.answers = {};
    APP.quiz.secondsLeft = 0;
    APP.quiz.submitting = false;
}

/* ------------------------------ Temporizador ------------------------------ */

function startQuizTimer() {
    clearInterval(APP.quiz.timerId);
    updateTimerDisplay();

    APP.quiz.timerId = setInterval(() => {
        APP.quiz.secondsLeft--;
        updateTimerDisplay();

        if (APP.quiz.secondsLeft <= 0) {
            clearInterval(APP.quiz.timerId);
            showToast('Se acabó el tiempo. Enviando tus respuestas...', 'info', 3500);
            submitQuiz();
        }
    }, 1000);
}

function updateTimerDisplay() {
    const total = Math.max(APP.quiz.secondsLeft, 0);
    const mm = String(Math.floor(total / 60)).padStart(2, '0');
    const ss = String(total % 60).padStart(2, '0');
    document.getElementById('quizTimerText').textContent = `${mm}:${ss}`;
    document.getElementById('quizTimer').classList.toggle('is-low', total <= 60);
}

/* ------------------------------ Envío / calificación ------------------------------ */

async function submitQuiz() {
    if (APP.quiz.submitting || !APP.user?.id || !APP.quiz.moduloId) return;
    const userId = APP.user.id;
    APP.quiz.submitting = true;
    clearInterval(APP.quiz.timerId);
    APP.quiz.timerId = null;

    const { questions, answers, moduloId, tipo } = APP.quiz;
    const sinResponder = questions.filter(q => !answers[q.id]).length;

    if (sinResponder > 0 && APP.quiz.secondsLeft > 0) {
        const continuar = confirm(`Tienes ${sinResponder} pregunta(s) sin responder. ¿Deseas finalizar de todas formas?`);
        if (!continuar) {
            APP.quiz.submitting = false;
            startQuizTimer(); // reanuda el conteo si decide seguir respondiendo
            return;
        }
    }

    const btnNext = document.getElementById('btnNextQuestion');
    setButtonLoading(btnNext, true, 'Calificando...');

    const respuestas = questions.map(q => ({ pregunta_id: q.id, opcion: answers[q.id] || null }));

    try {
        const { data, error } = await db.rpc('calificar_examen', {
            p_modulo_id: moduloId,
            p_respuestas: respuestas,
            p_tipo: tipo,
        });
        if (error) throw error;
        if (APP.user?.id !== userId) return;

        const resultado = Array.isArray(data) ? data[0] : data;
        showQuizResult(resultado, tipo);
    } catch (error) {
        if (APP.user?.id === userId) {
            const msg = String(error?.message || error);
            const esFalloDeRed = /Failed to fetch|NetworkError|Load failed|network/i.test(msg);
            APP.quiz.submitting = false;

            if (esFalloDeRed) {
                // No se pierde el examen: el estudiante puede reintentar el envío.
                showToast('No se pudo enviar el examen por un problema de conexión. Tus respuestas siguen aquí: pulsa "Finalizar examen" para reintentar.', 'error', 9000);
                if (APP.quiz.secondsLeft > 0) startQuizTimer();
            } else {
                showToast(friendlyError(error), 'error', 6000);
                clearQuizSession();
                switchView('studentView');
                loadStudentDashboard();
            }
        }
    } finally {
        if (APP.user?.id === userId) {
            APP.quiz.submitting = false;
            setButtonLoading(btnNext, false);
        }
    }
}

function showQuizResult(resultado, tipo = 'normal') {
    if (!resultado || resultado.calificacion === undefined || resultado.calificacion === null) {
        throw new Error('El servidor no devolvió la calificación. Revisa tu historial antes de volver a intentarlo.');
    }
    const nota = Number(resultado.calificacion).toFixed(1);
    document.getElementById('scoreNumber').textContent = nota;
    const esRecuperacion = tipo === 'recuperacion';
    document.getElementById('resultTitle').textContent = Number(resultado.calificacion) >= PASS_GRADE
        ? (esRecuperacion ? '¡Recuperación aprobada!' : '¡Evaluación aprobada!')
        : (esRecuperacion ? 'Recuperación finalizada' : 'Evaluación finalizada');
    document.getElementById('resultDetail').textContent = esRecuperacion
        ? `Respondiste correctamente ${resultado.correctas} de ${resultado.total} preguntas. Para este módulo se tomará la mayor nota entre tu evaluación y tu recuperación.`
        : `Respondiste correctamente ${resultado.correctas} de ${resultado.total} preguntas. Tu calificación ha sido registrada.`;

    switchView('resultView');
}

function initQuizModule() {
    document.getElementById('btnPrevQuestion').addEventListener('click', goPrevQuestion);
    document.getElementById('btnNextQuestion').addEventListener('click', goNextOrSubmit);
    document.getElementById('btnBackToDashboard').addEventListener('click', () => {
        clearQuizSession();
        switchView('studentView');
        loadStudentDashboard();
    });
}
