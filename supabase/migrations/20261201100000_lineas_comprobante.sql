-- =====================================================================
--  Líneas de imputación del comprobante
--
--  Una factura del corralón puede traer materiales de estructura y
--  mano de obra de estructura en el mismo papel, y hasta ahora el
--  comprobante tenía un solo rubro y un solo importe. Ahora la
--  cabecera guarda lo del papel (proveedor, tipo, fecha, caja, total)
--  y las líneas guardan la imputación: rubro, naturaleza e importe.
--
--  La naturaleza es un segundo eje, no un rubro aparte. Desdoblar los
--  rubros en "Estructura - materiales" y "Estructura - mano de obra"
--  duplicaría la lista, rompería los presupuestos (que son por rubro)
--  y haría que preguntar cuánta mano de obra lleva la obra entera sea
--  comparar textos. Como columna propia es un cruce.
--
--  La línea lleva su importe y su IVA. Dos alícuotas distintas pueden
--  convivir en una misma factura: materiales al 21% y mano de obra
--  para vivienda al 10,5%. Si el IVA no se carga por línea, se
--  reparte proporcional al importe.
-- =====================================================================

create table if not exists public.comprobante_lineas (
  id             uuid primary key default gen_random_uuid(),
  comprobante_id uuid not null references public.comprobantes(id) on delete cascade,
  rubro_id       uuid not null references public.rubros(id) on delete restrict,
  naturaleza     text check (naturaleza in
                   ('Materiales','Mano de obra','Subcontrato','Otros')),
  importe        numeric(14,2) not null check (importe > 0),
  iva            numeric(14,2) not null default 0 check (iva >= 0),
  detalle        text default '',
  orden          int not null default 0,
  creado_en      timestamptz not null default now()
);

comment on column public.comprobante_lineas.naturaleza is
  'Materiales, Mano de obra, Subcontrato u Otros. Nulo en las líneas '
  'que vienen de comprobantes cargados antes de esta migración.';
comment on column public.comprobante_lineas.importe is
  'Parte del importe total del comprobante que se imputa a este rubro '
  'y naturaleza, en la moneda del comprobante. La suma de las líneas '
  'no puede superar el total.';

create index if not exists lineas_comprobante_idx
  on public.comprobante_lineas (comprobante_id, orden);
create index if not exists lineas_rubro_idx
  on public.comprobante_lineas (rubro_id, naturaleza);


-- ---------------------------------------------------------------------
--  Lo que ya estaba cargado pasa a una línea por comprobante
--
--  No se pierde nada y los totales no se mueven: cada línea se lleva
--  el rubro y el importe completo del comprobante. La naturaleza
--  queda nula porque nadie la declaró, y se completa a mano cuando
--  haga falta.
--
--  Va antes de crear los disparadores a propósito. El de período
--  cerrado rechazaría estas filas en toda obra que ya tenga un cierre
--  hecho, y el de auditoría llenaría el registro de cambios con una
--  entrada por comprobante histórico.
-- ---------------------------------------------------------------------
insert into public.comprobante_lineas (comprobante_id, rubro_id, importe, iva, orden)
select g.id, g.rubro_id, g.importe, g.iva, 0
  from public.comprobantes g
 where not exists (select 1 from public.comprobante_lineas l
                    where l.comprobante_id = g.id);


alter table public.comprobante_lineas enable row level security;

-- La línea se ve si se ve el comprobante que la contiene
drop policy if exists linea_ver on public.comprobante_lineas;
create policy linea_ver on public.comprobante_lineas for select to authenticated
  using (exists (select 1 from public.comprobantes g
                  where g.id = comprobante_id and public.obra_visible(g.obra_id)));
drop policy if exists linea_crear on public.comprobante_lineas;
create policy linea_crear on public.comprobante_lineas for insert to authenticated
  with check (public.puede_editar());
drop policy if exists linea_editar on public.comprobante_lineas;
create policy linea_editar on public.comprobante_lineas for update to authenticated
  using (public.puede_editar()) with check (public.puede_editar());
drop policy if exists linea_borrar on public.comprobante_lineas;
create policy linea_borrar on public.comprobante_lineas for delete to authenticated
  using (public.es_admin());

drop trigger if exists auditar on public.comprobante_lineas;
create trigger auditar after insert or update or delete on public.comprobante_lineas
  for each row execute function public.registrar_cambio();


-- ---------------------------------------------------------------------
--  El período cerrado también protege las líneas
--
--  proteger_cierre() lee NEW.obra_id y NEW.fecha, que la línea no
--  tiene: las busca en su comprobante.
-- ---------------------------------------------------------------------
create or replace function public.proteger_cierre_linea()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_comp  uuid := coalesce(NEW.comprobante_id, OLD.comprobante_id);
  v_obra  uuid;
  v_fecha date;
  v_hasta date;
begin
  select obra_id, fecha into v_obra, v_fecha
    from public.comprobantes where id = v_comp;

  -- El comprobante ya no está: es el borrado en cascada, no hay nada que proteger
  if v_obra is null then return coalesce(NEW, OLD); end if;

  v_hasta := public.periodo_cerrado(v_obra);
  if v_hasta is not null and v_fecha <= v_hasta then
    raise exception 'El período hasta el % está cerrado. Para modificar la imputación hay que reabrirlo.', v_hasta
      using errcode = 'check_violation';
  end if;
  return coalesce(NEW, OLD);
end $$;

revoke execute on function public.proteger_cierre_linea() from public, anon;

drop trigger if exists proteger on public.comprobante_lineas;
create trigger proteger before insert or update or delete on public.comprobante_lineas
  for each row execute function public.proteger_cierre_linea();


-- ---------------------------------------------------------------------
--  Las líneas no pueden sumar más que el comprobante
--
--  Que sumen de menos sí se permite: es el estado normal mientras se
--  está cargando, porque la cabecera y las líneas llegan en pedidos
--  separados. Lo que quedó imputado de menos se lista en la vista
--  revisar_imputacion, no se bloquea.
-- ---------------------------------------------------------------------
create or replace function public.validar_suma_lineas()
returns trigger language plpgsql set search_path = public as $$
declare
  v_comp  uuid := coalesce(NEW.comprobante_id, OLD.comprobante_id);
  v_total numeric(14,2);
  v_suma  numeric(14,2);
begin
  select importe into v_total from public.comprobantes where id = v_comp;
  if v_total is null then return coalesce(NEW, OLD); end if;

  select coalesce(sum(importe), 0) into v_suma
    from public.comprobante_lineas where comprobante_id = v_comp;

  -- Un centavo de tolerancia: los repartos proporcionales redondean
  if v_suma > v_total + 0.01 then
    raise exception 'Las líneas suman % y el comprobante es de %. Ajustá la imputación.',
      v_suma, v_total using errcode = 'check_violation';
  end if;
  return coalesce(NEW, OLD);
end $$;

revoke execute on function public.validar_suma_lineas() from public, anon;

drop trigger if exists validar_suma on public.comprobante_lineas;
create trigger validar_suma after insert or update on public.comprobante_lineas
  for each row execute function public.validar_suma_lineas();


-- ---------------------------------------------------------------------
--  Guardar la imputación completa de un comprobante
--
--  Reemplazar las líneas desde el navegador necesitaría borrar, y el
--  rol de carga no borra nunca. Además la cabecera y las líneas
--  llegan en pedidos distintos, así que entre uno y otro el
--  comprobante quedaría a medio imputar.
--
--  Esta función hace las dos cosas en una sola transacción y exige
--  que las líneas sumen exactamente el total, que es lo que el
--  disparador por fila no puede verificar.
-- ---------------------------------------------------------------------
create or replace function public.imputar_comprobante(p_comprobante uuid, p_lineas jsonb)
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_total numeric(14,2);
  v_obra  uuid;
  v_fecha date;
  v_hasta date;
  v_suma  numeric(14,2);
  v_n     int;
begin
  if not public.puede_editar() then
    raise exception 'No tenés permiso para imputar comprobantes.'
      using errcode = 'insufficient_privilege';
  end if;

  select importe, obra_id, fecha into v_total, v_obra, v_fecha
    from public.comprobantes where id = p_comprobante;

  if v_total is null then
    raise exception 'El comprobante no existe o ya no está.'
      using errcode = 'no_data_found';
  end if;

  v_hasta := public.periodo_cerrado(v_obra);
  if v_hasta is not null and v_fecha <= v_hasta then
    raise exception 'El período hasta el % está cerrado. Para cambiar la imputación hay que reabrirlo.', v_hasta
      using errcode = 'check_violation';
  end if;

  select coalesce(sum((l->>'importe')::numeric), 0) into v_suma
    from jsonb_array_elements(p_lineas) l;

  if abs(v_suma - v_total) > 0.01 then
    raise exception 'Las líneas suman % y el comprobante es de %. Tienen que dar igual.',
      v_suma, v_total using errcode = 'check_violation';
  end if;

  delete from public.comprobante_lineas where comprobante_id = p_comprobante;

  insert into public.comprobante_lineas
         (comprobante_id, rubro_id, naturaleza, importe, iva, detalle, orden)
  select p_comprobante,
         (l->>'rubro_id')::uuid,
         nullif(l->>'naturaleza', ''),
         (l->>'importe')::numeric,
         coalesce((l->>'iva')::numeric, 0),
         coalesce(l->>'detalle', ''),
         (n - 1)::int
    from jsonb_array_elements(p_lineas) with ordinality as t(l, n);

  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke execute on function public.imputar_comprobante(uuid, jsonb) from public, anon;
grant  execute on function public.imputar_comprobante(uuid, jsonb) to authenticated;


-- ---------------------------------------------------------------------
--  La vista que leen los informes
--
--  Resuelve el dólar de cada línea con la cotización de su
--  comprobante, para no repetir esa cuenta en cada pantalla.
-- ---------------------------------------------------------------------
create or replace view public.imputaciones
with (security_invoker = true) as
  select l.id,
         l.comprobante_id,
         l.rubro_id,
         l.naturaleza,
         l.importe,
         l.iva,
         l.detalle,
         l.orden,
         g.obra_id,
         g.caja_id,
         g.fecha,
         g.tipo,
         g.proveedor,
         g.pago,
         g.afecta_caja,
         g.computa_honorarios,
         g.moneda,
         g.cotizacion,
         round(case when g.moneda = 'USD' then l.importe
                    else l.importe / g.cotizacion end, 2) as usd
    from public.comprobante_lineas l
    join public.comprobantes g on g.id = l.comprobante_id;

revoke all on public.imputaciones from anon;
grant select on public.imputaciones to authenticated;
-- La rendición del inversor se arma en una Edge Function, que entra con
-- la clave de servicio y necesita leer las líneas para los totales por rubro
grant select on public.imputaciones to service_role;


create or replace view public.revisar_imputacion
with (security_invoker = true) as
  select g.obra_id,
         g.id as comprobante_id,
         g.fecha,
         g.tipo || ' · ' || g.proveedor as detalle,
         g.importe as total,
         coalesce(sum(l.importe), 0) as imputado,
         g.importe - coalesce(sum(l.importe), 0) as falta
    from public.comprobantes g
    left join public.comprobante_lineas l on l.comprobante_id = g.id
   group by g.id
  having g.importe - coalesce(sum(l.importe), 0) > 0.01;

revoke all on public.revisar_imputacion from anon;
grant select on public.revisar_imputacion to authenticated;

comment on view public.revisar_imputacion is
  'Comprobantes cuyas líneas no llegan a cubrir el total. Es el estado '
  'normal mientras se carga; si queda así, hay plata sin imputar a un rubro.';


-- ---------------------------------------------------------------------
--  Control
-- ---------------------------------------------------------------------
select 'tabla comprobante_lineas' as objeto,
       (select count(*) from information_schema.tables
        where table_name = 'comprobante_lineas')::text as ok
union all
select 'politicas de comprobante_lineas',
       (select count(*) from pg_policies where tablename = 'comprobante_lineas')::text
union all
select 'comprobantes migrados',
       (select count(*) from public.comprobante_lineas)::text
union all
select 'comprobantes sin linea (deberia ser 0)',
       (select count(*) from public.comprobantes g
         where not exists (select 1 from public.comprobante_lineas l
                            where l.comprobante_id = g.id))::text
union all
select 'diferencia total entre lineas y comprobantes (deberia ser 0)',
       (select coalesce(round(sum(g.importe) - (select sum(importe)
                                                  from public.comprobante_lineas), 2), 0)
          from public.comprobantes g)::text;
