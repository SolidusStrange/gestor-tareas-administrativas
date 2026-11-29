-- ============================================================================
-- Gestor de Tareas V5.0 — subtareas y categorías libres
--
-- EJECUTAR UNA SOLA VEZ en Supabase > SQL Editor, ANTES de publicar la V5.0.
-- Es incremental: no borra tareas, categorías ni usuarios.
--
-- Qué hace:
--   1) Crea la tabla public.subtasks (subtareas con su propio check) con RLS.
--   2) Permite que tasks.category_id sea NULL. Así, al eliminar una categoría,
--      sus tareas ARCHIVADAS se conservan en el historial.
--   3) Convierte el contenedor técnico oculto "__CONTABILIDAD_GENERAL__" en una
--      categoría normal llamada "Contabilidad", para que tus tareas contables
--      actuales sigan visibles. Desde ahora es una categoría más: se puede
--      renombrar, ordenar o eliminar.
--   4) Normaliza sort_order de las categorías (10, 20, 30…) por usuario.
--
-- No toca las columnas categories.area ni tasks.archived_area: la aplicación
-- sigue escribiendo en ellas un valor fijo por compatibilidad con tu esquema.
-- ============================================================================

begin;

-- 1) SUBTAREAS ---------------------------------------------------------------
create table if not exists public.subtasks (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_id      uuid not null references public.tasks (id) on delete cascade,
  title        text not null check (char_length(btrim(title)) between 1 and 120),
  completed_at timestamptz,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now()
);

create index if not exists subtasks_task_id_idx on public.subtasks (task_id);
create index if not exists subtasks_user_id_idx on public.subtasks (user_id);

alter table public.subtasks enable row level security;

drop policy if exists subtasks_select_own on public.subtasks;
drop policy if exists subtasks_insert_own on public.subtasks;
drop policy if exists subtasks_update_own on public.subtasks;
drop policy if exists subtasks_delete_own on public.subtasks;

create policy subtasks_select_own on public.subtasks
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Además de ser dueño de la fila, la tarea padre debe ser del mismo usuario.
create policy subtasks_insert_own on public.subtasks
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.tasks t
      where t.id = task_id and t.user_id = (select auth.uid())
    )
  );

create policy subtasks_update_own on public.subtasks
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.tasks t
      where t.id = task_id and t.user_id = (select auth.uid())
    )
  );

create policy subtasks_delete_own on public.subtasks
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- Permisos explícitos: solo usuarios con sesión; nunca el rol anónimo.
revoke all on public.subtasks from anon;
grant select, insert, update, delete on public.subtasks to authenticated;

-- 2) CATEGORÍA OPCIONAL EN TAREAS ARCHIVADAS ----------------------------------
alter table public.tasks alter column category_id drop not null;

-- 3) CONTENEDOR TÉCNICO DE CONTABILIDAD → CATEGORÍA NORMAL --------------------
-- Si el usuario ya tenía otra categoría llamada "Contabilidad", el contenedor
-- se renombra a "Contabilidad (general)" para no chocar con el índice único
-- (user_id, lower(btrim(name))).
update public.categories c
set name = case
      when exists (
        select 1 from public.categories o
        where o.user_id = c.user_id
          and o.id <> c.id
          and lower(btrim(o.name)) = 'contabilidad'
      ) then 'Contabilidad (general)'
      else 'Contabilidad'
    end
where c.name = '__CONTABILIDAD_GENERAL__';

-- 4) ORDEN DE CATEGORÍAS ------------------------------------------------------
-- El contenedor de Contabilidad usaba sort_order 2147483000 para quedar al final.
with ranked as (
  select id, row_number() over (partition by user_id order by sort_order, created_at) * 10 as new_order
  from public.categories
)
update public.categories c
set sort_order = r.new_order
from ranked r
where c.id = r.id and c.sort_order is distinct from r.new_order;

commit;

-- Verificación sugerida (debe listar tus categorías sin "__CONTABILIDAD_GENERAL__"):
-- select name, sort_order from public.categories where user_id = auth.uid() order by sort_order;
-- select count(*) from public.subtasks;   -- 0 al inicio
