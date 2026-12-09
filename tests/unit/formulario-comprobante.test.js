import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { cargarApp, datosVacios } from './cargar-app.js';

let app;
beforeAll(() => { app = cargarApp(); });

function datos(){
  const D = datosVacios();
  D.obras = [{ id:'o1', nombre:'Obra' }];
  D.cajas = [{ id:'cA', obra_id:'o1', nombre:'Caja A', clase:'A' },
             { id:'cBco', obra_id:'o1', nombre:'Banco', clase:'A' },
             { id:'cB', obra_id:'o1', nombre:'Caja B', clase:'B' }];
  D.rubros = [{ id:'r1', nombre:'Estructura', grupo:'Obra gruesa', base_honorarios:true },
              { id:'r2', nombre:'Mampostería', grupo:'Obra gruesa', base_honorarios:true }];
  return D;
}
beforeEach(() => { app.fijarDatos(datos()); app.fijarPerfil({ id:'p1', rol:'admin' }); app.fijarObra('o1'); });

describe('formulario de comprobante', () => {
  it('abre con una sola línea y la caja filtrada por el tipo', () => {
    app.formGasto();
    expect(document.querySelectorAll('#lineas tr').length).toBe(1);
    expect(document.getElementById('rub')).toBeTruthy();          // la primera sigue siendo #rub
    // Factura A: quedan la caja A y el banco, nunca la de clase B.
    // El orden lo pone cajasDe(), que agrupa por tipo de caja.
    const cajas = [...document.querySelectorAll('#cj option')].map(o => o.textContent);
    expect(cajas.sort()).toEqual(['Banco', 'Caja A']);
  });

  it('al cambiar a Sin comprobante solo quedan las cajas B', () => {
    app.formGasto();
    const tipo = document.getElementById('tipo');
    tipo.value = 'Sin comprobante';
    app.cajasSegunTipo();
    expect([...document.querySelectorAll('#cj option')].map(o => o.textContent)).toEqual(['Caja B']);
  });

  it('divide en dos líneas y reparte el IVA proporcional', () => {
    app.formGasto();
    document.getElementById('imp').value = '1000';
    document.getElementById('iva').value = '168';
    app.agregarLinea();
    expect(document.querySelectorAll('#lineas tr').length).toBe(2);

    const imps = document.querySelectorAll('#lineas input[data-campo=importe]');
    imps[0].value = '600'; app.tocarLinea(imps[0]);
    imps[1].value = '400'; app.tocarLinea(imps[1]);

    expect(app.restoLineas()).toBeCloseTo(0, 2);
    expect(app.ivaDeCadaLinea()).toEqual([100.8, 67.2]);          // 168 repartido 60/40
  });

  it('el reparto del IVA cierra exacto aunque el redondeo no dé', () => {
    app.formGasto();
    document.getElementById('imp').value = '100';
    document.getElementById('iva').value = '21';
    app.agregarLinea();
    const imps = document.querySelectorAll('#lineas input[data-campo=importe]');
    imps[0].value = '33.33'; app.tocarLinea(imps[0]);
    imps[1].value = '66.67'; app.tocarLinea(imps[1]);
    const ivas = app.ivaDeCadaLinea();
    expect(ivas.reduce((s,x)=>s+x, 0)).toBeCloseTo(21, 2);
  });
});
