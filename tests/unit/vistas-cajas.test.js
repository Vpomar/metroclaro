import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { cargarApp, datosVacios } from './cargar-app.js';

let app;
beforeAll(() => { app = cargarApp(); });

function obra({ transferencia = false, sinClasificar = false } = {}){
  const D = datosVacios();
  D.obras = [{ id:'o1', nombre:'Obra' }];
  D.cajas = [{ id:'cA', obra_id:'o1', nombre:'Caja A', clase:'A' },
             { id:'cB', obra_id:'o1', nombre:'Caja B', clase:'B' }];
  if(sinClasificar) D.cajas.push({ id:'cX', obra_id:'o1', nombre:'Vieja', clase:null });
  D.clases = [{ obra_id:'o1', letra:'A', nombre:'Cuota A', coeficiente:1 },
              { obra_id:'o1', letra:'B', nombre:'Cuota B', coeficiente:1 }];
  D.rubros = [{ id:'r1', nombre:'Estructura', grupo:'Obra gruesa', base_honorarios:true }];
  D.aportes = [{ obra_id:'o1', caja_id:'cA', clase:'A', usd:10000, fecha:'2026-01-10' },
               { obra_id:'o1', caja_id:'cB', clase:'B', usd:20000, fecha:'2026-01-10' }];
  D.comprobantes = [{ id:'g1', obra_id:'o1', caja_id:'cA', rubro_id:'r1', usd:14000,
    pago:'pagado', fecha:'2026-02-01', fecha_pago:'2026-02-01', afecta_caja:true,
    computa_honorarios:true, tipo:'Factura A', proveedor:'Corralón' }];
  D.imputaciones = [
    { comprobante_id:'g1', obra_id:'o1', caja_id:'cA', rubro_id:'r1', fecha:'2026-02-01',
      usd:9000, naturaleza:'Materiales', afecta_caja:true, computa_honorarios:true, orden:0 },
    { comprobante_id:'g1', obra_id:'o1', caja_id:'cA', rubro_id:'r1', fecha:'2026-02-01',
      usd:5000, naturaleza:'Mano de obra', afecta_caja:true, computa_honorarios:true, orden:1 }];
  if(transferencia) D.transferencias = [{ id:'t1', obra_id:'o1', origen_id:'cB',
    destino_id:'cA', usd:4000, importe:4000, moneda:'USD', fecha:'2026-03-01',
    motivo:'Cubre la factura' }];
  return D;
}

describe('vista de cajas', () => {
  beforeEach(() => { app.fijarPerfil({ id:'p1', rol:'admin' }); app.fijarObra('o1'); });

  it('dice qué clase financió a la otra y desde cuándo está en rojo', () => {
    app.fijarDatos(obra());
    const html = app.vCajas({ id:'o1', nombre:'Obra' });
    expect(html).toContain('Cuota B financió a Cuota A');
    expect(html).toContain('en rojo desde el');
  });

  it('con la transferencia hecha, deja de faltar', () => {
    app.fijarDatos(obra({ transferencia:true }));
    const html = app.vCajas({ id:'o1', nombre:'Obra' });
    expect(html).toContain('Se saldó con transferencias');
    expect(html).toContain('Transferencias entre cajas');
    expect(html).not.toContain('en rojo desde el');
  });

  it('si hay cajas sin clasificar, eso va primero', () => {
    app.fijarDatos(obra({ sinClasificar:true }));
    const html = app.vCajas({ id:'o1', nombre:'Obra' });
    expect(html).toContain('sin clasificar');
    expect(html).toContain('no entran en el reporte del contador');
  });
});

describe('vista de rubros', () => {
  beforeEach(() => { app.fijarPerfil({ id:'p1', rol:'admin' }); app.fijarObra('o1'); });

  it('abre el rubro en materiales y mano de obra', () => {
    app.fijarDatos(obra());
    const html = app.vRubros({ id:'o1', nombre:'Obra' });
    expect(html).toContain('Ejecutado por rubro y naturaleza');
    expect(html).toContain('Materiales');
    expect(html).toContain('Mano de obra');
  });

  it('con una sola naturaleza no dibuja la tabla, que no diría nada', () => {
    const D = obra();
    D.imputaciones = D.imputaciones.map(i => ({ ...i, naturaleza:'Materiales' }));
    app.fijarDatos(D);
    expect(app.vRubros({ id:'o1', nombre:'Obra' })).not.toContain('rubro y naturaleza');
  });
});

describe('el aviso no inventa financiación', () => {
  beforeEach(() => { app.fijarPerfil({ id:'p1', rol:'admin' }); app.fijarObra('o1'); });

  it('con las dos clases en rojo dice que falta aporte, no que una financió a la otra', () => {
    const D = obra();
    // La caja B también gasta más de lo que recibió
    D.comprobantes.push({ id:'g2', obra_id:'o1', caja_id:'cB', rubro_id:'r1', usd:25000,
      pago:'pagado', fecha:'2026-02-05', fecha_pago:'2026-02-05', afecta_caja:true,
      computa_honorarios:true, tipo:'Recibo', proveedor:'Gremio' });
    app.fijarDatos(D);
    const html = app.vCajas({ id:'o1', nombre:'Obra' });
    expect(html).toContain('La obra lleva gastado');
    expect(html).toContain('refuerzo de aportes');
    expect(html).not.toContain('financió a');
  });
});
