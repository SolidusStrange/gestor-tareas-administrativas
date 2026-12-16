// ============================================================================
// 1. CONFIGURACIÓN Y REFERENCIAS AL DOM
//    V5.5: vencimiento y prioridad independientes por tarea.
//    V5.4: añade controles globales para expandir o contraer todas las subtareas.
//    V5.3: incorpora importación masiva de tareas y subtareas desde texto/CSV/Markdown.
//    V5.0: ya no existen "áreas" fijas (Operacional / Contabilidad). El usuario
//    crea sus propias categorías, las ordena arrastrando y puede eliminarlas.
//    Cada categoría contiene tareas y cada tarea puede tener subtareas.
// ============================================================================
const STORAGE_KEY = "work-task-board-v2";

// La columna `area` de la base de datos ya no se muestra en pantalla, pero sigue
// existiendo (y puede ser obligatoria). Se escribe siempre el mismo valor.
const DB_AREA_VALUE = "operacional";
const DEFAULT_DEADLINE_DAYS = 6;
const MAX_TASK_TITLE = 120;
const MAX_CATEGORY_NAME = 40;
const OVERVIEW_CATEGORY_SLOTS = 2;
// Una tarea sin vencer aparece como "Por vencer" cuando su fecha es hoy o cae dentro de estos días.
const DUE_SOON_DAYS = 3;

// Paleta que se ofrece al crear o editar una categoría.
const CATEGORY_COLORS = ["#5b9b8d", "#719db7", "#a48ac0", "#d29a68", "#c5869b", "#9c9b7b", "#7e9d83", "#d8b26b", "#8bb9b4", "#b49bc9", "#8aabb9", "#70aaa1"];

const ICONS = {
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5 4 4M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16z"/></svg>',
  archive: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16v13H4zM3 4h18v3H3zM9 12h6"/></svg>',
  subtasks: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6h10M10 12h10M10 18h10M3.5 6.5l1.5 1.5 3-3M3.5 12.5 5 14l3-3M3.5 18.5 5 20l3-3"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>'
};

const generalTaskList = document.getElementById("category-grid");
const dailyTaskList = document.getElementById("daily-task-list");
const dailyTasksEmpty = document.getElementById("daily-tasks-empty");
const dashboardView = document.getElementById("dashboard-view");
const archiveView = document.getElementById("archive-view");
const archiveCategoryTemplate = document.getElementById("archive-category-template");
const archivedTaskTemplate = document.getElementById("archived-task-template");
const taskDialog = document.getElementById("task-dialog");
const categoryDialog = document.getElementById("category-dialog");

// ============================================================================
// 2. UTILIDADES DE IDENTIFICACIÓN Y FECHAS
//    Las fechas se guardan siempre como YYYY-MM-DD y se muestran como DD/MM/YYYY.
// ============================================================================
function makeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  // UUID v4 de respaldo para navegadores sin crypto.randomUUID.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, char => {
    const random = Math.floor(Math.random() * 16);
    return (char === "x" ? random : (random & 0x3) | 0x8).toString(16);
  });
}

function dateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDateKey(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

const TASK_PRIORITIES = {
  urgent: { label: "Urgente", className: "tl-ribbon--red", rank: 2 },
  caution: { label: "Precaución", className: "tl-ribbon--yellow", rank: 1 },
  normal: { label: "Normal", className: "tl-ribbon--green", rank: 0 },
  done: { label: "Hecha", className: "tl-ribbon--done", rank: -1 }
};

function normalizeTaskPriority(value) {
  return Object.prototype.hasOwnProperty.call(TASK_PRIORITIES, value) && value !== "done" ? value : "normal";
}

// Valida la fecha escrita por el usuario en formato DD/MM/YYYY.
function parseDisplayDate(value) {
  if (typeof value !== "string" || !/^\d{2}\/\d{2}\/\d{4}$/.test(value.trim())) return null;
  const [day, month, year] = value.trim().split("/").map(Number);
  const parsed = new Date(year, month - 1, day);
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) return null;
  return dateKey(parsed);
}

// Convierte una fecha interna ISO a la presentación local requerida.
function formatDate(value) {
  const date = parseDateKey(value);
  if (!date) return "Fecha no definida";
  return `${String(date.getDate()).padStart(2, "0")}/${String(date.getMonth() + 1).padStart(2, "0")}/${date.getFullYear()}`;
}

// Genera marcas de tiempo DD/MM/YYYY HH:mm para checks y archivado.
function formatTimestamp(date = new Date()) {
  const pad = value => String(value).padStart(2, "0");
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// Acepta tanto timestamps locales como ISO.
function formatSavedTimestamp(value) {
  if (typeof value !== "string" || !value) return "";
  if (/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : formatTimestamp(parsed);
}

function todayLongLabel() {
  return formatTimestamp();
}

function pluralize(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function isHexColor(value) {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
}

// ============================================================================
// 3. ESTADO, PREFERENCIAS DE PANTALLA Y SINCRONIZACIÓN LOCAL
//
//    state = {
//      categories: [{ id, name, daysLimit, color, bg }],        // en el orden elegido por el usuario
//      tasks:      { [categoryId]: [task] },                     // tareas activas por categoría
//      archived:   [{ ...task, categoryId, categoryName, archivedAt }]
//    }
//    task    = { id, text, completed, completedAt, dueDate, createdAt, subtasks: [subtask] }
//    subtask = { id, text, completed, completedAt, createdAt }
// ============================================================================
function createInitialState() {
  return { categories: [], tasks: {}, archived: [] };
}

let state = createInitialState();

// Preferencias solo de pantalla (no viajan a Supabase): qué categorías están
// minimizadas y qué tareas tienen abierta su lista de subtareas.
const uiPrefs = { collapsedCategories: new Set(), expandedTasks: new Set() };
// Tareas cuyo formulario para crear una subtarea está abierto (solo estado de interfaz).
const subtaskComposerTasks = new Set();

// Estado de sesión y sincronización. Supabase es la fuente de verdad.
let currentUser = null;
let cloudReady = false;
let cloudSaveTimer = null;
let cloudSaveQueue = Promise.resolve();
let cloudSyncErrorShown = false;
let cloudRefreshInFlight = false;
let lastSyncedSnapshot = null;
let schemaChecked = false;

let currentView = "dashboard";
let editingTask = null;        // { categoryId, taskId }
let editingCategoryId = null;  // null = el diálogo está creando una categoría nueva
let dragPayload = null;
let pendingFocus = null;       // Dónde devolver el foco tras volver a dibujar el tablero.
let lastRenderedDate = dateKey();
const lastCategoryPercents = new Map();
// Filtros de la lista (solo de pantalla). "all" = sin filtrar. Se combinan entre sí.
const filters = { category: "all", due: "all", priority: "all" };
// El heatmap abre siempre en el mes actual; la navegación no altera los datos.
let heatmapMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);

function cloneAppState(value) {
  return JSON.parse(JSON.stringify(value));
}

function setCloudStatus(message, kind = "ok") {
  const text = document.getElementById("cloud-status-text");
  const container = document.getElementById("cloud-status");
  if (text) text.textContent = message;
  if (container) {
    container.classList.toggle("status-error", kind === "error");
    container.classList.toggle("status-saving", kind === "saving");
  }
}

function userCacheKey(userId) {
  return `${STORAGE_KEY}:cache:${userId}`;
}

function userPreferencesKey(userId) {
  return `${STORAGE_KEY}:preferences:${userId}`;
}

function loadUiPrefs(userId) {
  try {
    const saved = JSON.parse(localStorage.getItem(userPreferencesKey(userId)) || "{}");
    uiPrefs.collapsedCategories = new Set(Array.isArray(saved.collapsedCategories) ? saved.collapsedCategories : []);
    uiPrefs.expandedTasks = new Set(Array.isArray(saved.expandedTasks) ? saved.expandedTasks : []);
  } catch (_) {
    uiPrefs.collapsedCategories = new Set();
    uiPrefs.expandedTasks = new Set();
  }
}

function saveUiPrefs() {
  if (!currentUser) return;
  try {
    localStorage.setItem(userPreferencesKey(currentUser.id), JSON.stringify({
      collapsedCategories: [...uiPrefs.collapsedCategories],
      expandedTasks: [...uiPrefs.expandedTasks]
    }));
  } catch (_) { /* Las preferencias de pantalla son opcionales. */ }
}

// Elimina de las preferencias los identificadores que ya no existen.
function pruneUiPrefs() {
  const categoryIds = new Set(state.categories.map(category => category.id));
  // Una tarea vacía no debe conservar un panel abierto de una sesión anterior.
  // Esto limpia las preferencias antiguas que dejaban «+ Añadir subtarea» visible
  // incluso después de cancelar o eliminar la última subtarea.
  const tasksWithSubtasks = new Set(
    allActiveTasks()
      .filter(({ task }) => Array.isArray(task.subtasks) && task.subtasks.length > 0)
      .map(({ task }) => task.id)
  );
  uiPrefs.collapsedCategories = new Set([...uiPrefs.collapsedCategories].filter(id => categoryIds.has(id)));
  uiPrefs.expandedTasks = new Set([...uiPrefs.expandedTasks].filter(id => tasksWithSubtasks.has(id)));
  saveUiPrefs();
}

// Guarda la caché local y programa la sincronización con Supabase (con pausa de 250 ms
// para agrupar varios cambios seguidos en una sola escritura).
function saveState() {
  try {
    if (currentUser) localStorage.setItem(userCacheKey(currentUser.id), JSON.stringify(state));
  } catch (error) {
    console.warn("No se pudo actualizar la caché local por usuario.", error);
  }

  if (!cloudReady || !currentUser) return;
  setCloudStatus("Guardando cambios…", "saving");
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = setTimeout(() => {
    cloudSaveTimer = null;
    const snapshot = cloneAppState(state);
    cloudSaveQueue = cloudSaveQueue
      .catch(() => {})
      .then(() => persistCloudSnapshot(snapshot))
      .then(() => {
        cloudSyncErrorShown = false;
        if (!cloudSaveTimer) setCloudStatus("Sincronizado con Supabase", "ok");
      })
      .catch(error => {
        console.error("Error al sincronizar con Supabase:", error);
        setCloudStatus("Error de sincronización", "error");
        if (!cloudSyncErrorShown) {
          cloudSyncErrorShown = true;
          window.alert(`No se pudo sincronizar el último cambio con Supabase.\n\n${error.message || error}\n\nRevisa la conexión: la aplicación reintentará guardar al volver a esta pestaña.`);
        }
      });
  }, 250);
}

// ============================================================================
// 4. CÁLCULOS DE PROGRESO, SUBTAREAS, VENCIMIENTOS Y PRIORIDAD
// ============================================================================
function progressPercent(tasks) {
  if (!tasks.length) return 0;
  return Math.round((tasks.filter(task => task.completed).length / tasks.length) * 100);
}

// Cambia gradualmente de rojo a amarillo y verde según el porcentaje completado.
function progressColor(percent) {
  const hue = Math.max(0, Math.min(100, percent)) * 1.2;
  return `hsl(${hue}, 70%, 43%)`;
}

// Avance de una tarea según sus subtareas. Sin subtareas no hay barra que mostrar.
function taskProgress(task) {
  const total = task.subtasks.length;
  const done = task.subtasks.filter(subtask => subtask.completed).length;
  return { total, done, percent: total ? Math.round((done / total) * 100) : (task.completed ? 100 : 0) };
}

// Una tarea con subtareas se completa sola cuando todas están hechas, y vuelve a
// quedar pendiente si se desmarca (o se agrega) alguna. Sin subtareas, el check
// de la tarea es manual.
function syncTaskCompletion(task) {
  if (!task.subtasks.length) return;
  const allDone = task.subtasks.every(subtask => subtask.completed);
  if (allDone && !task.completed) {
    task.completed = true;
    task.completedAt = formatTimestamp();
  } else if (!allDone && task.completed) {
    task.completed = false;
    task.completedAt = null;
  }
}

function dayDifferenceFromToday(dateValue) {
  const target = parseDateKey(dateValue);
  if (!target) return 0;
  const now = new Date();
  // UTC evita errores de un día al cruzar cambios de horario de verano.
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const targetUtc = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.round((todayUtc - targetUtc) / 86400000);
}

// La prioridad es una decisión manual de cada tarea; el vencimiento se calcula aparte.
function allActiveTasks() {
  return state.categories.flatMap(category => (state.tasks[category.id] || []).map(task => ({ task, category })));
}

function getCategory(categoryId) {
  return state.categories.find(category => category.id === categoryId) || null;
}

function getTask(categoryId, taskId) {
  return (state.tasks[categoryId] || []).find(task => task.id === taskId) || null;
}

function updateProgressElement(fillElement, percent) {
  fillElement.style.width = `${percent}%`;
  fillElement.style.backgroundColor = progressColor(percent);
}

// Cuenta prioridades manuales entre las tareas pendientes de cada categoría.
function getCategoryTaskStats(category) {
  const tasks = state.tasks[category.id] || [];
  let yellow = 0;
  let red = 0;
  for (const task of tasks) {
    if (task.completed) continue;
    const priority = normalizeTaskPriority(task.priority);
    if (priority === "caution") yellow += 1;
    if (priority === "urgent") red += 1;
  }
  return { tasks, pending: tasks.filter(task => !task.completed), completed: tasks.filter(task => task.completed), yellow, red };
}

// ============================================================================
// 5. RENDERIZADO DEL DASHBOARD
//    render…() solo dibuja a partir de `state`; guardar es trabajo de saveState().
// ============================================================================
function updateOverview() {
  const entries = allActiveTasks();
  const activeTasks = entries.map(item => item.task);
  const completed = activeTasks.filter(task => task.completed).length;
  const overall = progressPercent(activeTasks);
  document.getElementById("overall-percent").textContent = `${overall}%`;
  document.getElementById("overall-detail").textContent = `${completed} de ${activeTasks.length} tareas completadas`;
  updateProgressElement(document.getElementById("overall-progress-fill"), overall);
  document.getElementById("overall-progress").setAttribute("aria-valuenow", String(overall));

  renderOverviewCategories();
  document.getElementById("nav-archived-count").textContent = state.archived.length;
}

// Tarjeta "Progreso global": muestra las categorías con más tareas pendientes,
// que son las que más atención necesitan. En empate, manda el orden del tablero.
function renderOverviewCategories() {
  const container = document.getElementById("overview-categories");
  container.replaceChildren();
  if (!state.categories.length) {
    const empty = document.createElement("p");
    empty.className = "overview-empty-note";
    empty.textContent = "Crea una categoría para ver su avance aquí.";
    container.appendChild(empty);
    return;
  }
  const ranked = state.categories
    .map((category, index) => ({ category, index, stats: getCategoryTaskStats(category) }))
    .sort((a, b) => b.stats.pending.length - a.stats.pending.length || a.index - b.index)
    .slice(0, OVERVIEW_CATEGORY_SLOTS);

  for (const { category, stats } of ranked) {
    const percent = progressPercent(stats.tasks);
    const item = document.createElement("div");
    item.className = "group-progress-item";
    const copy = document.createElement("div");
    copy.className = "group-progress-copy";
    const name = document.createElement("span");
    name.className = "group-progress-name";
    const dot = document.createElement("i");
    dot.className = "group-dot";
    dot.style.backgroundColor = category.color;
    name.append(dot, category.name);
    const value = document.createElement("strong");
    value.textContent = `${percent}%`;
    copy.append(name, value);
    const track = document.createElement("div");
    track.className = "mini-progress-track";
    const fill = document.createElement("div");
    fill.className = "mini-progress-fill";
    updateProgressElement(fill, percent);
    track.appendChild(fill);
    const detail = document.createElement("span");
    detail.className = "group-progress-detail";
    detail.textContent = `${stats.completed.length} de ${stats.tasks.length} completadas`;
    item.append(copy, track, detail);
    container.appendChild(item);
  }
}

// Actualiza la barra de una tarjeta. La animación solo se repite si el valor cambió.
function setCategoryProgress(track, fill, percent, name, animate) {
  track.setAttribute("aria-valuenow", String(percent));
  track.setAttribute("aria-label", `Progreso de ${name}: ${percent}%`);
  fill.style.setProperty("--progress-target", `${percent}%`);
  fill.style.backgroundColor = progressColor(percent);
  fill.classList.remove("progress-animate");
  if (animate) {
    void fill.offsetWidth; // Forzar reflow permite repetir la animación.
    fill.classList.add("progress-animate");
  }
}

// ----------------------------------------------------------------------------
// LISTA ÚNICA DE TAREAS
// Cada tarea tiene fecha de vencimiento y prioridad propias. La prioridad no se
// infiere de la categoría: la elige el usuario (Urgente / Precaución / Normal).
// ----------------------------------------------------------------------------
function getTaskStatus(task) {
  if (task.completed) return { level: "done", overdue: false, soon: false, elapsedDays: 0, daysLeft: 0 };
  const elapsedDays = dayDifferenceFromToday(task.dueDate); // > 0: venció
  const daysLeft = -elapsedDays;
  return {
    level: normalizeTaskPriority(task.priority),
    overdue: elapsedDays > 0,
    soon: elapsedDays <= 0 && daysLeft <= DUE_SOON_DAYS,
    elapsedDays,
    daysLeft
  };
}

function taskMatchesFilters(category, status) {
  if (filters.category !== "all" && category.id !== filters.category) return false;
  if (filters.due === "overdue" && !status.overdue) return false;
  if (filters.due === "soon" && !status.soon) return false;
  if (filters.priority !== "all" && status.level !== filters.priority) return false;
  return true;
}

function filtersAreActive() {
  return filters.category !== "all" || filters.due !== "all" || filters.priority !== "all";
}

// Pendientes primero; luego prioridad Urgente > Precaución > Normal y fecha más próxima.
// Las completadas quedan al final.
function sortTaskList(entries) {
  return entries.map((entry, index) => ({ ...entry, index })).sort((a, b) =>
    Number(a.task.completed) - Number(b.task.completed) ||
    TASK_PRIORITIES[b.status.level].rank - TASK_PRIORITIES[a.status.level].rank ||
    a.task.dueDate.localeCompare(b.task.dueDate) ||
    a.index - b.index
  );
}

function createRibbon(className, text, title) {
  const ribbon = document.createElement("span");
  ribbon.className = `tl-ribbon ${className}`;
  ribbon.textContent = text;
  if (title) ribbon.title = title;
  return ribbon;
}

function createTaskRibbons(task, status) {
  const wrap = document.createElement("span");
  wrap.className = "tl-ribbons";
  const priority = TASK_PRIORITIES[status.level];
  const priorityDetail = status.level === "done" ? "Tarea completada" : `Prioridad: ${priority.label}`;
  wrap.appendChild(createRibbon(priority.className, priority.label, priorityDetail));
  if (status.overdue) {
    wrap.appendChild(createRibbon("tl-ribbon--overdue", `Vencida · ${status.elapsedDays} d`, `Venció el ${formatDate(task.dueDate)}`));
  } else if (status.soon) {
    wrap.appendChild(createRibbon("tl-ribbon--soon", status.daysLeft === 0 ? "Vence hoy" : `Vence en ${status.daysLeft} d`, `Fecha de vencimiento: ${formatDate(task.dueDate)}`));
  }
  return wrap;
}

// Categoría de la tarea, al final de la fila.
function createCategoryChip(category) {
  const chip = document.createElement("span");
  chip.className = "tl-cat-chip";
  chip.title = `Categoría: ${category.name}`;
  const dot = document.createElement("i");
  dot.className = "tl-cat-dot";
  dot.setAttribute("aria-hidden", "true");
  const name = document.createElement("span");
  name.textContent = category.name;
  chip.append(dot, name);
  return chip;
}

// Barra de categorías: sirve de filtro (clic) y de acceso a editar cada categoría (lápiz).
function renderCategoryBar(generalEntries) {
  const bar = document.getElementById("category-bar");
  bar.replaceChildren();
  if (filters.category !== "all" && !getCategory(filters.category)) filters.category = "all";

  const makePill = (id, name, count, category) => {
    const pill = document.createElement("span");
    pill.className = `tl-cat-pill${filters.category === id ? " is-active" : ""}`;
    if (category) pill.style.setProperty("--cat-ink", category.color);
    const main = document.createElement("button");
    main.type = "button";
    main.className = "tl-cat-pill-main";
    main.dataset.filterCategory = id;
    main.setAttribute("aria-pressed", String(filters.category === id));
    if (category) {
      const dot = document.createElement("i");
      dot.className = "tl-cat-dot";
      dot.setAttribute("aria-hidden", "true");
      main.appendChild(dot);
    }
    const label = document.createElement("span");
    label.className = "tl-cat-pill-name";
    label.textContent = name;
    const badge = document.createElement("b");
    badge.className = "tl-cat-pill-count";
    badge.textContent = count;
    badge.title = pluralize(count, "tarea pendiente", "tareas pendientes");
    main.append(label, badge);
    pill.appendChild(main);
    if (category) {
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "tl-cat-pill-edit";
      edit.dataset.editCategory = category.id;
      edit.title = `Editar categoría «${category.name}»`;
      edit.setAttribute("aria-label", edit.title);
      edit.innerHTML = ICONS.edit;
      pill.appendChild(edit);
    }
    return pill;
  };

  const pendingByCategory = new Map();
  let pendingTotal = 0;
  for (const { task, category } of generalEntries) {
    if (task.completed) continue;
    pendingTotal += 1;
    pendingByCategory.set(category.id, (pendingByCategory.get(category.id) || 0) + 1);
  }
  bar.appendChild(makePill("all", "Todas", pendingTotal, null));
  for (const category of state.categories) {
    bar.appendChild(makePill(category.id, category.name, pendingByCategory.get(category.id) || 0, category));
  }
}

// Marca los botones de plazo y prioridad activos y muestra/oculta «Limpiar filtros».
function renderFilterState(visibleCount, totalCount) {
  for (const button of document.querySelectorAll("[data-filter-due]")) {
    const active = button.dataset.filterDue === filters.due;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  }
  for (const button of document.querySelectorAll("[data-filter-priority]")) {
    const active = button.dataset.filterPriority === filters.priority;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  }
  document.getElementById("filter-clear").classList.toggle("hidden", !filtersAreActive());
  document.getElementById("filter-result-count").textContent = filtersAreActive()
    ? `Mostrando ${visibleCount} de ${pluralize(totalCount, "tarea", "tareas")}`
    : pluralize(totalCount, "tarea", "tareas");
}

// Botones de subtareas, edición y archivo de cada tarea. Cada botón declara su
// acción en data-action; el listener del tablero decide qué hacer (sección 11).
function createTaskActions(expanded) {
  const actions = document.createElement("span");
  actions.className = "task-actions tl-actions";
  actions.innerHTML =
    `<button class="task-action subtasks-toggle-button" type="button" data-action="toggle-subtasks" aria-expanded="${expanded}" title="Subtareas" aria-label="Mostrar u ocultar subtareas">${ICONS.subtasks}</button>` +
    `<button class="task-action edit-task-button" type="button" data-action="edit-task" title="Editar tarea" aria-label="Editar tarea">${ICONS.edit}</button>` +
    `<button class="task-action archive-task-button" type="button" data-action="archive-task" title="Archivar tarea" aria-label="Archivar tarea">${ICONS.archive}</button>`;
  return actions;
}

// Barra de progreso de la tarea (solo si tiene subtareas). También abre y cierra la lista.
function createTaskProgress(progress, expanded) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "task-progress-row";
  button.dataset.action = "toggle-subtasks";
  button.setAttribute("aria-expanded", String(expanded));
  button.setAttribute("aria-label", `Subtareas: ${progress.done} de ${progress.total} completadas. ${expanded ? "Ocultar" : "Mostrar"} lista`);
  const track = document.createElement("span");
  track.className = "task-progress-track";
  track.setAttribute("aria-hidden", "true");
  const fill = document.createElement("span");
  fill.className = "task-progress-fill";
  updateProgressElement(fill, progress.percent);
  track.appendChild(fill);
  const label = document.createElement("span");
  label.className = "task-progress-label";
  label.textContent = `${progress.done}/${progress.total}`;
  const chevron = document.createElement("span");
  chevron.className = "task-progress-chevron";
  chevron.setAttribute("aria-hidden", "true");
  chevron.innerHTML = ICONS.chevron;
  button.append(track, label, chevron);
  return button;
}

function createSubtaskRow(subtask) {
  const row = document.createElement("li");
  row.className = `subtask-item${subtask.completed ? " completed" : ""}`;
  row.dataset.subtaskId = subtask.id;
  if (subtask.completedAt) row.title = `Completada: ${formatSavedTimestamp(subtask.completedAt)}`;

  const check = document.createElement("label");
  check.className = "subtask-check";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = "task-checkbox subtask-checkbox";
  checkbox.checked = subtask.completed;
  checkbox.setAttribute("aria-label", `${subtask.completed ? "Marcar pendiente" : "Completar"}: ${subtask.text}`);
  const custom = document.createElement("span");
  custom.className = "custom-checkbox";
  custom.setAttribute("aria-hidden", "true");
  custom.innerHTML = "<span>✓</span>";
  check.append(checkbox, custom);

  const title = document.createElement("input");
  title.type = "text";
  title.className = "subtask-title";
  title.maxLength = MAX_TASK_TITLE;
  title.value = subtask.text;
  title.dataset.original = subtask.text;
  title.setAttribute("aria-label", "Nombre de la subtarea (edítalo y presiona Enter)");

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "subtask-delete";
  remove.dataset.action = "delete-subtask";
  remove.title = "Eliminar subtarea";
  remove.setAttribute("aria-label", `Eliminar subtarea: ${subtask.text}`);
  remove.textContent = "×";

  row.append(check, title, remove);
  return row;
}

// Lista de subtareas y control para iniciar/cerrar el formulario de alta.
function createSubtaskPanel(task) {
  const panel = document.createElement("div");
  panel.className = "subtask-panel";
  if (task.subtasks.length) {
    const list = document.createElement("ul");
    list.className = "subtask-list";
    for (const subtask of task.subtasks) list.appendChild(createSubtaskRow(subtask));
    panel.appendChild(list);
  }

  if (subtaskComposerTasks.has(task.id)) {
    const add = document.createElement("div");
    add.className = "subtask-add";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "subtask-add-input";
    input.maxLength = MAX_TASK_TITLE;
    input.placeholder = "Escribe una subtarea y presiona Enter";
    input.setAttribute("aria-label", `Nueva subtarea para: ${task.text}`);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "subtask-add-button";
    button.dataset.action = "add-subtask";
    button.title = "Guardar subtarea";
    button.setAttribute("aria-label", "Guardar subtarea");
    button.textContent = "+";

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "subtask-add-cancel-button";
    cancel.dataset.action = "cancel-subtask";
    cancel.title = "Cancelar y cerrar";
    cancel.setAttribute("aria-label", "Cancelar y cerrar el formulario de subtarea");
    cancel.textContent = "×";

    add.append(input, button, cancel);
    panel.appendChild(add);
  } else {
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "subtask-add-trigger";
    trigger.dataset.action = "open-subtask-composer";
    trigger.title = "Crear una subtarea";
    trigger.textContent = "+ Añadir subtarea";
    panel.appendChild(trigger);
  }
  return panel;
}

// Fila de tarea: check, nombre, cintas, fecha, categoría y acciones; debajo, la barra de
// progreso y la lista de subtareas cuando corresponde.
function renderTask(task, category, status) {
  const progress = taskProgress(task);
  const hasSubtasks = progress.total > 0;
  const composerOpen = subtaskComposerTasks.has(task.id);
  const expanded = uiPrefs.expandedTasks.has(task.id);
  // No renderizar el panel vacío solo porque exista una preferencia antigua.
  // El panel sin subtareas solo se muestra durante la creación explícita.
  const showSubtaskPanel = expanded && (hasSubtasks || composerOpen);

  const row = document.createElement("li");
  row.className = `tl-row${task.completed ? " completed" : ""}${status.overdue ? " is-overdue" : ""}${hasSubtasks ? " has-subtasks" : ""}${showSubtaskPanel ? " subtasks-open" : ""}`;
  row.dataset.taskId = task.id;
  row.dataset.categoryId = category.id;
  row.style.setProperty("--cat-ink", category.color);

  const line = document.createElement("div");
  line.className = "tl-line";

  const label = document.createElement("label");
  label.className = "tl-main";
  const checkbox = document.createElement("input");
  checkbox.className = "task-checkbox";
  checkbox.type = "checkbox";
  checkbox.checked = task.completed;
  checkbox.setAttribute("aria-label", `${task.completed ? "Marcar pendiente" : "Completar"}: ${task.text}`);
  const customCheckbox = document.createElement("span");
  customCheckbox.className = "custom-checkbox";
  customCheckbox.setAttribute("aria-hidden", "true");
  customCheckbox.innerHTML = "<span>✓</span>";
  const copy = document.createElement("span");
  copy.className = "tl-copy";
  const name = document.createElement("span");
  name.className = "tl-name";
  name.textContent = task.text;
  name.title = task.text;
  copy.appendChild(name);
  if (task.completedAt) {
    const completedAt = document.createElement("small");
    completedAt.className = "tl-completion";
    completedAt.textContent = `Completada: ${formatSavedTimestamp(task.completedAt)}`;
    copy.appendChild(completedAt);
  }
  label.append(checkbox, customCheckbox, copy);

  const date = document.createElement("span");
  date.className = "tl-date";
  date.textContent = formatDate(task.dueDate);

  line.append(label, createTaskRibbons(task, status), date, createCategoryChip(category), createTaskActions(showSubtaskPanel));
  row.appendChild(line);
  if (hasSubtasks) row.appendChild(createTaskProgress(progress, showSubtaskPanel));
  if (showSubtaskPanel) row.appendChild(createSubtaskPanel(task));
  return row;
}

function renderBoardEmptyState() {
  const empty = document.createElement("div");
  empty.className = "board-empty-state";
  empty.innerHTML =
    "<strong>Todavía no tienes categorías</strong>" +
    "<p>Una categoría agrupa tareas relacionadas, por ejemplo «Contabilidad», «Proyecto X» o «Casa». Crea la primera para empezar.</p>" +
    '<button class="button button-primary" type="button" data-open-category>+ Crear primera categoría</button>';
  return empty;
}

// El selector de la barra de alta rápida lista todas las categorías, en el orden del tablero.
function refreshQuickAddOptions() {
  const select = document.getElementById("dashboard-quick-category");
  const previous = select.value;
  select.replaceChildren(new Option(state.categories.length ? "Seleccionar categoría" : "Primero crea una categoría", ""));
  for (const category of state.categories) select.appendChild(new Option(category.name, category.id));
  select.value = [...select.options].some(option => option.value === previous) ? previous : "";
  select.disabled = !state.categories.length;
  const dateInput = document.getElementById("dashboard-quick-date");
  if (!dateInput.value) dateInput.value = formatDate(dateKey());
}

// Los textos a medio escribir en "Añadir subtarea" sobreviven a un nuevo dibujado.
function captureDrafts() {
  const drafts = new Map();
  for (const input of dashboardView.querySelectorAll(".subtask-add-input")) {
    const taskId = input.closest(".tl-row")?.dataset.taskId;
    if (taskId && input.value) drafts.set(taskId, input.value);
  }
  return drafts;
}

function restoreDrafts(drafts) {
  for (const [taskId, value] of drafts) {
    const input = dashboardView.querySelector(`.tl-row[data-task-id="${CSS.escape(taskId)}"] .subtask-add-input`);
    if (input && !input.value) input.value = value;
  }
}

function applyPendingFocus() {
  if (!pendingFocus) return;
  const target = pendingFocus;
  pendingFocus = null;
  let element = null;
  if (target.type === "subtask-add") {
    element = dashboardView.querySelector(`.tl-row[data-task-id="${CSS.escape(target.taskId)}"] .subtask-add-input`);
  } else if (target.type === "subtask-add-trigger") {
    element = dashboardView.querySelector(`.tl-row[data-task-id="${CSS.escape(target.taskId)}"] .subtask-add-trigger`);
  } else if (target.type === "subtasks-toggle") {
    element = dashboardView.querySelector(`.tl-row[data-task-id="${CSS.escape(target.taskId)}"] .subtasks-toggle-button`);
  }
  element?.focus({ preventScroll: false });
}

// Las tareas diarias pendientes se muestran en Diario solo durante el día en que se crearon.
// Al cambiar de fecha, la misma tarea aparece en Generales sin escribir cambios en Supabase.
function renderTaskList() {
  const drafts = captureDrafts();
  const today = dateKey();
  const dailyEntries = [];
  const generalEntries = [];
  for (const { task, category } of allActiveTasks()) {
    const entries = !task.completed && task.dailyDate === today ? dailyEntries : generalEntries;
    entries.push({ task, category, status: getTaskStatus(task) });
  }

  renderCategoryBar(generalEntries);
  document.getElementById("categories-summary").textContent =
    `${pluralize(state.categories.length, "categoría", "categorías")} · ${pluralize(generalEntries.length, "tarea", "tareas")}`;
  const visible = sortTaskList(generalEntries).filter(({ category, status }) => taskMatchesFilters(category, status));
  dailyTaskList.replaceChildren();
  for (const { task, category, status } of sortTaskList(dailyEntries)) {
    dailyTaskList.appendChild(renderTask(task, category, status));
  }
  dailyTasksEmpty.classList.toggle("hidden", dailyEntries.length > 0);
  generalTaskList.replaceChildren();
  for (const { task, category, status } of visible) {
    generalTaskList.appendChild(renderTask(task, category, status));
  }
  updateBulkSubtasksButton();

  if (!visible.length) {
    const empty = document.createElement("li");
    empty.className = "tl-empty";
    if (!state.categories.length) {
      empty.appendChild(renderBoardEmptyState());
    } else if (!generalEntries.length) {
      empty.textContent = "No hay tareas generales. Agrégalas desde «Nueva tarea».";
    } else {
      empty.textContent = "Ninguna tarea coincide con los filtros elegidos.";
    }
    generalTaskList.appendChild(empty);
  }
  renderFilterState(visible.length, generalEntries.length);
  restoreDrafts(drafts);
}

function renderDashboard() {
  renderTaskList();
  refreshQuickAddOptions();
  updateOverview();
  renderMonthlyHeatmap();
  applyPendingFocus();
}

// ============================================================================
// 6. ANALÍTICA DEL DASHBOARD
//    Calendario mensual tipo heatmap; cada día refleja el riesgo más alto entre
//    sus tareas activas.
// ============================================================================
function getHeatmapLevel(task) {
  if (task.completed) return "ok";
  const elapsedDays = dayDifferenceFromToday(task.dueDate);
  if (elapsedDays > 0) return "red";
  if (elapsedDays >= -1) return "orange";
  if (elapsedDays >= -DUE_SOON_DAYS) return "yellow";
  return "ok";
}

function changeHeatmapMonth(offset) {
  heatmapMonth = new Date(heatmapMonth.getFullYear(), heatmapMonth.getMonth() + offset, 1);
  renderMonthlyHeatmap();
}

function renderMonthlyHeatmap() {
  const rows = state.categories.map(category => getCategoryTaskStats(category));
  const pendingTotal = rows.reduce((sum, item) => sum + item.pending.length, 0);
  const yellowTotal = rows.reduce((sum, item) => sum + item.yellow, 0);
  const redTotal = rows.reduce((sum, item) => sum + item.red, 0);
  renderRiskMetric("yellow", yellowTotal, pendingTotal);
  renderRiskMetric("red", redTotal, pendingTotal);

  const calendar = document.getElementById("monthly-heatmap-grid");
  const monthLabel = document.getElementById("heatmap-month-label");
  const monthTotal = document.getElementById("heatmap-month-total");
  if (!calendar || !monthLabel || !monthTotal) return;

  const year = heatmapMonth.getFullYear();
  const month = heatmapMonth.getMonth();
  monthLabel.textContent = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" }).format(heatmapMonth);
  monthLabel.textContent = monthLabel.textContent.charAt(0).toUpperCase() + monthLabel.textContent.slice(1);

  // Agrupa tareas activas por su fecha de vencimiento. Las archivadas no participan.
  // Se conserva la categoría para mostrarla en el detalle emergente de cada día.
  const tasksByDate = new Map();
  for (const { task, category } of allActiveTasks()) {
    if (!parseDateKey(task.dueDate)) continue;
    const key = task.dueDate;
    if (!tasksByDate.has(key)) tasksByDate.set(key, []);
    tasksByDate.get(key).push({ task, category, level: getHeatmapLevel(task) });
  }

  const taskCountInMonth = [...tasksByDate.entries()]
    .filter(([key]) => {
      const date = parseDateKey(key);
      return date && date.getFullYear() === year && date.getMonth() === month;
    })
    .reduce((sum, [, items]) => sum + items.length, 0);
  monthTotal.textContent = pluralize(taskCountInMonth, "tarea", "tareas");

  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const totalCells = Math.ceil((mondayOffset + daysInMonth) / 7) * 7;
  const fragment = document.createDocumentFragment();
  const severity = { ok: 0, yellow: 1, orange: 2, red: 3 };

  for (let index = 0; index < totalCells; index += 1) {
    const day = index - mondayOffset + 1;
    if (day < 1 || day > daysInMonth) {
      const blank = document.createElement("span");
      blank.className = "heatmap-day heatmap-day-blank";
      blank.setAttribute("aria-hidden", "true");
      fragment.appendChild(blank);
      continue;
    }

    const date = new Date(year, month, day);
    const key = dateKey(date);
    const items = tasksByDate.get(key) || [];
    const worst = items.reduce((current, item) => severity[item.level] > severity[current] ? item.level : current, "ok");
    const cell = document.createElement("div");
    const isToday = key === dateKey();
    cell.className = `heatmap-day heatmap-level-${items.length ? worst : "empty"}${isToday ? " heatmap-day-today" : ""}`;
    cell.setAttribute("role", "gridcell");
    cell.setAttribute("aria-label", `${formatDate(key)}${isToday ? ", hoy" : ""}: ${pluralize(items.length, "tarea", "tareas")}${items.length ? `, estado ${worst === "ok" ? "en plazo" : worst === "yellow" ? "seguimiento" : worst === "orange" ? "próximo al límite" : "crítico"}` : ""}`);

    const number = document.createElement("span");
    number.className = "heatmap-day-number";
    number.textContent = String(day);
    cell.appendChild(number);

    if (items.length) {
      const count = document.createElement("span");
      count.className = "heatmap-day-count";
      count.textContent = String(items.length);
      cell.appendChild(count);
      const detail = items.map(({ task, category, level }) => {
        const label = level === "ok" ? (task.completed ? "Completada" : "En plazo") : level === "yellow" ? "Seguimiento" : level === "orange" ? "Próximo al límite" : "Crítica";
        return `${task.text} · ${category.name} · ${label}`;
      });
      cell.title = `${formatDate(key)}${isToday ? " · HOY" : ""}\n${detail.join("\n")}`;
    } else {
      cell.title = `${formatDate(key)}${isToday ? " · HOY" : ""} · Sin tareas`;
    }
    fragment.appendChild(cell);
  }

  calendar.replaceChildren(fragment);
  calendar.setAttribute("aria-label", `Calendario de riesgo de ${monthLabel.textContent}. ${taskCountInMonth} tareas activas en el mes.`);
  const nextButton = document.getElementById("heatmap-next-month");
  if (nextButton) {
    const current = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    nextButton.disabled = heatmapMonth >= current;
    nextButton.title = nextButton.disabled ? "No hay meses futuros disponibles" : "Mes siguiente";
  }
}

// Actualiza el gráfico de torta de cada nivel de prioridad.
function renderRiskMetric(level, count, pendingTotal) {
  const percent = pendingTotal > 0 ? Math.round((count / pendingTotal) * 100) : 0;
  const countNode = document.getElementById(`${level}-count`);
  const shareNode = document.getElementById(`${level}-share`);
  const donut = document.getElementById(`${level}-donut`);
  const color = level === "red" ? "var(--risk-red)" : "var(--risk-yellow)";
  if (!countNode || !shareNode || !donut) return;

  countNode.textContent = String(count);
  shareNode.textContent = `${percent}%`;
  donut.style.background = `conic-gradient(${color} 0% ${percent}%, var(--chart-track) ${percent}% 100%)`;
  const label = level === "red" ? "tareas urgentes" : "tareas en precaución";
  donut.setAttribute("aria-label", `${count} ${label}, ${percent}% de las tareas pendientes`);
}

// ============================================================================
// 7. VISTA DE ARCHIVADOS
//    Cada registro conserva su categoría (aunque luego se elimine) y sus subtareas.
// ============================================================================
function renderArchive() {
  const list = document.getElementById("archive-list");
  list.replaceChildren();
  document.getElementById("archive-total").textContent = `${pluralize(state.archived.length, "tarea archivada", "tareas archivadas")}`;
  if (!state.archived.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "Todavía no hay tareas archivadas. Las tareas que archives aparecerán aquí agrupadas por categoría.";
    list.appendChild(empty);
    return;
  }

  // Agrupa por categoría; las tareas de categorías eliminadas se agrupan por el nombre que guardaron.
  const archiveGroups = new Map();
  for (const archived of state.archived) {
    const key = archived.categoryId || `deleted:${archived.categoryName || ""}`;
    if (!archiveGroups.has(key)) archiveGroups.set(key, []);
    archiveGroups.get(key).push(archived);
  }
  const categoryOrder = state.categories.map(category => category.id);
  const sortedKeys = [...archiveGroups.keys()].sort((a, b) => {
    const ai = categoryOrder.indexOf(a);
    const bi = categoryOrder.indexOf(b);
    if (ai === -1 && bi === -1) return 0;
    if (ai === -1) return 1;
    if (bi === -1) return -1;
    return ai - bi;
  });

  for (const key of sortedKeys) {
    const items = archiveGroups.get(key);
    const first = items[0];
    const category = getCategory(first.categoryId);
    const fragment = archiveCategoryTemplate.content.cloneNode(true);
    fragment.querySelector(".archive-category-title").textContent = category?.name || first.categoryName || "Categoría eliminada";
    const note = fragment.querySelector(".archive-category-group");
    note.hidden = Boolean(category);
    note.textContent = category ? "" : "Categoría eliminada";
    fragment.querySelector(".archive-category-count").textContent = pluralize(items.length, "tarea", "tareas");
    const ul = fragment.querySelector(".archived-list");

    for (const item of items) {
      const taskFragment = archivedTaskTemplate.content.cloneNode(true);
      const subtaskInfo = item.subtasks.length ? ` · Subtareas ${item.subtasks.filter(subtask => subtask.completed).length}/${item.subtasks.length}` : "";
      taskFragment.querySelector(".archived-name").textContent = item.text;
      taskFragment.querySelector(".archived-date").textContent = `Vencimiento: ${formatDate(item.dueDate)}${subtaskInfo}`;
      taskFragment.querySelector(".archived-completion").textContent = item.completedAt ? `Completada: ${formatSavedTimestamp(item.completedAt)}` : "No completada";
      taskFragment.querySelector(".archived-meta").textContent = `Archivada: ${formatSavedTimestamp(item.archivedAt)}`;
      taskFragment.querySelector(".restore-button").dataset.restoreId = item.id;
      ul.appendChild(taskFragment);
    }
    list.appendChild(fragment);
  }
}

// ============================================================================
// 8. OPERACIONES: tareas, subtareas y categorías
//    Cada función cambia `state`, llama a saveState() (Supabase) y vuelve a dibujar.
// ============================================================================
function addTask(categoryId, text, dueDate, priority, dailyDate = null) {
  const category = getCategory(categoryId);
  const title = text.trim().slice(0, MAX_TASK_TITLE);
  if (!category || !parseDateKey(dueDate) || !title) return false;
  state.tasks[categoryId] ||= [];
  state.tasks[categoryId].push({
    id: makeId(),
    text: title,
    completed: false,
    completedAt: null,
    dueDate,
    dailyDate,
    priority: normalizeTaskPriority(priority),
    referenceDate: dueDate,
    createdAt: new Date().toISOString(),
    subtasks: []
  });
  saveState();
  renderAll();
  return true;
}

// ---------------------------------------------------------------------------
// Importación masiva. Formatos admitidos:
//   1) Markdown: una fila en negrita crea una tarea; las filas siguientes son subtareas.
//   2) TXT: # Tarea seguida de líneas - Subtarea.
//   3) CSV/TSV: primera columna Tarea, segunda columna Subtarea; los nombres
//      principales repetidos consecutivamente agrupan sus subtareas.
// ---------------------------------------------------------------------------
function decodeImportEntities(value) {
  return String(value || "")
    .replace(/&nbsp;|&#160;|&#xA0;/gi, " ")
    .replace(/&#x20;|&#32;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function cleanImportCell(value) {
  return decodeImportEntities(value)
    .replace(/<\/?strong>/gi, "")
    .replace(/<\/?b>/gi, "")
    .replace(/^\s*(?:\*\*|__)([\s\S]*?)(?:\*\*|__)\s*$/, "$1")
    .replace(/^\s*[-*•]\s+/, "")
    .replace(/`/g, "")
    .trim();
}

function parseMarkdownImport(source) {
  const lines = source.split(/\r?\n/).filter(line => /^\s*\|.*\|\s*$/.test(line));
  if (lines.length < 2) return null;
  const parsedRows = lines.map(line => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(cell => cell.trim()));
  if (!parsedRows.some(row => row.some(cell => /^\s*(?:\*\*|__|<strong>)/i.test(cell)))) return null;

  const tasks = [];
  let currentTask = null;
  for (const cells of parsedRows) {
    if (cells.every(cell => /^:?-{2,}:?$/.test(cell.replace(/\s/g, "")))) continue;
    const firstRaw = cells[0] || "";
    const secondRaw = cells[1] || "";
    const firstText = cleanImportCell(firstRaw);
    const isMainTask = /^\s*(?:\*\*|__|<strong>)/i.test(firstRaw) && /(?:\*\*|__|<\/strong>)\s*$/.test(firstRaw);

    if (/^(tarea|task|actividad|nombre)$/i.test(firstText) && /^(subtarea|subtask|detalle)$/i.test(cleanImportCell(secondRaw))) continue;

    if (isMainTask && firstText) {
      currentTask = { text: firstText, subtasks: [] };
      tasks.push(currentTask);
      for (const cell of cells.slice(1)) {
        const subtaskText = cleanImportCell(cell);
        if (subtaskText) currentTask.subtasks.push(subtaskText);
      }
      continue;
    }

    if (!currentTask) {
      const values = cells.map(cleanImportCell).filter(Boolean);
      if (values.length) {
        currentTask = { text: values.shift(), subtasks: [] };
        tasks.push(currentTask);
        currentTask.subtasks.push(...values);
      }
      continue;
    }

    for (const cell of cells) {
      const subtaskText = cleanImportCell(cell);
      if (subtaskText) currentTask.subtasks.push(subtaskText);
    }
  }
  return tasks;
}

function splitDelimitedImportLine(line, delimiter) {
  const cells = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"') {
      if (quoted && line[index + 1] === '"') { value += '"'; index += 1; }
      else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      cells.push(value.trim());
      value = "";
    } else value += char;
  }
  cells.push(value.trim());
  return cells;
}

function parseDelimitedImport(source) {
  const lines = source.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!lines.length) return null;
  const firstLine = lines[0];
  const delimiterCandidates = ["\t", ";", ","];
  const delimiter = delimiterCandidates
    .map(candidate => ({ candidate, count: splitDelimitedImportLine(firstLine, candidate).length }))
    .sort((a, b) => b.count - a.count)[0];
  if (!delimiter || delimiter.count < 2) return null;

  const rows = lines.map(line => splitDelimitedImportLine(line, delimiter.candidate));
  const first = rows[0].map(value => cleanImportCell(value).toLowerCase());
  if ((first[0] === "tarea" || first[0] === "task" || first[0] === "actividad") &&
      (["subtarea", "subtareas", "subtask", "subtasks"].includes(first[1]) || !first[1])) rows.shift();

  const tasks = [];
  let currentTask = null;
  for (const row of rows) {
    const taskName = cleanImportCell(row[0] || "");
    const subtaskName = cleanImportCell(row[1] || "");
    if (taskName) {
      if (currentTask && currentTask.text.toLowerCase() === taskName.toLowerCase()) {
        if (subtaskName) currentTask.subtasks.push(subtaskName);
      } else {
        currentTask = { text: taskName, subtasks: [] };
        tasks.push(currentTask);
        if (subtaskName) currentTask.subtasks.push(subtaskName);
      }
    } else if (subtaskName && currentTask) {
      currentTask.subtasks.push(subtaskName);
    }
  }
  return tasks;
}

function parsePlainTextImport(source) {
  const lines = source.split(/\r?\n/);
  const tasks = [];
  let currentTask = null;
  for (const originalLine of lines) {
    if (!originalLine.trim()) continue;
    const line = decodeImportEntities(originalLine).trim();
    const heading = line.match(/^#{1,3}\s+(.+)$/);
    const labeledTask = line.match(/^tarea\s*:\s*(.+)$/i);
    const bullet = line.match(/^[-*•]\s+(.+)$/);
    if (heading || labeledTask) {
      currentTask = { text: cleanImportCell((heading || labeledTask)[1]), subtasks: [] };
      tasks.push(currentTask);
    } else if (bullet && currentTask) {
      const text = cleanImportCell(bullet[1]);
      if (text) currentTask.subtasks.push(text);
    } else if (/^\s{2,}/.test(originalLine) && currentTask) {
      const text = cleanImportCell(line);
      if (text) currentTask.subtasks.push(text);
    } else {
      currentTask = { text: cleanImportCell(line), subtasks: [] };
      if (currentTask.text) tasks.push(currentTask);
    }
  }
  return tasks;
}

function parseImportSource(source) {
  const text = String(source || "").trim();
  if (!text) return [];
  const markdownTasks = parseMarkdownImport(text);
  const tasks = markdownTasks || parseDelimitedImport(text) || parsePlainTextImport(text);
  return tasks
    .map(task => ({
      text: cleanImportCell(task.text),
      subtasks: (task.subtasks || []).map(item => cleanImportCell(item)).filter(Boolean)
    }))
    .filter(task => task.text);
}

const IMPORT_CSV_HEADER = "Tarea;Categoría;Fecha límite;Urgencia;Tipo;Subtareas";
const IMPORT_CSV_ROW = /^(?:[ \t]*"(?:[^"]|"")*"[ \t]*|[^";]*)(?:;(?:[ \t]*"(?:[^"]|"")*"[ \t]*|[^";]*)){5}$/;

function normalizeImportLabel(value) {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function parseStructuredImport(source) {
  const unwrapped = source.trim().match(/^```(?:csv|text)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i);
  const lines = (unwrapped ? unwrapped[1] : source).trim().split(/\r?\n/);
  const header = normalizeImportLabel(lines[0].split(";").map(cell => cell.trim()).join(";"));
  if (header !== normalizeImportLabel(IMPORT_CSV_HEADER)) {
    throw new Error(`Usa este encabezado: ${IMPORT_CSV_HEADER}.`);
  }

  const categoryKey = name => normalizeCategoryName(name).normalize("NFC").toLocaleLowerCase("es-CL");
  const categories = new Map(state.categories.map(category => [categoryKey(category.name), category]));
  const priorities = new Map(["normal", "caution", "urgent"].map(priority => [normalizeImportLabel(TASK_PRIORITIES[priority].label), priority]));
  const tasks = [];
  for (const [index, line] of lines.entries()) {
    if (index === 0 || !line.trim()) continue;
    const rowLabel = `Fila ${index + 1}`;
    if (!IMPORT_CSV_ROW.test(line.trim())) {
      throw new Error(`${rowLabel}: se esperaban seis campos separados por punto y coma. Revisa los separadores y las comillas.`);
    }
    const [text, categoryName, date, priorityLabel, kindLabel, subtasksText] = splitDelimitedImportLine(line, ";");
    const category = categories.get(categoryKey(categoryName));
    const dueDate = parseDisplayDate(date) || (parseDateKey(date) ? date : null);
    const priority = priorities.get(normalizeImportLabel(priorityLabel));
    const kind = normalizeImportLabel(kindLabel);
    if (!text) throw new Error(`${rowLabel}: escribe el nombre de la tarea.`);
    if (!category) throw new Error(`${rowLabel}: la categoría «${categoryName}» no existe. Usa un nombre de categoría del gestor.`);
    if (!dueDate) throw new Error(`${rowLabel}: «${date}» no es una fecha válida. Usa DD/MM/AAAA.`);
    if (!priority) throw new Error(`${rowLabel}: la urgencia debe ser Normal, Precaución o Urgente.`);
    if (kind !== "diaria" && kind !== "general") throw new Error(`${rowLabel}: el tipo debe ser Diaria o General.`);
    const subtasks = subtasksText.split("|").map(value => value.trim()).filter(Boolean);
    if (text.length > MAX_TASK_TITLE || subtasks.some(subtask => subtask.length > MAX_TASK_TITLE)) {
      throw new Error(`${rowLabel}: los nombres admiten hasta ${MAX_TASK_TITLE} caracteres.`);
    }
    tasks.push({ text, categoryId: category.id, dueDate, priority, daily: kind === "diaria", subtasks });
  }
  return tasks;
}

function importTaskBatch(importedTasks) {
  if (!importedTasks.length || importedTasks.some(task => !getCategory(task.categoryId) || !parseDateKey(task.dueDate))) return false;
  const now = new Date();
  const createdAt = now.toISOString();
  const today = dateKey(now);
  for (const importedTask of importedTasks) {
    const { categoryId, dueDate, priority, daily } = importedTask;
    state.tasks[categoryId] ||= [];
    state.tasks[categoryId].push({
      id: makeId(),
      text: importedTask.text,
      completed: false,
      completedAt: null,
      dueDate,
      dailyDate: daily ? today : null,
      priority,
      referenceDate: dueDate,
      createdAt,
      subtasks: importedTask.subtasks.map(text => ({
        id: makeId(), text, completed: false, completedAt: null, createdAt
      }))
    });
  }
  const firstCategoryId = importedTasks[0].categoryId;
  filters.category = importedTasks.every(task => task.categoryId === firstCategoryId) ? firstCategoryId : "all";
  filters.due = "all";
  filters.priority = "all";
  saveState();
  renderAll();
  return true;
}

// Marcar la tarea completa (o pendiente) también marca todas sus subtareas.
function toggleTask(categoryId, taskId, completed) {
  const task = getTask(categoryId, taskId);
  if (!task) return;
  task.completed = completed;
  task.completedAt = completed ? formatTimestamp() : null;
  for (const subtask of task.subtasks) {
    if (subtask.completed === completed) continue;
    subtask.completed = completed;
    subtask.completedAt = completed ? formatTimestamp() : null;
  }
  saveState();
  renderAll();
}

function addSubtask(categoryId, taskId, text) {
  const task = getTask(categoryId, taskId);
  const title = text.trim().slice(0, MAX_TASK_TITLE);
  if (!task || !title) return false;
  task.subtasks.push({ id: makeId(), text: title, completed: false, completedAt: null, createdAt: new Date().toISOString() });
  syncTaskCompletion(task);
  uiPrefs.expandedTasks.add(taskId);
  subtaskComposerTasks.delete(taskId);
  saveUiPrefs();
  pendingFocus = { type: "subtask-add-trigger", taskId };
  saveState();
  renderAll();
  return true;
}

function toggleSubtask(categoryId, taskId, subtaskId, completed) {
  const task = getTask(categoryId, taskId);
  const subtask = task?.subtasks.find(item => item.id === subtaskId);
  if (!subtask) return;
  subtask.completed = completed;
  subtask.completedAt = completed ? formatTimestamp() : null;
  syncTaskCompletion(task);
  saveState();
  renderAll();
}

function renameSubtask(categoryId, taskId, subtaskId, text) {
  const task = getTask(categoryId, taskId);
  const subtask = task?.subtasks.find(item => item.id === subtaskId);
  if (!subtask) return;
  const title = text.trim().slice(0, MAX_TASK_TITLE);
  if (title && title !== subtask.text) {
    subtask.text = title;
    saveState();
  }
  renderAll(); // También restaura el texto anterior si el campo quedó vacío.
}

function deleteSubtask(categoryId, taskId, subtaskId) {
  const task = getTask(categoryId, taskId);
  if (!task) return;
  const index = task.subtasks.findIndex(item => item.id === subtaskId);
  if (index < 0) return;
  task.subtasks.splice(index, 1);
  syncTaskCompletion(task);
  // Al eliminar, se cierra el panel completo para no dejar visible
  // el acceso "Añadir subtarea" debajo de la tarea.
  subtaskComposerTasks.delete(taskId);
  uiPrefs.expandedTasks.delete(taskId);
  saveUiPrefs();
  pendingFocus = { type: "subtasks-toggle", taskId };
  saveState();
  renderAll();
}

function openSubtaskComposer(taskId) {
  subtaskComposerTasks.add(taskId);
  pendingFocus = { type: "subtask-add", taskId };
  renderDashboard();
}

function closeSubtaskComposer(taskId) {
  // Cancelar también contrae el panel: el formulario y el acceso de alta
  // desaparecen por completo hasta que se vuelva a abrir desde el icono.
  subtaskComposerTasks.delete(taskId);
  uiPrefs.expandedTasks.delete(taskId);
  saveUiPrefs();
  pendingFocus = { type: "subtasks-toggle", taskId };
  renderDashboard();
}

function toggleSubtasksPanel(taskId, categoryId) {
  const opening = !uiPrefs.expandedTasks.has(taskId);
  if (opening) {
    uiPrefs.expandedTasks.add(taskId);
    // Al abrir una tarea sin subtareas se ofrece directamente el primer campo.
    if (!(getTask(categoryId, taskId)?.subtasks.length)) {
      subtaskComposerTasks.add(taskId);
      pendingFocus = { type: "subtask-add", taskId };
    }
  } else {
    uiPrefs.expandedTasks.delete(taskId);
    subtaskComposerTasks.delete(taskId);
  }
  saveUiPrefs();
  renderDashboard();
}

// Expande o contrae de una vez todas las tareas que tienen subtareas.
// En modo contraído, la fila principal y la barra de progreso permanecen visibles.
function toggleAllSubtasks() {
  const tasksWithSubtasks = allActiveTasks().filter(({ task }) => task.subtasks.length > 0);
  if (!tasksWithSubtasks.length) return;

  const allExpanded = tasksWithSubtasks.every(({ task }) => uiPrefs.expandedTasks.has(task.id));
  if (allExpanded) {
    for (const { task } of tasksWithSubtasks) uiPrefs.expandedTasks.delete(task.id);
    // Contraer todo también cierra formularios de subtareas que estén abiertos.
    subtaskComposerTasks.clear();
  } else {
    for (const { task } of tasksWithSubtasks) uiPrefs.expandedTasks.add(task.id);
  }

  saveUiPrefs();
  renderDashboard();
}

function updateBulkSubtasksButton() {
  const button = document.getElementById("toggle-all-subtasks");
  if (!button) return;
  const tasksWithSubtasks = allActiveTasks().filter(({ task }) => task.subtasks.length > 0);
  const allExpanded = tasksWithSubtasks.length > 0 && tasksWithSubtasks.every(({ task }) => uiPrefs.expandedTasks.has(task.id));

  button.disabled = tasksWithSubtasks.length === 0;
  button.textContent = allExpanded ? "Contraer todas" : "Expandir todas";
  button.title = allExpanded
    ? "Contraer las subtareas de todas las tareas"
    : "Expandir las subtareas de todas las tareas";
  button.setAttribute("aria-pressed", String(allExpanded));
}

function toggleCategoryCollapsed(categoryId) {
  if (uiPrefs.collapsedCategories.has(categoryId)) uiPrefs.collapsedCategories.delete(categoryId);
  else uiPrefs.collapsedCategories.add(categoryId);
  saveUiPrefs();
  renderDashboard();
}

function archiveTask(categoryId, taskId) {
  const category = getCategory(categoryId);
  if (!category) return;
  const tasks = state.tasks[categoryId] || [];
  const index = tasks.findIndex(task => task.id === taskId);
  if (index === -1) return;
  const [task] = tasks.splice(index, 1);
  state.archived.push({ ...task, categoryId, categoryName: category.name, archivedAt: formatTimestamp() });
  uiPrefs.expandedTasks.delete(taskId);
  saveUiPrefs();
  saveState();
  renderAll();
}

function deleteTask(categoryId, taskId) {
  const tasks = state.tasks[categoryId] || [];
  const index = tasks.findIndex(task => task.id === taskId);
  if (index < 0) return false;
  const task = tasks[index];
  const extra = task.subtasks.length ? `\n\nTambién se eliminarán sus ${pluralize(task.subtasks.length, "subtarea", "subtareas")}.` : "";
  const confirmed = window.confirm(`¿Eliminar definitivamente la tarea "${task.text}"?${extra}\n\nEsta acción no la enviará a Archivados y no se puede deshacer.`);
  if (!confirmed) return false;
  tasks.splice(index, 1);
  uiPrefs.expandedTasks.delete(taskId);
  saveUiPrefs();
  saveState();
  if (taskDialog.open) taskDialog.close();
  editingTask = null;
  renderAll();
  return true;
}

// Restaura a su categoría original; si ya no existe, a la primera categoría del tablero.
function restoreTask(taskId) {
  const index = state.archived.findIndex(item => item.id === taskId);
  if (index === -1) return;
  const archived = state.archived[index];
  let target = getCategory(archived.categoryId);
  if (!target) {
    target = state.categories[0] || null;
    if (!target) {
      window.alert("Crea primero una categoría para poder restaurar esta tarea.");
      return;
    }
    window.alert(`La categoría original ya no existe. La tarea se restaurará en «${target.name}».`);
  }
  const { categoryId, categoryName, archivedAt, ...task } = archived;
  state.tasks[target.id] ||= [];
  state.tasks[target.id].push(task);
  state.archived.splice(index, 1);
  saveState();
  renderAll();
}

// Mueve o reordena una tarea entre/dentro de categorías, conservando fecha, estado y subtareas.
function moveTask(taskId, fromCategoryId, toCategoryId, targetTaskId = null, placeAfter = false) {
  const source = state.tasks[fromCategoryId] || [];
  const sourceIndex = source.findIndex(task => task.id === taskId);
  if (sourceIndex === -1 || !state.tasks[toCategoryId]) return;
  if (targetTaskId === taskId) return;
  const [task] = source.splice(sourceIndex, 1);
  const destination = state.tasks[toCategoryId];
  let insertionIndex = targetTaskId ? destination.findIndex(item => item.id === targetTaskId) : -1;
  if (insertionIndex < 0) insertionIndex = destination.length;
  else if (placeAfter) insertionIndex += 1;
  destination.splice(insertionIndex, 0, task);
  saveState();
  renderAll();
}

function normalizeCategoryName(name) {
  return String(name || "").trim().replace(/\s+/g, " ").slice(0, MAX_CATEGORY_NAME);
}

function categoryNameTaken(name, exceptCategoryId = null) {
  const wanted = name.toLocaleLowerCase("es-CL");
  return state.categories.some(category => category.id !== exceptCategoryId && category.name.toLocaleLowerCase("es-CL") === wanted);
}

// Color de la paleta menos usado: las categorías nuevas parten con un color distinto.
function pickDefaultColor() {
  const usage = new Map(CATEGORY_COLORS.map(color => [color, 0]));
  for (const category of state.categories) {
    const color = category.color.toLowerCase();
    if (usage.has(color)) usage.set(color, usage.get(color) + 1);
  }
  return [...usage.entries()].sort((a, b) => a[1] - b[1])[0][0];
}

function clampDays(value) {
  return Math.max(1, Math.min(3650, Math.round(Number(value)) || DEFAULT_DEADLINE_DAYS));
}

function createCategory({ name, color }) {
  const cleanName = normalizeCategoryName(name);
  if (!cleanName) return false;
  if (categoryNameTaken(cleanName)) {
    alert("Ya existe una categoría con ese nombre.");
    return false;
  }
  const finalColor = isHexColor(color) ? color : pickDefaultColor();
  // categories.id es UUID en PostgreSQL; se genera aquí y se guarda tal cual.
  const id = makeId();
  state.categories.push({ id, name: cleanName, daysLimit: DEFAULT_DEADLINE_DAYS, color: finalColor, bg: `${finalColor}19` });
  state.tasks[id] = [];
  saveState();
  renderAll();
  return true;
}

function updateCategory(categoryId, { name, color }) {
  const category = getCategory(categoryId);
  const cleanName = normalizeCategoryName(name);
  if (!category || !cleanName) return false;
  if (categoryNameTaken(cleanName, categoryId)) {
    alert("Ya existe otra categoría con ese nombre.");
    return false;
  }
  category.name = cleanName;
  if (isHexColor(color)) {
    category.color = color;
    category.bg = `${color}19`;
  }
  saveState();
  renderAll();
  return true;
}

// Elimina la categoría y sus tareas activas. Las tareas ARCHIVADAS se conservan en el
// historial (quedan sin categoría, con el nombre que tenían).
function deleteCategory(categoryId) {
  const category = getCategory(categoryId);
  if (!category) return false;
  const activeTasks = state.tasks[categoryId] || [];
  const subtaskCount = activeTasks.reduce((sum, task) => sum + task.subtasks.length, 0);
  const archivedCount = state.archived.filter(item => item.categoryId === categoryId).length;

  let message = `¿Eliminar la categoría "${category.name}"?`;
  if (activeTasks.length) {
    message += `\n\nSe eliminarán sus ${pluralize(activeTasks.length, "tarea activa", "tareas activas")}`;
    message += subtaskCount ? ` y ${pluralize(subtaskCount, "subtarea", "subtareas")}.` : ".";
  }
  if (archivedCount) message += `\n\nSus ${pluralize(archivedCount, "tarea archivada", "tareas archivadas")} se conservarán en Archivados.`;
  message += "\n\nEsta acción no se puede deshacer.";
  if (!window.confirm(message)) return false;

  for (const item of state.archived) {
    if (item.categoryId === categoryId) {
      item.categoryName = item.categoryName || category.name;
      item.categoryId = null;
    }
  }
  for (const task of activeTasks) uiPrefs.expandedTasks.delete(task.id);
  uiPrefs.collapsedCategories.delete(categoryId);
  saveUiPrefs();
  delete state.tasks[categoryId];
  state.categories = state.categories.filter(item => item.id !== categoryId);
  lastCategoryPercents.delete(categoryId);
  saveState();
  renderAll();
  return true;
}

// Reordena una categoría: antes o después de otra, o al final si no hay destino.
function moveCategory(categoryId, targetCategoryId = null, placeAfter = false) {
  if (categoryId === targetCategoryId) return;
  const from = state.categories.findIndex(category => category.id === categoryId);
  if (from === -1) return;
  const before = state.categories.map(category => category.id).join("|");
  const [category] = state.categories.splice(from, 1);
  let index = targetCategoryId ? state.categories.findIndex(item => item.id === targetCategoryId) : -1;
  if (index < 0) index = state.categories.length;
  else if (placeAfter) index += 1;
  state.categories.splice(index, 0, category);
  if (state.categories.map(item => item.id).join("|") === before) return;
  saveState();
  renderAll();
}

// Alternativa al arrastre con teclado: flechas sobre el asa de la categoría.
function moveCategoryBy(categoryId, delta) {
  const index = state.categories.findIndex(category => category.id === categoryId);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= state.categories.length) return;
  pendingFocus = { type: "category-handle", categoryId };
  moveCategory(categoryId, state.categories[target].id, delta > 0);
}

// ============================================================================
// 9. DIÁLOGOS: editar tarea y crear/editar categoría
// ============================================================================
function updateTaskCategorySelect(selectedCategoryId) {
  const select = document.getElementById("edit-task-category");
  select.replaceChildren();
  for (const category of state.categories) select.appendChild(new Option(category.name, category.id));
  if (selectedCategoryId) select.value = selectedCategoryId;
}

function openTaskEditor(categoryId, taskId) {
  const task = getTask(categoryId, taskId);
  if (!task || !getCategory(categoryId)) return;
  editingTask = { categoryId, taskId };
  document.getElementById("edit-task-name").value = task.text;
  updateTaskCategorySelect(categoryId);
  document.getElementById("edit-task-date").value = formatDate(task.dueDate);
  document.getElementById("edit-task-priority").value = normalizeTaskPriority(task.priority);
  taskDialog.showModal();
  document.getElementById("edit-task-name").focus();
}

function renderColorSwatches(selectedColor) {
  const container = document.getElementById("category-color-options");
  container.replaceChildren();
  // Si la categoría tiene un color antiguo que no está en la paleta, se conserva como opción.
  const palette = CATEGORY_COLORS.some(color => color.toLowerCase() === selectedColor.toLowerCase()) ? CATEGORY_COLORS : [selectedColor, ...CATEGORY_COLORS];
  palette.forEach((color, index) => {
    const label = document.createElement("label");
    label.className = "color-swatch";
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "category-color";
    input.value = color;
    input.checked = color.toLowerCase() === selectedColor.toLowerCase();
    input.setAttribute("aria-label", `Color ${index + 1}`);
    const dot = document.createElement("span");
    dot.className = "color-swatch-dot";
    dot.style.backgroundColor = color;
    dot.setAttribute("aria-hidden", "true");
    label.append(input, dot);
    container.appendChild(label);
  });
}

// Un único diálogo sirve para crear (categoryId = null) y para editar.
function openCategoryDialog(categoryId = null) {
  const category = categoryId ? getCategory(categoryId) : null;
  editingCategoryId = category ? category.id : null;
  document.getElementById("category-dialog-title").textContent = category ? "Editar categoría" : "Nueva categoría";
  document.getElementById("category-submit").textContent = category ? "Guardar cambios" : "Crear categoría";
  document.getElementById("category-name").value = category ? category.name : "";
  document.getElementById("category-delete-button").classList.toggle("hidden", !category);
  renderColorSwatches(category ? category.color : pickDefaultColor());
  categoryDialog.showModal();
  document.getElementById("category-name").focus();
}

const importDialog = document.getElementById("import-dialog");
const importForm = document.getElementById("import-form");
const importFormat = document.getElementById("import-format");
const importSource = document.getElementById("import-source");
const importFile = document.getElementById("import-file");
let pendingImportTasks = null;

function updateImportFormat() {
  const structured = importFormat.value === "structured";
  const shared = document.getElementById("import-shared-options");
  shared.disabled = structured;
  shared.classList.toggle("hidden", structured);
  document.getElementById("import-shared-help").classList.toggle("hidden", structured);
  document.getElementById("import-structured-tools").classList.toggle("hidden", !structured);
  importSource.placeholder = structured
    ? `${IMPORT_CSV_HEADER}\nRevisar informe;Operaciones;${formatDate(dateKey())};Urgente;Diaria;Reunir anexos|Enviar borrador`
    : "# Revisar informe\n- Reunir anexos\n- Enviar borrador";
}

function sharedImportTasks(source) {
  const categoryId = document.getElementById("import-category").value;
  const dueDate = parseDisplayDate(document.getElementById("import-date").value);
  const priority = document.getElementById("import-priority").value;
  if (!getCategory(categoryId)) throw new Error("Selecciona la categoría de destino.");
  if (!dueDate) throw new Error("Escribe una fecha válida en formato DD/MM/AAAA.");
  return parseImportSource(source).map(task => ({ ...task, categoryId, dueDate, priority, daily: false }));
}

function buildImportPrompt() {
  const categories = state.categories.map(category => category.name);
  return [
    "Convierte las tareas que te daré en un CSV UTF-8 separado por punto y coma. Devuelve solo el CSV y usa este encabezado exacto:",
    IMPORT_CSV_HEADER,
    "Una fila por tarea. Usa DD/MM/AAAA para Fecha límite, Normal, Precaución o Urgente para Urgencia y Diaria o General para Tipo.",
    "Escribe los nombres de categoría tal como aparecen en la lista. Pregúntame por los datos que falten.",
    categories.length ? `Categorías disponibles: ${JSON.stringify(categories)}` : "Pregúntame cuáles son mis categorías.",
    "Separa las subtareas con |. Si no hay, deja el último campo vacío y conserva el punto y coma final.",
    'Si un campo contiene punto y coma o comillas, enciérralo entre comillas dobles y duplica las comillas internas. No uses saltos de línea dentro de un campo.',
    `Limita cada nombre de tarea o subtarea a ${MAX_TASK_TITLE} caracteres.`,
    "",
    "Mis tareas:",
  ].join("\n");
}

function refreshImportCategoryOptions() {
  const select = document.getElementById("import-category");
  const previousValue = select.value;
  select.replaceChildren(new Option("Seleccionar categoría", ""));
  for (const category of state.categories) select.add(new Option(category.name, category.id));
  if (state.categories.some(category => category.id === previousValue)) select.value = previousValue;
  else if (filters.category !== "all" && getCategory(filters.category)) select.value = filters.category;
  select.disabled = !state.categories.length;
}

function clearImportPreview(message = "", isError = false) {
  pendingImportTasks = null;
  document.getElementById("import-preview").classList.add("hidden");
  document.getElementById("import-preview-list").replaceChildren();
  document.getElementById("import-submit").disabled = true;
  const feedback = document.getElementById("import-feedback");
  feedback.textContent = message;
  feedback.classList.toggle("is-error", isError);
  feedback.classList.remove("is-success");
}

function showImportPreview(tasks) {
  const preview = document.getElementById("import-preview");
  const list = document.getElementById("import-preview-list");
  const totalSubtasks = tasks.reduce((total, task) => total + task.subtasks.length, 0);
  list.replaceChildren();
  for (const task of tasks) {
    const item = document.createElement("li");
    item.className = "import-preview-task";
    const title = document.createElement("strong");
    title.textContent = task.text;
    item.appendChild(title);
    const details = document.createElement("p");
    details.className = "import-preview-meta";
    details.textContent = [getCategory(task.categoryId).name, formatDate(task.dueDate), TASK_PRIORITIES[task.priority].label, task.daily ? "Diaria" : "General"].join(" · ");
    item.appendChild(details);
    if (task.subtasks.length) {
      const children = document.createElement("ul");
      for (const subtask of task.subtasks) {
        const child = document.createElement("li");
        child.textContent = subtask;
        children.appendChild(child);
      }
      item.appendChild(children);
    }
    list.appendChild(item);
  }
  document.getElementById("import-preview-summary").textContent = `${pluralize(tasks.length, "tarea principal", "tareas principales")} · ${pluralize(totalSubtasks, "subtarea", "subtareas")}`;
  preview.classList.remove("hidden");
  const feedback = document.getElementById("import-feedback");
  feedback.textContent = "Vista previa lista. La información todavía no se ha guardado.";
  feedback.classList.remove("is-error");
  feedback.classList.add("is-success");
}

function openImportDialog() {
  refreshImportCategoryOptions();
  importSource.value = "";
  importFile.value = "";
  updateImportFormat();
  document.getElementById("import-date").value = formatDate(dateKey());
  document.getElementById("import-priority").value = "normal";
  clearImportPreview("Pega el contenido y selecciona «Ver vista previa».");
  document.getElementById("import-submit").textContent = "Importar tareas";
  importDialog.showModal();
  importSource.focus();
}

function previewImport() {
  let tasks;
  try {
    tasks = importFormat.value === "structured" ? parseStructuredImport(importSource.value) : sharedImportTasks(importSource.value);
  } catch (error) {
    clearImportPreview(error.message, true);
    return;
  }
  if (!tasks.length) {
    clearImportPreview("No se encontraron tareas. Revisa el formato o agrega contenido.", true);
    return;
  }
  if (tasks.length > 200 || tasks.reduce((total, task) => total + task.subtasks.length, 0) > 2000) {
    clearImportPreview("El límite por importación es de 200 tareas principales y 2.000 subtareas.", true);
    return;
  }
  const invalid = tasks.find(task => task.text.length > MAX_TASK_TITLE || task.subtasks.some(subtask => subtask.length > MAX_TASK_TITLE));
  if (invalid) {
    clearImportPreview(`Hay un nombre que supera el máximo de ${MAX_TASK_TITLE} caracteres.`, true);
    return;
  }
  pendingImportTasks = tasks;
  showImportPreview(tasks);
  document.getElementById("import-submit").disabled = false;
  document.getElementById("import-submit").textContent = `Importar ${tasks.length} tareas`;
}

// ============================================================================
// 10. NAVEGACIÓN: el trabajo diario ocurre en el Dashboard; Archivados es el historial.
// ============================================================================
function setView(view) {
  if (!["dashboard", "archive"].includes(view)) view = "dashboard";
  currentView = view;
  dashboardView.classList.toggle("hidden", view !== "dashboard");
  archiveView.classList.toggle("hidden", view !== "archive");

  const navMap = { dashboard: "dashboard-nav", archive: "archive-nav" };
  for (const [key, id] of Object.entries(navMap)) {
    const button = document.getElementById(id);
    const active = key === view;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  document.getElementById("breadcrumb-current").textContent = view === "dashboard" ? "Dashboard" : "Archivados";
  if (view === "archive") renderArchive();
}

// ============================================================================
// 11. EVENTOS
//     El tablero se vuelve a dibujar completo en cada cambio, así que los eventos se
//     escuchan UNA vez en el contenedor (delegación) y cada botón indica su acción
//     con data-action. Los nodos hijos se localizan con closest().
// ============================================================================
for (const button of document.querySelectorAll(".nav-item")) {
  button.addEventListener("click", () => setView(button.dataset.view));
}

// Cualquier elemento con data-open-category abre el diálogo de nueva categoría.
document.addEventListener("click", event => {
  if (event.target.closest("[data-open-category]")) openCategoryDialog(null);
  else if (event.target.closest("[data-open-import]")) openImportDialog();
  else if (event.target.closest("#toggle-all-subtasks")) toggleAllSubtasks();
});

dashboardView.addEventListener("click", event => {
  const actionElement = event.target.closest("[data-action]");
  const taskItem = actionElement?.closest(".tl-row");
  if (!taskItem) return;
  const taskId = taskItem?.dataset.taskId;
  const categoryId = taskItem?.dataset.categoryId;

  switch (actionElement.dataset.action) {
    case "edit-task": openTaskEditor(categoryId, taskId); break;
    case "archive-task": archiveTask(categoryId, taskId); break;
    case "toggle-subtasks": toggleSubtasksPanel(taskId, categoryId); break;
    case "delete-subtask": deleteSubtask(categoryId, taskId, actionElement.closest(".subtask-item")?.dataset.subtaskId); break;
    case "open-subtask-composer": openSubtaskComposer(taskId); break;
    case "cancel-subtask": closeSubtaskComposer(taskId); break;
    case "add-subtask": submitSubtaskInput(actionElement.closest(".subtask-add")?.querySelector(".subtask-add-input")); break;
    default: break;
  }
});

// Filtros: categoría (barra), plazo y prioridad. Pulsar de nuevo el filtro activo lo quita.
document.getElementById("categories-board").addEventListener("click", event => {
  const edit = event.target.closest("[data-edit-category]");
  if (edit) { openCategoryDialog(edit.dataset.editCategory); return; }

  const categoryButton = event.target.closest("[data-filter-category]");
  const dueButton = event.target.closest("[data-filter-due]");
  const priorityButton = event.target.closest("[data-filter-priority]");
  const clearButton = event.target.closest("#filter-clear");
  if (categoryButton) filters.category = filters.category === categoryButton.dataset.filterCategory ? "all" : categoryButton.dataset.filterCategory;
  else if (dueButton) filters.due = filters.due === dueButton.dataset.filterDue ? "all" : dueButton.dataset.filterDue;
  else if (priorityButton) filters.priority = filters.priority === priorityButton.dataset.filterPriority ? "all" : priorityButton.dataset.filterPriority;
  else if (clearButton) { filters.category = "all"; filters.due = "all"; filters.priority = "all"; }
  else return;
  renderTaskList();
});

function submitSubtaskInput(input) {
  if (!input) return;
  const taskItem = input.closest(".tl-row");
  if (!taskItem) return;
  const text = input.value;
  if (!text.trim()) { input.focus(); return; }
  input.value = ""; // Evita que el borrador se restaure al volver a dibujar.
  addSubtask(taskItem.dataset.categoryId, taskItem.dataset.taskId, text);
}

dashboardView.addEventListener("change", event => {
  const target = event.target;
  const taskItem = target.closest(".tl-row");
  if (!taskItem) return;
  const { categoryId, taskId } = taskItem.dataset;
  if (target.matches(".subtask-checkbox")) {
    toggleSubtask(categoryId, taskId, target.closest(".subtask-item").dataset.subtaskId, target.checked);
  } else if (target.matches(".task-checkbox")) {
    toggleTask(categoryId, taskId, target.checked);
  } else if (target.matches(".subtask-title")) {
    renameSubtask(categoryId, taskId, target.closest(".subtask-item").dataset.subtaskId, target.value);
  }
});

dashboardView.addEventListener("keydown", event => {
  const target = event.target;
  if (event.isComposing) return;

  if (target.matches(".subtask-add-input")) {
    if (event.key === "Enter") { event.preventDefault(); submitSubtaskInput(target); }
    else if (event.key === "Escape") { event.preventDefault(); closeSubtaskComposer(target.closest(".tl-row")?.dataset.taskId); }
    return;
  }
  if (target.matches(".subtask-title")) {
    if (event.key === "Enter") { event.preventDefault(); target.blur(); }
    else if (event.key === "Escape") { target.value = target.dataset.original; target.blur(); }
    return;
  }
});

// Alta rápida: el tipo de tarea determina en qué lista aparece.
document.getElementById("dashboard-quick-add-form").addEventListener("submit", event => {
  event.preventDefault();
  const categorySelect = document.getElementById("dashboard-quick-category");
  const nameInput = document.getElementById("dashboard-quick-name");
  const dateInput = document.getElementById("dashboard-quick-date");
  const prioritySelect = document.getElementById("dashboard-quick-priority");
  const name = nameInput.value.trim();
  const dueDate = parseDisplayDate(dateInput.value);

  if (!categorySelect.value) {
    alert(state.categories.length ? "Selecciona la categoría donde quieres registrar la tarea." : "Primero crea una categoría con «Nueva categoría».");
    if (!categorySelect.disabled) categorySelect.focus();
    return;
  }
  if (!name || !dueDate) {
    alert("Escribe el nombre y una fecha válida en formato DD/MM/YYYY.");
    if (!name) nameInput.focus();
    else dateInput.focus();
    return;
  }
  const kindSelect = document.getElementById("dashboard-quick-kind");
  const dailyDate = kindSelect.value === "daily" ? dateKey() : null;
  if (addTask(categorySelect.value, name, dueDate, prioritySelect.value, dailyDate)) {
    nameInput.value = "";
    dateInput.value = formatDate(dateKey());
    prioritySelect.value = "normal";
    nameInput.focus();
  }
});

// La vista previa se invalida al cambiar el texto; nunca se importa un borrador distinto al revisado.
importForm.addEventListener("input", event => {
  if (event.target === importFile) return;
  if (event.target === importFormat) {
    updateImportFormat();
    importFile.value = "";
  }
  clearImportPreview();
});
importFile.addEventListener("change", async () => {
  const file = importFile.files[0];
  if (!file) return;
  clearImportPreview();
  const previousSource = importSource.value;
  try {
    const contents = await file.text();
    if (!importDialog.open || importFile.files[0] !== file || importSource.value !== previousSource) return;
    importSource.value = contents;
    previewImport();
  } catch (_) {
    if (importDialog.open && importFile.files[0] === file) clearImportPreview("No se pudo leer el archivo. Prueba pegando el contenido.", true);
  } finally {
    if (importFile.files[0] === file) importFile.value = "";
  }
});
document.getElementById("import-copy-prompt").addEventListener("click", async () => {
  const prompt = buildImportPrompt();
  try {
    await navigator.clipboard.writeText(prompt);
    if (!importDialog.open) return;
    const feedback = document.getElementById("import-feedback");
    feedback.classList.remove("is-error");
    feedback.classList.add("is-success");
    feedback.textContent = "Instrucciones copiadas.";
  } catch (_) {
    window.prompt("Copia estas instrucciones para la IA", prompt);
  }
});
document.getElementById("import-preview-button").addEventListener("click", previewImport);
importForm.addEventListener("submit", event => {
  event.preventDefault();
  if (!pendingImportTasks) {
    previewImport();
    return;
  }
  const taskCount = pendingImportTasks.length;
  const subtaskCount = pendingImportTasks.reduce((total, task) => total + task.subtasks.length, 0);
  if (!importTaskBatch(pendingImportTasks)) {
    clearImportPreview("No se pudo importar el lote. Revisa las categorías y genera otra vista previa.", true);
    return;
  }
  pendingImportTasks = null;
  importDialog.close();
  alert(`Se agregaron ${pluralize(taskCount, "tarea", "tareas")} y ${pluralize(subtaskCount, "subtarea", "subtareas")}.`);
});

// Guardar la edición de una tarea; si cambia la categoría, se mueve sin recrearla.
document.getElementById("task-edit-form").addEventListener("submit", event => {
  event.preventDefault();
  if (!editingTask) return;
  const oldCategoryId = editingTask.categoryId;
  const task = getTask(oldCategoryId, editingTask.taskId);
  const name = document.getElementById("edit-task-name").value.trim();
  const dueDate = parseDisplayDate(document.getElementById("edit-task-date").value);
  const priority = normalizeTaskPriority(document.getElementById("edit-task-priority").value);
  const newCategoryId = document.getElementById("edit-task-category").value;
  if (!task || !name || !dueDate || !getCategory(newCategoryId)) {
    alert("Revisa el nombre, la categoría y la fecha. El formato requerido es DD/MM/YYYY.");
    return;
  }
  task.text = name.slice(0, MAX_TASK_TITLE);
  task.dueDate = dueDate;
  task.priority = priority;
  if (newCategoryId !== oldCategoryId) {
    state.tasks[oldCategoryId] = state.tasks[oldCategoryId].filter(item => item.id !== task.id);
    state.tasks[newCategoryId] ||= [];
    state.tasks[newCategoryId].push(task);
  }
  saveState();
  taskDialog.close();
  editingTask = null;
  renderAll();
});

// El borrado definitivo pide confirmación y no se mezcla con el archivado.
document.getElementById("task-delete-button").addEventListener("click", () => {
  if (editingTask) deleteTask(editingTask.categoryId, editingTask.taskId);
});

document.getElementById("category-form").addEventListener("submit", event => {
  event.preventDefault();
  const values = {
    name: document.getElementById("category-name").value,
    color: document.querySelector('input[name="category-color"]:checked')?.value
  };
  if (!normalizeCategoryName(values.name)) return;
  const saved = editingCategoryId ? updateCategory(editingCategoryId, values) : createCategory(values);
  if (saved) {
    categoryDialog.close();
    editingCategoryId = null;
  }
});

document.getElementById("category-delete-button").addEventListener("click", () => {
  if (editingCategoryId && deleteCategory(editingCategoryId)) {
    categoryDialog.close();
    editingCategoryId = null;
  }
});

// Restaurar registros archivados.
archiveView.addEventListener("click", event => {
  const button = event.target.closest("[data-restore-id]");
  if (button) restoreTask(button.dataset.restoreId);
});

// Los botones Cancelar y X cierran el diálogo correspondiente.
for (const closeButton of document.querySelectorAll("[data-close-dialog]")) {
  closeButton.addEventListener("click", () => document.getElementById(closeButton.dataset.closeDialog).close());
}

// ============================================================================
// 12. ACTUALIZACIÓN GENERAL Y CAMBIO DE FECHA
// ============================================================================
function updateCurrentDate() {
  document.getElementById("current-date").textContent = todayLongLabel();
}

function renderAll() {
  renderDashboard();
  renderArchive();
  updateCurrentDate();
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  updateCurrentDate();
  if (dateKey() !== lastRenderedDate) {
    lastRenderedDate = dateKey();
    renderAll();
  }
  if (cloudReady) refreshCloudStateIfIdle();
});

// Actualiza la hora y recalcula el riesgo cuando cambia el día.
setInterval(() => {
  updateCurrentDate();
  const today = dateKey();
  if (cloudReady && today !== lastRenderedDate) {
    lastRenderedDate = today;
    renderAll();
  }
}, 30000);

// ============================================================================
// 14. SUPABASE: lectura, mapeo y sincronización por diferencias
//     Tablas: categories → tasks → subtasks (cada una depende de la anterior).
//     saveState() envía una instantánea; persistCloudSnapshot() la compara con la
//     última sincronizada y escribe solo lo que cambió.
// ============================================================================
const supabaseClient = window.supabaseClient;

function timestampToIso(value) {
  if (!value || typeof value !== "string") return null;
  const localMatch = value.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})$/);
  if (localMatch) {
    const [, day, month, year, hour, minute] = localMatch;
    const date = new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), 0, 0);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function timestampFromDatabase(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : formatTimestamp(date);
}

// Comprueba una sola vez por sesión que la base tiene las columnas y tablas que la app necesita.
async function verifySchema() {
  const categoryCheck = await supabaseClient.from("categories").select("id,color,bg").limit(1);
  if (categoryCheck.error) {
    throw new Error(`No se pudo consultar categories (incluidas las columnas color y bg). Ejecuta primero 02_migration_visual_archive_fields.sql en SQL Editor. Detalle: ${categoryCheck.error.message}`);
  }
  const taskCheck = await supabaseClient.from("tasks").select("id,archived_category_name,archived_area,due_date,priority").limit(1);
  if (taskCheck.error) {
    throw new Error(`No se pudo consultar tasks (incluidas las columnas due_date y priority). Ejecuta primero 06_migration_task_due_date_priority.sql en SQL Editor. Detalle: ${taskCheck.error.message}`);
  }
  const dailyTaskCheck = await supabaseClient.from("tasks").select("daily_date").limit(1);
  if (dailyTaskCheck.error) {
    throw new Error(`No se pudo consultar daily_date. Ejecuta 07_migration_daily_tasks.sql en SQL Editor. Detalle: ${dailyTaskCheck.error.message}`);
  }
  const subtaskCheck = await supabaseClient.from("subtasks").select("id").limit(1);
  if (subtaskCheck.error) {
    throw new Error(`No se pudo consultar subtasks. Ejecuta primero 05_migration_subtasks_free_categories.sql en SQL Editor. Detalle: ${subtaskCheck.error.message}`);
  }
  schemaChecked = true;
}

async function fetchCloudRows() {
  if (!supabaseClient) throw new Error("No se pudo inicializar supabase-js. Comprueba que el CDN esté disponible.");
  if (!schemaChecked) await verifySchema();

  const { data: categories, error: categoriesError } = await supabaseClient
    .from("categories").select("*").order("sort_order", { ascending: true }).order("created_at", { ascending: true });
  if (categoriesError) throw categoriesError;
  const { data: tasks, error: tasksError } = await supabaseClient
    .from("tasks").select("*").order("sort_order", { ascending: true }).order("created_at", { ascending: true });
  if (tasksError) throw tasksError;
  const { data: subtasks, error: subtasksError } = await supabaseClient
    .from("subtasks").select("*").order("sort_order", { ascending: true }).order("created_at", { ascending: true });
  if (subtasksError) throw subtasksError;
  return { categories: categories || [], tasks: tasks || [], subtasks: subtasks || [] };
}

function mapCloudRowsToState(rows) {
  const categories = rows.categories.map((row, index) => {
    const color = isHexColor(row.color) ? row.color : CATEGORY_COLORS[index % CATEGORY_COLORS.length];
    return {
      id: row.id,
      name: row.name,
      daysLimit: Math.max(1, Math.min(3650, Number(row.deadline_days) || DEFAULT_DEADLINE_DAYS)),
      color,
      bg: row.bg || `${color}19`
    };
  });
  const categoryMap = new Map(categories.map(category => [category.id, category]));
  const tasks = Object.fromEntries(categories.map(category => [category.id, []]));
  const archived = [];

  const subtasksByTask = new Map();
  for (const row of rows.subtasks) {
    if (!subtasksByTask.has(row.task_id)) subtasksByTask.set(row.task_id, []);
    subtasksByTask.get(row.task_id).push({
      id: row.id,
      text: row.title,
      completed: Boolean(row.completed_at),
      completedAt: timestampFromDatabase(row.completed_at),
      createdAt: row.created_at || new Date().toISOString()
    });
  }

  for (const row of rows.tasks) {
    const category = categoryMap.get(row.category_id);
    // Una tarea activa sin categoría no tiene dónde mostrarse; las archivadas sí se conservan.
    if (!category && !row.archived_at) continue;
    const task = {
      id: row.id,
      text: row.title,
      completed: Boolean(row.completed_at),
      completedAt: timestampFromDatabase(row.completed_at),
      dueDate: row.due_date || row.reference_date,
      dailyDate: row.daily_date || null,
      priority: normalizeTaskPriority(row.priority),
      referenceDate: row.reference_date || row.due_date,
      createdAt: row.created_at || new Date().toISOString(),
      subtasks: subtasksByTask.get(row.id) || []
    };
    if (row.archived_at) {
      archived.push({
        ...task,
        categoryId: category ? category.id : null,
        categoryName: row.archived_category_name || category?.name || "Categoría eliminada",
        archivedAt: timestampFromDatabase(row.archived_at) || formatTimestamp()
      });
    } else {
      tasks[row.category_id].push(task);
    }
  }
  return { categories, tasks, archived };
}

function cloudCategoryRow(category, index) {
  return {
    id: category.id,
    user_id: currentUser.id,
    name: category.name,
    area: DB_AREA_VALUE,
    deadline_days: Math.max(1, Math.min(3650, Number(category.daysLimit) || DEFAULT_DEADLINE_DAYS)),
    sort_order: (index + 1) * 10,
    color: category.color || null,
    bg: category.bg || null
  };
}

function cloudTaskRow(task, categoryId, sortOrder, archivedInfo = null) {
  return {
    id: task.id,
    user_id: currentUser.id,
    category_id: categoryId,
    title: task.text,
    reference_date: parseDateKey(task.referenceDate) ? task.referenceDate : (parseDateKey(task.dueDate) ? task.dueDate : dateKey()),
    due_date: parseDateKey(task.dueDate) ? task.dueDate : dateKey(),
    daily_date: task.dailyDate || null,
    priority: normalizeTaskPriority(task.priority),
    completed_at: task.completed ? (timestampToIso(task.completedAt) || new Date().toISOString()) : null,
    archived_at: archivedInfo ? (timestampToIso(archivedInfo.archivedAt) || new Date().toISOString()) : null,
    archived_category_name: archivedInfo ? (archivedInfo.categoryName || null) : null,
    archived_area: archivedInfo ? DB_AREA_VALUE : null,
    sort_order: sortOrder,
    created_at: timestampToIso(task.createdAt) || new Date().toISOString()
  };
}

function cloudTaskRows(snapshot) {
  const rows = [];
  for (const category of snapshot.categories) {
    (snapshot.tasks[category.id] || []).forEach((task, index) => rows.push(cloudTaskRow(task, category.id, (index + 1) * 10)));
  }
  snapshot.archived.forEach((task, index) => rows.push(cloudTaskRow(task, task.categoryId || null, 100000 + index, task)));
  return rows;
}

// Las subtareas de tareas activas y archivadas viajan juntas.
function cloudSubtaskRows(snapshot) {
  const rows = [];
  const pushFor = task => (task.subtasks || []).forEach((subtask, index) => rows.push({
    id: subtask.id,
    user_id: currentUser.id,
    task_id: task.id,
    title: subtask.text,
    completed_at: subtask.completed ? (timestampToIso(subtask.completedAt) || new Date().toISOString()) : null,
    sort_order: (index + 1) * 10,
    created_at: timestampToIso(subtask.createdAt) || new Date().toISOString()
  }));
  for (const category of snapshot.categories) (snapshot.tasks[category.id] || []).forEach(pushFor);
  snapshot.archived.forEach(pushFor);
  return rows;
}

function changedFields(before, after, fields) {
  const changes = {};
  for (const field of fields) {
    if (JSON.stringify(before?.[field] ?? null) !== JSON.stringify(after[field] ?? null)) changes[field] = after[field];
  }
  return changes;
}

async function runInBatches(jobs, size = 8) {
  for (let offset = 0; offset < jobs.length; offset += size) {
    await Promise.all(jobs.slice(offset, offset + size).map(job => job()));
  }
}

async function upsertInChunks(table, rows) {
  for (let offset = 0; offset < rows.length; offset += 100) {
    const { error } = await supabaseClient.from(table).upsert(rows.slice(offset, offset + 100), { onConflict: "id" });
    if (error) throw error;
  }
}

async function deleteByIds(table, ids) {
  for (let offset = 0; offset < ids.length; offset += 100) {
    const { error } = await supabaseClient.from(table).delete().eq("user_id", currentUser.id).in("id", ids.slice(offset, offset + 100));
    if (error) throw error;
  }
}

// Compara la instantánea actual con la última sincronizada y escribe solo lo que cambió.
// El orden respeta las claves foráneas:
//   crear/actualizar: categorías → tareas → subtareas
//   eliminar:         subtareas → tareas → categorías
async function persistCloudSnapshot(snapshot) {
  if (!currentUser) throw new Error("No hay una sesión autenticada.");
  const baseline = lastSyncedSnapshot || { categories: [], tasks: {}, archived: [] };

  // 1) Categorías (incluye el orden: sort_order sale de la posición en el tablero).
  const categoryFields = ["name", "area", "deadline_days", "sort_order", "color", "bg"];
  const previousCategoryRows = new Map(baseline.categories.map((category, index) => [category.id, cloudCategoryRow(category, index)]));
  const currentCategoryRows = snapshot.categories.map((category, index) => cloudCategoryRow(category, index));
  await upsertInChunks("categories", currentCategoryRows.filter(row => !previousCategoryRows.has(row.id)));
  await runInBatches(currentCategoryRows.filter(row => previousCategoryRows.has(row.id)).flatMap(row => {
    const changes = changedFields(previousCategoryRows.get(row.id), row, categoryFields);
    if (!Object.keys(changes).length) return [];
    return [async () => {
      const { error } = await supabaseClient.from("categories").update(changes).eq("id", row.id).eq("user_id", currentUser.id);
      if (error) throw error;
    }];
  }));

  // 2) Tareas. Las archivadas de una categoría eliminada pasan a category_id = null.
  const taskFields = ["category_id", "title", "reference_date", "due_date", "daily_date", "priority", "completed_at", "archived_at", "archived_category_name", "archived_area", "sort_order", "created_at"];
  const previousTaskRows = new Map(cloudTaskRows(baseline).map(row => [row.id, row]));
  const currentTaskRows = cloudTaskRows(snapshot);
  await upsertInChunks("tasks", currentTaskRows.filter(row => !previousTaskRows.has(row.id)));
  await runInBatches(currentTaskRows.filter(row => previousTaskRows.has(row.id)).flatMap(row => {
    const changes = changedFields(previousTaskRows.get(row.id), row, taskFields);
    if (!Object.keys(changes).length) return [];
    return [async () => {
      const { error } = await supabaseClient.from("tasks").update(changes).eq("id", row.id).eq("user_id", currentUser.id);
      if (error) throw error;
    }];
  }));

  // 3) Subtareas.
  const subtaskFields = ["task_id", "title", "completed_at", "sort_order", "created_at"];
  const previousSubtaskRows = new Map(cloudSubtaskRows(baseline).map(row => [row.id, row]));
  const currentSubtaskRows = cloudSubtaskRows(snapshot);
  await upsertInChunks("subtasks", currentSubtaskRows.filter(row => !previousSubtaskRows.has(row.id)));
  await runInBatches(currentSubtaskRows.filter(row => previousSubtaskRows.has(row.id)).flatMap(row => {
    const changes = changedFields(previousSubtaskRows.get(row.id), row, subtaskFields);
    if (!Object.keys(changes).length) return [];
    return [async () => {
      const { error } = await supabaseClient.from("subtasks").update(changes).eq("id", row.id).eq("user_id", currentUser.id);
      if (error) throw error;
    }];
  }));

  // 4) Eliminaciones. Solo se borran IDs que esta sesión conocía y el usuario quitó; así
  //    no se pierde lo creado desde otro dispositivo.
  const currentSubtaskIds = new Set(currentSubtaskRows.map(row => row.id));
  await deleteByIds("subtasks", [...previousSubtaskRows.keys()].filter(id => !currentSubtaskIds.has(id)));
  const currentTaskIds = new Set(currentTaskRows.map(row => row.id));
  await deleteByIds("tasks", [...previousTaskRows.keys()].filter(id => !currentTaskIds.has(id)));
  const currentCategoryIds = new Set(currentCategoryRows.map(row => row.id));
  await deleteByIds("categories", [...previousCategoryRows.keys()].filter(id => !currentCategoryIds.has(id)));

  lastSyncedSnapshot = cloneAppState(snapshot);
}

// ============================================================================
// 15. SESIÓN Y ARRANQUE
// ============================================================================
function showAppGate(message, isError = false) {
  const gate = document.getElementById("app-gate");
  const copy = document.getElementById("app-gate-message");
  const retry = document.getElementById("app-gate-retry");
  const signIn = document.getElementById("app-gate-signin");
  if (copy) copy.textContent = message;
  if (retry) retry.classList.toggle("hidden", !isError);
  if (signIn) signIn.classList.toggle("hidden", !isError);
  if (gate) gate.classList.remove("hidden");
}

function hideAppGate() {
  document.getElementById("app-gate")?.classList.add("hidden");
  document.body.classList.remove("app-auth-pending");
}

function applyCloudRows(rows) {
  state = mapCloudRowsToState(rows);
  lastSyncedSnapshot = cloneAppState(state);
  pruneUiPrefs();
}

async function initializeCloudApp() {
  showAppGate("Comprobando tu sesión y cargando tus tareas…");
  if (!supabaseClient) {
    showAppGate("No se pudo cargar Supabase. Comprueba la conexión a Internet y vuelve a intentarlo.", true);
    return;
  }

  const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session) {
    window.location.replace("login.html");
    return;
  }

  currentUser = sessionData.session.user;
  const emailLabel = document.getElementById("user-email-label");
  if (emailLabel) emailLabel.textContent = currentUser.email || "Usuario autenticado";
  setCloudStatus("Conectando con Supabase…", "saving");

  loadUiPrefs(currentUser.id);
  applyCloudRows(await fetchCloudRows());
  cloudReady = true;
  renderAll();
  setView("dashboard");
  setCloudStatus("Sincronizado con Supabase", "ok");
  hideAppGate();
}

// Reintento de carga cuando falla la red o la configuración de Data API/RLS.
document.getElementById("app-gate-retry")?.addEventListener("click", () => {
  initializeCloudApp().catch(error => showAppGate(`No se pudo conectar: ${error.message || error}`, true));
});

document.getElementById("logout-button")?.addEventListener("click", async () => {
  if (!supabaseClient) return;
  setCloudStatus("Cerrando sesión…", "saving");
  const { error } = await supabaseClient.auth.signOut();
  if (error) {
    setCloudStatus("No se pudo cerrar sesión", "error");
    window.alert(error.message);
    return;
  }
  window.location.replace("login.html");
});

// Si la sesión expira o se cierra desde otra pestaña, evita dejar datos visibles.
supabaseClient?.auth.onAuthStateChange(event => {
  if (event === "SIGNED_OUT") window.location.replace("login.html");
});

// Al volver a la pestaña se leen los datos de Supabase (por si cambiaron desde otro dispositivo).
// Nunca se pisan cambios pendientes ni se redibuja mientras el usuario escribe en un campo.
async function refreshCloudStateIfIdle() {
  if (!cloudReady || !currentUser || cloudSaveTimer || cloudRefreshInFlight) return;
  const active = document.activeElement;
  if (active?.matches(".tl-row input")) return;
  cloudRefreshInFlight = true;
  try {
    await cloudSaveQueue;
    if (cloudSaveTimer) return;
    // Si falló una escritura anterior, reintenta guardar el estado local antes de leer la nube.
    if (cloudSyncErrorShown) {
      await persistCloudSnapshot(cloneAppState(state));
      cloudSyncErrorShown = false;
      setCloudStatus("Sincronizado con Supabase", "ok");
      return;
    }
    applyCloudRows(await fetchCloudRows());
    renderAll();
    setCloudStatus("Sincronizado con Supabase", "ok");
  } catch (error) {
    console.warn("No se pudo actualizar desde otro dispositivo:", error);
    setCloudStatus("Sin conexión con Supabase", "error");
  } finally {
    cloudRefreshInFlight = false;
  }
}

window.addEventListener("focus", refreshCloudStateIfIdle);

// Navegación del heatmap mensual. No modifica tareas ni datos de Supabase.
document.getElementById("heatmap-prev-month")?.addEventListener("click", () => changeHeatmapMonth(-1));
document.getElementById("heatmap-next-month")?.addEventListener("click", () => changeHeatmapMonth(1));

// Primera carga: requiere sesión y obtiene los registros privados desde PostgreSQL.
initializeCloudApp().catch(error => {
  console.error("No se pudo iniciar la aplicación:", error);
  showAppGate(`No se pudo conectar con Supabase: ${error.message || error}`, true);
});
