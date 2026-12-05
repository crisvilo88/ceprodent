/**
 * ui.js
 * ----------------------------------------------------------------------
 * Utilidades genéricas de interfaz compartidas por toda la aplicación:
 * cambio de vistas, notificaciones (toasts), pestañas, modal y helpers.
 * ----------------------------------------------------------------------
 */

const APP_VIEWS = ['authView', 'studentView', 'teacherView', 'adminView', 'quizView', 'resultView'];

/** Muestra una vista principal y oculta las demás. */
function switchView(viewId) {
    APP_VIEWS.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.toggle('hidden', id !== viewId);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
}

/** Escapa texto antes de insertarlo como HTML (previene inyección de markup). */
function escapeHTML(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

/* ---------------------------- Toasts ---------------------------- */

const ICONS_BY_TYPE = {
    success: 'fa-circle-check',
    error: 'fa-circle-exclamation',
    info: 'fa-circle-info',
};

function showToast(message, type = 'info', duration = 4200) {
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `<i class="fa-solid ${ICONS_BY_TYPE[type] || ICONS_BY_TYPE.info}"></i><span>${escapeHTML(message)}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
        toast.style.transition = 'opacity 0.25s ease';
        toast.style.opacity = '0';
        setTimeout(() => toast.remove(), 250);
    }, duration);
}

/** Traduce errores comunes de Supabase/Postgres a mensajes legibles en español. */
function friendlyError(error) {
    if (!error) return 'Ocurrió un error inesperado.';
    const msg = error.message || String(error);

    if (msg.includes('Invalid login credentials')) return 'Correo o contraseña incorrectos.';
    if (msg.includes('already registered')) return 'Ese correo ya está registrado.';
    if (msg.toLowerCase().includes('duplicate key')) return 'Ese registro ya existe.';
    if (msg.includes('Database error saving new user')) return 'No se pudo crear la cuenta. Verifica nombres, apellidos y programa seleccionado.';
    if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) return 'Sin conexión con el servidor. Revisa tu internet e inténtalo de nuevo.';
    if (msg.toLowerCase().includes('infinite recursion')) return 'Error de permisos en la base de datos. Contacta al administrador.';
    return msg;
}

/* ------------------------- Botón con spinner ------------------------- */

function setButtonLoading(button, isLoading, loadingText = 'Procesando...') {
    if (!button) return;
    if (isLoading) {
        button.dataset.originalHtml = button.innerHTML;
        button.disabled = true;
        button.innerHTML = `<span class="spinner"></span><span>${loadingText}</span>`;
    } else {
        button.disabled = false;
        if (button.dataset.originalHtml) button.innerHTML = button.dataset.originalHtml;
    }
}

/* ------------------------------ Tabs ------------------------------ */

function initTabs(container) {
    const tabButtons = container.querySelectorAll('.tab-btn');
    tabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            tabButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');

            const target = btn.dataset.tab;
            container.querySelectorAll('.tab-panel').forEach(panel => {
                panel.classList.toggle('hidden', panel.id !== `tabPanel${capitalize(target)}`);
            });
        });
    });
}

function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
}

/* ------------------------------ Modal ------------------------------ */

function openModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.remove('hidden');
}

function closeModal(modalId) {
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add('hidden');
}

/* ------------------- Helper para relaciones 1 a 1 de Supabase ------------------- */
/**
 * PostgREST puede devolver una relación "uno a uno" (FK con UNIQUE) como
 * objeto o como arreglo de un elemento según la versión. Esta función
 * normaliza ambos casos para leer el campo "activa" de evaluaciones_activas.
 */
function extractActiva(evalRelation) {
    if (!evalRelation) return false;
    if (Array.isArray(evalRelation)) return !!(evalRelation[0]?.activa);
    return !!evalRelation.activa;
}

/* --------------------------- Formato notas --------------------------- */

/** Escala institucional 0.0 – 5.0; se aprueba con 3.0. */
const PASS_GRADE = 3.0;

/**
 * Nota máxima con la que un estudiante puede recuperar (3.0 o menos).
 * IMPORTANTE: debe coincidir con la función SQL public.puede_recuperar().
 */
const RECOVERY_MAX_GRADE = 3.0;

/** Insignia "Recuperación" para filas de resultados. */
function tipoResultadoBadge(tipo) {
    return tipo === 'recuperacion'
        ? ' <span class="badge-recovery"><i class="fa-solid fa-rotate-right"></i> Recuperación</span>'
        : '';
}

function scoreClass(score) {
    const n = Number(score);
    if (n >= 4) return '';
    if (n >= PASS_GRADE) return 'mid';
    return 'low';
}

function formatDate(isoString) {
    try {
        const d = new Date(isoString);
        return d.toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    } catch {
        return isoString;
    }
}

/* ============================== FUNCIONES DE EXPORTACIÓN (Excel / PDF) ============================== */

/**
 * Exporta datos a formato CSV (Excel) y descarga el archivo.
 * @param {Array<Object>} data - Array de objetos con los datos a exportar.
 * @param {string} filename - Nombre del archivo (sin extensión).
 */
function exportToExcel(data, filename) {
    if (!data || !data.length) {
        showToast('No hay datos para exportar.', 'error');
        return;
    }

    const headers = Object.keys(data[0]);

    const escapeCell = value => {
        let text = String(value ?? '');
        // Evita que Excel/LibreOffice interprete contenido exportado como fórmula.
        if (/^[\s\u0000-\u001f]*[=+@-]/.test(text)) text = `'${text}`;
        text = text.replace(/"/g, '""');
        return `"${text}"`;
    };

    const csv = [
        headers.map(escapeCell).join(';'),
        ...data.map(row =>
            headers
                .map(header => escapeCell(row[header]))
                .join(';')
        ),
    ].join('\r\n');

    const blob = new Blob(
        ['\uFEFF' + csv],
        { type: 'text/csv;charset=utf-8;' }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${filename}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

/**
 * Exporta datos a PDF utilizando la ventana de impresión.
 * @param {Array<Object>} data - Array de objetos con los datos a exportar.
 * @param {string} filename - Nombre del archivo (sin extensión).
 * @param {string} title - Título del reporte.
 */
function exportToPDF(data, filename, title) {
    if (!data || !data.length) {
        showToast('No hay datos para exportar.', 'error');
        return;
    }

    const headers = Object.keys(data[0]);

    const html = `
        <html>
            <head>
                <meta charset="utf-8">
                <title>${escapeHTML(title)}</title>
                <style>
                    body { font-family: Arial, Helvetica, sans-serif; padding: 24px; color: #1f2937; }
                    h1 { font-size: 18px; margin-bottom: 4px; }
                    p.meta { font-size: 12px; color: #6b7280; }
                    table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 12px; }
                    th, td { border: 1px solid #d1d5db; padding: 6px 8px; text-align: left; }
                    th { background: #f3f4f6; }
                </style>
            </head>
            <body>
                <h1>${escapeHTML(title)}</h1>
                <p class="meta">
                    CEPRODENT &middot;
                    ${escapeHTML(new Date().toLocaleString())} &middot;
                    ${data.length} registro(s)
                </p>
                <table>
                    <thead><tr>
                        ${headers.map(h => `<th>${escapeHTML(h)}</th>`).join('')}
                    </tr></thead>
                    <tbody>
                        ${data.map(row => `
                            <tr>
                                ${headers.map(h => `<td>${escapeHTML(String(row[h] ?? ''))}</td>`).join('')}
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </body>
        </html>
    `;

    const printWindow = window.open('', '_blank');
    if (!printWindow) {
        showToast('El navegador bloqueó la ventana emergente. Permítela para exportar a PDF.', 'error', 6000);
        return;
    }
    if (!printWindow) {
        showToast('Permite las ventanas emergentes para exportar el PDF.', 'error');
        return;
    }
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => printWindow.print(), 400);
}
