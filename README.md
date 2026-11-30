# Gestor de Tareas — V5.1

Aplicación web estática (HTML, CSS y JavaScript, sin build) con Supabase Auth + PostgreSQL. GitHub Pages aloja la interfaz. Cada usuario ve solo sus registros gracias a RLS.

## Qué cambió en la V5.1 (solo interfaz, sin migración SQL)

- **Lista única de tareas hacia abajo** en lugar de una tarjeta por categoría. Cada fila muestra una barra con el color de su categoría y, al final, la categoría como etiqueta.
- **Cintas por tarea:**
  - Urgencia: **Urgente** (rojo, alcanzó el plazo de su categoría), **Pendiente** (amarillo, el plazo corre) y **En plazo** (verde, la fecha de referencia aún no llega). Las completadas muestran «Hecha».
  - Plazo: **Vencida · N d** (la fecha de referencia ya pasó) o **Vence hoy / Vence en N d** (hoy o dentro de los próximos `DUE_SOON_DAYS` = 3 días, constante al inicio de `app.js`).
- **Filtros combinables:** categoría (barra de etiquetas; el lápiz de cada una la edita), plazo (Vencidas / Por vencer) y urgencia (Urgente / Pendiente / En plazo). Pulsar de nuevo un filtro activo lo quita; «Limpiar filtros» los quita todos.
- Orden de la lista: pendientes primero, de más a menos urgente, luego por fecha; las completadas al final.
- Se quitó el arrastre de tareas y categorías (en una lista ordenada automáticamente no tiene sentido). Para mover una tarea de categoría se usa el lápiz de la tarea. El orden de las categorías solo afecta a los desplegables.

## Qué cambió en la V5.0

- **Sin áreas fijas.** Desaparecen «Operacional» y «Contabilidad» como secciones del código. Cada usuario crea sus propias **categorías** (nombre, plazo de referencia en días y color).
- **Gestión de categorías en la página:** crear (`+ Nueva categoría`), editar (lápiz), minimizar (flecha) y eliminar (dentro de «Editar categoría»).
- **Ordenar arrastrando:** las categorías se mueven con el asa ⠿ de su cabecera (una línea verde marca dónde caerán). Con el teclado: foco en el asa y flechas. Las tareas también se arrastran por su asa, dentro de una categoría o hacia otra.
- **Subtareas:** cada tarea tiene un botón de lista para abrir sus subtareas. Cada subtarea tiene su propio check; se renombra haciendo clic en su texto (Enter guarda, Esc cancela) y se elimina con ×.
- **Barra de progreso por tarea** (aparece al tener subtareas, con contador `2/5`). Reglas:
  - Al marcar todas las subtareas, la tarea se completa sola; si desmarcas o agregas una, vuelve a pendiente.
  - Marcar el check de la tarea marca todas sus subtareas (y desmarcarlo las desmarca).
- El progreso de cada categoría y el global sigue contando **tareas completadas / tareas**.
- Al eliminar una categoría se eliminan sus tareas activas; las **archivadas se conservan** en Archivados.

## Archivos

- `index.html`, `styles.css`, `app.js`: interfaz y lógica.
- `login.html`, `login.css`, `auth.js`: acceso.
- `supabase-config.js`: Project URL y publishable key (no se modifica).
- `theme.js`: modo claro/nocturno.
- `03_migration_dynamic_categories.sql`: migración anterior (categorías sin valores por defecto).
- `04_reset_test_data_all_users.sql`: **borra tareas y categorías de TODOS los usuarios**. Solo para datos de prueba.
- `05_migration_subtasks_free_categories.sql`: **nueva, obligatoria para la V5.0.**

## Instalación de la V5.0

1. En Supabase > SQL Editor, ejecuta **una sola vez** `05_migration_subtasks_free_categories.sql`. Es incremental: crea la tabla `subtasks` (con RLS), permite `tasks.category_id` nulo (para conservar archivadas de categorías eliminadas) y convierte el contenedor oculto `__CONTABILIDAD_GENERAL__` en una categoría normal llamada «Contabilidad».
2. Sube a la raíz del repositorio: `index.html`, `styles.css`, `app.js`, `login.html` y `README.md`. Conserva tu `supabase-config.js`.
3. Recarga con Ctrl+F5. Si falta el paso 1, la app lo indica al abrir.

## Modelo de datos

`categories` (name, deadline_days, color, bg, sort_order) → `tasks` (category_id, title, reference_date, completed_at, archived_*) → `subtasks` (task_id, title, completed_at, sort_order). Las columnas `categories.area` y `tasks.archived_area` ya no se muestran; la app escribe un valor fijo por compatibilidad.

## Limitaciones conocidas

- El arrastre usa HTML5 drag & drop: no funciona con el dedo en pantallas táctiles. Las categorías se pueden reordenar con el teclado; en el móvil, de momento, no.
- Las subtareas no se reordenan arrastrando (se muestran en orden de creación).

## Seguridad

- `supabase-config.js` contiene únicamente la URL del proyecto y una publishable key, diseñadas para estar en el frontend.
- Nunca agregues una `sb_secret_`, `service_role` ni la contraseña de PostgreSQL al repositorio.
- La privacidad de los registros depende de las políticas RLS activas en `categories` y `tasks`.
