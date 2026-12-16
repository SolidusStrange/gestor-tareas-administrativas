-- Ejecutar en el SQL Editor de Supabase antes de publicar el cambio.
-- Las tareas existentes conservan la fecha diaria nula y aparecen en Generales.
alter table public.tasks
  add column if not exists daily_date date;

comment on column public.tasks.daily_date is
  'Día de creación de una tarea diaria. Solo se muestra en Diario si sigue pendiente ese día.';
