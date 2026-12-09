-- =====================================================================
--  Cajas por clase, y transferencias entre cajas
--
--  La obra se financia con cuotas de dos clases. Cada clase tiene su
--  caja: lo que entra como cuota A va a una caja de clase A (efectivo
--  o banco), lo que entra como cuota B va a una de clase B.
--
--  Del lado del gasto la regla es la del comprobante: todo lo que va
--  al contador se paga desde una caja de clase A; lo que no tiene
--  comprobante fiscal se paga desde una de clase B.
--
--  Las cajas pueden quedar en negativo. No es un error: significa que
--  una clase financió gastos de la otra, y eso se salda moviendo
--  dinero entre cajas. Esa transferencia es un movimiento propio, no
--  un gasto ni un aporte: si se cargara como gasto inflaría el costo
--  de la obra, y como aporte inflaría el capital integrado.
--
--  La clase queda sin asignar en las cajas que ya existen, a
--  propósito: nadie puede adivinar cuál es cuál. El reporte del
--  contador deja afuera lo que salió de una caja de clase B, y las
--  que siguen sin clasificar entran como entraban hasta hoy, para no
--  vaciar el reporte de golpe. La vista revisar_cajas las lista.
-- =====================================================================

-- ---------------------------------------------------------------------
--  1. La clase de cada caja
-- ---------------------------------------------------------------------
alter table public.cajas
  add column if not exists clase text check (clase in ('A','B'));

comment on column public.cajas.clase is
  'Clase de cuota que alimenta la caja. A: efectivo o banco, sus '
  'movimientos van al contador. B: no van. Nulo significa sin '
  'clasificar, y queda fuera del reporte contable hasta que se defina.';

create index if not exists cajas_clase_idx on public.cajas (obra_id, clase);


-- ---------------------------------------------------------------------
--  2. Transferencias entre cajas
-- ---------------------------------------------------------------------
create table if not exists public.transferencias (
  id         uuid primary key default gen_random_uuid(),
  obra_id    uuid not null references public.obras(id) on delete cascade,
  fecha      date not null default current_date,
  origen_id  uuid not null references public.cajas(id) on delete restrict,
  destino_id uuid not null references public.cajas(id) on delete restrict,
  moneda     text not null default 'USD' check (moneda in ('ARS','USD')),
  importe    numeric(14,2) not null check (importe > 0),
  cotizacion numeric(14,4) not null default 1 check (cotizacion > 0),
  usd        numeric(14,2) generated always as (
               case when moneda = 'USD' then importe else importe / cotizacion end
             ) stored,
  motivo     text not null default '',
  creado_por uuid references public.perfiles(id),
  creado_en  timestamptz not null default now(),
  constraint cajas_distintas check (origen_id <> destino_id)
);

create index if not exists transferencias_obra_idx
  on public.transferencias (obra_id, fecha desc);

alter table public.transferencias enable row level security;

-- Es un movimiento interno de administración: el inversor ve el
-- consolidado, donde las dos puntas se netean y no cambia nada.
drop policy if exists transferencia_ver on public.transferencias;
create policy transferencia_ver    on public.transferencias for select to authenticated
  using (public.puede_editar());
drop policy if exists transferencia_crear on public.transferencias;
create policy transferencia_crear  on public.transferencias for insert to authenticated
  with check (public.puede_editar());
drop policy if exists transferencia_editar on public.transferencias;
create policy transferencia_editar on public.transferencias for update to authenticated
  using (public.puede_editar()) with check (public.puede_editar());
drop policy if exists transferencia_borrar on public.transferencias;
create policy transferencia_borrar on public.transferencias for delete to authenticated
  using (public.es_admin());

drop trigger if exists auditar on public.transferencias;
create trigger auditar after insert or update or delete on public.transferencias
  for each row execute function public.registrar_cambio();

drop trigger if exists proteger on public.transferencias;
create trigger proteger before insert or update or delete on public.transferencias
  for each row execute function public.proteger_cierre();

drop trigger if exists fijar_autor on public.transferencias;
create trigger fijar_autor before insert or update on public.transferencias
  for each row execute function public.fijar_autor('creado_por');


-- ---------------------------------------------------------------------
--  3. Las dos cajas de una transferencia tienen que ser de la obra
--
--  validar_caja() mira NEW.caja_id, que acá no existe: son dos
--  columnas distintas y las dos hay que verificarlas.
-- ---------------------------------------------------------------------
create or replace function public.validar_transferencia()
returns trigger language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from public.cajas c
                 where c.id = NEW.origen_id and c.obra_id = NEW.obra_id) then
    raise exception 'La caja de origen no pertenece a la obra de la transferencia.'
      using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.cajas c
                 where c.id = NEW.destino_id and c.obra_id = NEW.obra_id) then
    raise exception 'La caja de destino no pertenece a la obra de la transferencia.'
      using errcode = 'check_violation';
  end if;
  return NEW;
end $$;

revoke execute on function public.validar_transferencia() from public, anon;

drop trigger if exists validar_transferencia on public.transferencias;
create trigger validar_transferencia
  before insert or update of origen_id, destino_id, obra_id on public.transferencias
  for each row execute function public.validar_transferencia();


-- ---------------------------------------------------------------------
--  4. Un comprobante fiscal no se paga desde una caja de clase B
--
--  La regla se aplica a lo que se carga de ahora en adelante. Lo que
--  ya está cargado no se toca: se lista en la vista de abajo para
--  revisarlo a mano, porque cada caso puede ser un error de carga o
--  un gasto formal que de verdad se pagó con efectivo de la otra
--  clase, y eso se arregla con una transferencia, no cambiándole la
--  caja al comprobante.
-- ---------------------------------------------------------------------
create or replace function public.validar_clase_comprobante()
returns trigger language plpgsql set search_path = public as $$
declare v_clase text;
begin
  if NEW.caja_id is null or NEW.afecta_caja = false then return NEW; end if;

  select clase into v_clase from public.cajas where id = NEW.caja_id;

  if NEW.tipo like 'Factura%' and v_clase = 'B' then
    raise exception 'Un % se paga desde una caja de clase A o del banco. '
                    'Si el pago salió de una caja B, cargalo en la caja A '
                    'y registrá la transferencia que lo cubre.', NEW.tipo
      using errcode = 'check_violation';
  end if;

  return NEW;
end $$;

revoke execute on function public.validar_clase_comprobante() from public, anon;

drop trigger if exists validar_clase on public.comprobantes;
create trigger validar_clase
  before insert or update of caja_id, tipo on public.comprobantes
  for each row execute function public.validar_clase_comprobante();


-- ---------------------------------------------------------------------
--  5. Qué hay para revisar
-- ---------------------------------------------------------------------
create or replace view public.revisar_cajas
with (security_invoker = true) as
  select 'caja sin clasificar'::text as motivo,
         c.obra_id,
         c.id   as referencia,
         c.nombre as detalle,
         null::date as fecha,
         0::numeric as usd
    from public.cajas c
   where c.activa and c.clase is null
  union all
  select 'comprobante fiscal en caja de clase B'::text,
         g.obra_id,
         g.id,
         g.tipo || ' · ' || g.proveedor,
         g.fecha,
         g.usd
    from public.comprobantes g
    join public.cajas c on c.id = g.caja_id
   where g.tipo like 'Factura%' and c.clase = 'B' and g.afecta_caja;

revoke all on public.revisar_cajas from anon;
grant select on public.revisar_cajas to authenticated;

comment on view public.revisar_cajas is
  'Lo que quedó inconsistente después de separar las cajas por clase: '
  'cajas sin clasificar y comprobantes fiscales pagados desde una caja B.';


-- ---------------------------------------------------------------------
--  Control
-- ---------------------------------------------------------------------
select 'columna cajas.clase' as objeto,
       (select count(*) from information_schema.columns
        where table_name = 'cajas' and column_name = 'clase')::text as ok
union all
select 'tabla transferencias',
       (select count(*) from information_schema.tables
        where table_name = 'transferencias')::text
union all
select 'politicas de transferencias',
       (select count(*) from pg_policies
        where tablename = 'transferencias')::text
union all
select 'cajas sin clasificar',
       (select count(*) from public.cajas where activa and clase is null)::text;
