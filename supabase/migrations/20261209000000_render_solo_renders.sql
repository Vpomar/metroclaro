-- =====================================================================
--  El render de un negocio solo puede apuntar al depósito de renders
--
--  La invitación pública firma el render con la clave secreta. Si la
--  ruta pudiera nombrar cualquier depósito, quien edita un negocio
--  (también el rol carga) podría poner 'comprobantes/…' y publicar un
--  comprobante privado por el enlace. La función ya lo controla; esto
--  lo hace cumplir también la base.
--
--  Si hubiera rutas viejas fuera de renders, se borran antes del
--  control: no se pueden mostrar en la invitación de todos modos.
-- =====================================================================

update public.negocios
   set render = null
 where render is not null
   and render not like 'renders/%';

alter table public.negocios
  drop constraint if exists render_en_renders;

alter table public.negocios
  add constraint render_en_renders
  check (render is null or render like 'renders/%');

select 'control render_en_renders' as objeto,
       (select count(*) from information_schema.table_constraints
        where table_name = 'negocios'
          and constraint_name = 'render_en_renders')::text as ok;
