/* =====================================================================
   formularios/comprobante.js
   Formulario de comprobante

   Script clásico: comparte el ámbito global con los demás archivos de
   js/. El orden de carga está en index.html (ver js/README.md).
   ===================================================================== */
/* ---------- comprobante ---------- */
function formGasto(id){
  const o = obra(), cs = cajasDe(o.id);
  const g = id ? D.comprobantes.find(x=>x.id===id) : null, v = g || {};
  if(!cs.length) return alert('Primero agregá una caja a esta obra.');
  modal(g ? 'Editar comprobante' : 'Cargar comprobante', `
    <div class="lector" id="lector" data-id="${g?.id||''}">
      <label for="foto">Comprobante</label>
      <input id="foto" type="file" accept="image/*,application/pdf" capture="environment"
        onchange="leerComprobante(this)">
      <span class="ayuda" id="foto-estado">Sacá la foto o subí el PDF: leo el código QR de la
        factura y el texto, y completo los campos. Revisalos antes de guardar.</span>
    </div>
    <div class="campo"><label for="f">Fecha</label><input id="f" type="date" value="${v.fecha||hoy()}"></div>
    <div class="campo"><label for="prov">Proveedor</label>
      <input id="prov" value="${esc(v.proveedor||'')}" list="prov-conocidos"
        autocomplete="off" onchange="autoProveedor()"
        placeholder="Elegí uno o escribí el nombre nuevo">
      ${listaProveedores('prov-conocidos')}</div>
    <div class="campo"><label for="cuit">CUIT</label>
      <input id="cuit" value="${esc(v.cuit||'')}" placeholder="30-12345678-9"></div>
    <div class="campo"><label for="tipo">Tipo de comprobante</label>
      <select id="tipo" onchange="cajasSegunTipo()">
      ${['Factura A','Factura B','Factura C','Recibo','Remito','Sin comprobante']
        .map(t=>`<option ${t===v.tipo?'selected':''}>${t}</option>`).join('')}</select></div>
    <div class="campo" id="wrap-caja"><label for="cj">Caja</label>
      <select id="cj" data-elegida="${v.caja_id||''}"></select>
      <span class="ayuda" id="ayuda-caja"></span></div>
    <div class="campo"><label for="nro">Número</label>
      <input id="nro" value="${esc(v.numero||'')}" placeholder="0001-00001234"></div>
    <div class="campo"><label for="mon">Moneda</label><select id="mon" onchange="tglCotiz()">
      <option value="ARS" ${v.moneda!=='USD'?'selected':''}>Pesos</option>
      <option value="USD" ${v.moneda==='USD'?'selected':''}>Dólares</option></select></div>
    <div class="campo"><label for="imp">Importe</label>
      <input id="imp" type="number" step="0.01" min="0" value="${v.importe||''}"
        onchange="calcularIva(); avisarResto()"></div>
    <div class="campo ancho" id="wrap-cotiz"><label for="ct">Cotización del día</label>
      <input id="ct" type="number" step="0.01" min="0"
        value="${+v.cotizacion > 1 ? v.cotizacion : cotizacion}" onchange="calcularIva()">
      <span class="ayuda" id="ayuda-cotiz"></span></div>

    <div class="campo" id="wrap-estado"><label for="pago">Estado</label><select id="pago" onchange="tglPago()">
      <option value="pagado" ${v.pago!=='pendiente'?'selected':''}>Pagado</option>
      <option value="pendiente" ${v.pago==='pendiente'?'selected':''}>Pendiente de pago</option></select></div>
    <div class="campo" id="wrap-fpago"><label for="fp">Fecha de pago</label>
      <input id="fp" type="date" value="${v.fecha_pago||hoy()}"></div>
    <div class="campo ancho"><label for="det">Detalle</label>
      <input id="det" value="${esc(v.detalle||'')}" placeholder="12 m³ H21 para platea"></div>
    <div class="campo"><label for="neto">Neto gravado</label>
      <input id="neto" type="number" step="0.01" min="0" value="${+v.neto||''}"
        placeholder="opcional" onchange="calcularIva()"></div>
    <div class="campo"><label for="iva">IVA</label>
      <input id="iva" type="number" step="0.01" min="0" value="${+v.iva||''}"
        placeholder="opcional" onchange="calcularIva()"></div>
    <div class="campo"><label for="perc">Percepciones</label>
      <input id="perc" type="number" step="0.01" min="0" value="${+v.percepciones||''}"
        placeholder="opcional" onchange="calcularIva()"></div>
    <div class="campo"><label>Diferencia</label>
      <p class="ayuda" id="dif-iva" style="padding-top:8px">—</p></div>
    <div class="campo ancho" id="wrap-lineas"><label>Imputación</label>
      <table class="lineas"><tbody id="lineas"></tbody></table>
      <div class="lineas-pie">
        <button type="button" class="btn sec mini" onclick="agregarLinea()">Dividir en otra línea</button>
        <button type="button" class="btn sec mini" id="btn-iva-linea" onclick="tglIvaLinea()">IVA por línea</button>
        <span class="ayuda" id="resto-lineas"></span>
      </div></div>
    <div class="campo ancho"><label for="honor">Computa para honorarios</label>
      <select id="honor">
        <option value="si" ${v.computa_honorarios!==false?'selected':''}>Sí, entra en la base</option>
        <option value="no" ${v.computa_honorarios===false?'selected':''}>No: flete, honorario o similar</option>
      </select>
      <span class="ayuda">Los fletes se pagan sobre materiales que ya computan.
      Incluirlos duplicaría la base de cálculo.</span></div>
    <div class="campo ancho"><label for="afecta">Tratamiento</label>
      <select id="afecta" onchange="tglAfecta()">
        <option value="si" ${v.afecta_caja!==false?'selected':''}>Costo de obra</option>
        <option value="no" ${v.afecta_caja===false?'selected':''}>Solo informativo al contador</option>
      </select>
      <span class="ayuda">Dejalo como está salvo que el comprobante no deba sumar al costo.</span>
      <span class="ayuda" id="nota-info" style="display:none">No suma al costo de la obra,
      no toca caja ni genera deuda. Aparece únicamente en la pestaña Contador.</span></div>`,
    async ()=>{
      const imp = parseFloat(val('imp'));
      if(!val('prov')) return err('Poné el proveedor.');
      if(!imp || imp<=0) return err('El importe tiene que ser mayor a cero.');
      const mon = val('mon'), ct = parseFloat(val('ct'));
      if(!ct || ct<=0) return err('Necesito la cotización del día.');
      if(!val('cj') && val('afecta') === 'si')
        return err('No hay una caja que corresponda a este tipo de comprobante. ' +
                   'Clasificá las cajas de la obra en Cajas.');
      if(lineasForm.some(l => !l.rubro_id)) return err('Falta el rubro en alguna línea.');
      if(lineasForm.length > 1){
        if(lineasForm.some(l => !(+l.importe > 0)))
          return err('Cada línea tiene que tener un importe mayor a cero.');
        const r = restoLineas();
        if(Math.abs(r) > 0.01)
          return err(r > 0 ? `Falta imputar ${montoDelForm(r)}: las líneas tienen que sumar el total.`
                           : `Las líneas se pasan ${montoDelForm(-r)} del total del comprobante.`);
      }
      const dup = comprobanteDuplicado(val('cuit'), val('nro'), g?.id);
      if(dup && !confirm(`Ya está cargado el comprobante ${dup.numero} de ${dup.proveedor} ` +
          `(${fecha(dup.fecha)}${dup.obra ? ', ' + dup.obra : ''}). ¿Cargarlo igual?`)) return;
      const ok = document.getElementById('ok');
      ok.disabled = true;
      const afecta = val('afecta') === 'si';
      const datos = { obra_id:o.id, rubro_id:val('rub'), fecha:val('f'),
        proveedor:val('prov'), cuit:val('cuit'), tipo:val('tipo'), numero:val('nro'),
        detalle:val('det'), moneda:mon, importe:imp, cotizacion: ct,
        afecta_caja: afecta,
        caja_id: afecta ? val('cj') : null,
        computa_honorarios: val('honor') !== 'no',
        neto: parseFloat(val('neto'))||0,
        iva: parseFloat(val('iva'))||0,
        percepciones: parseFloat(val('perc'))||0,
        pago: afecta ? val('pago') : 'pagado',
        fecha_pago: afecta && val('pago')==='pagado' ? val('fp') : null,
        creado_por: perfil.id };
      // Si el archivo no sube, no se guarda: al editar, se perdía el archivo anterior
      if(archivoPendiente){
        const ruta = await subirArchivo('comprobantes', archivoPendiente, o.id);
        if(!ruta){ ok.disabled = false; return err('No se pudo subir el archivo. Probá de nuevo.'); }
        datos.archivo = ruta;
      }
      // El rubro de la cabecera es el de la primera línea: queda para
      // los listados, que muestran un rubro por comprobante.
      datos.rubro_id = lineasForm[0].rubro_id;

      cerrar();
      if(await guardarComprobante(datos, g?.id, lineasForm)) archivoPendiente = null;
    });
  lineasForm = g ? lineasGuardadas(g.id) : [nuevaLinea(v.rubro_id)];
  ivaPorLinea = lineasForm.some(l => +l.iva > 0) && lineasForm.length > 1;
  cajasSegunTipo(); pintarLineas();
  tglCotiz(); tglPago(); tglAfecta(); calcularIva(); archivoPendiente = null;
}

/* ---------- líneas de imputación ----------
   Una factura del corralón puede traer materiales de estructura y mano
   de obra de estructura en el mismo papel. La cabecera guarda lo del
   papel; acá se reparte entre rubros y naturalezas. */
let lineasForm = [];
let ivaPorLinea = false;

const nuevaLinea = (rubroId = null) =>
  ({ rubro_id: rubroId || D.rubros[0]?.id, naturaleza: '', importe: null, iva: null });

const lineasGuardadas = compId => {
  const ls = D.imputaciones.filter(i => i.comprobante_id === compId)
    .sort((a,b) => (a.orden||0) - (b.orden||0))
    .map(i => ({ rubro_id:i.rubro_id, naturaleza:i.naturaleza||'',
                 importe:+i.importe, iva:+i.iva || null }));
  return ls.length ? ls : [nuevaLinea()];
};

function pintarLineas(){
  const cuerpo = document.getElementById('lineas');
  if(!cuerpo) return;
  const una = lineasForm.length === 1;
  cuerpo.innerHTML = lineasForm.map((l, i) => `
    <tr>
      <td><select ${i === 0 ? 'id="rub"' : ''} data-i="${i}" data-campo="rubro_id"
            onchange="tocarLinea(this)">${opciones(D.rubros, l.rubro_id)}</select></td>
      <td><select data-i="${i}" data-campo="naturaleza" onchange="tocarLinea(this)">
            <option value="">Sin clasificar</option>
            ${NATURALEZAS.map(n => `<option ${n === l.naturaleza ? 'selected' : ''}>${n}</option>`).join('')}
          </select></td>
      <td><input type="number" step="0.01" min="0" data-i="${i}" data-campo="importe"
            value="${l.importe ?? ''}" onchange="tocarLinea(this)"
            ${una ? 'readonly title="Con una sola línea va el total del comprobante"' : ''}></td>
      ${ivaPorLinea ? `<td><input type="number" step="0.01" min="0" data-i="${i}"
            data-campo="iva" value="${l.iva ?? ''}" placeholder="IVA"
            onchange="tocarLinea(this)"></td>` : ''}
      <td>${una ? '' : `<button type="button" class="btn sec mini"
            data-i="${i}" onclick="quitarLinea(this)" title="Quitar">×</button>`}</td>
    </tr>`).join('');
  document.getElementById('btn-iva-linea').textContent =
    ivaPorLinea ? 'IVA proporcional' : 'IVA por línea';
  avisarResto();
}

function tocarLinea(el){
  const l = lineasForm[+el.dataset.i], c = el.dataset.campo;
  l[c] = (c === 'importe' || c === 'iva') ? (parseFloat(el.value) || null) : el.value;
  avisarResto();
}

function agregarLinea(){
  // La primera línea deja de llevar el total entero: se le resta lo que
  // se lleva la nueva, que arranca vacía para que el resto quede a la vista.
  const total = parseFloat(val('imp')) || 0;
  if(lineasForm.length === 1) lineasForm[0].importe = total;
  lineasForm.push(nuevaLinea(lineasForm[lineasForm.length - 1].rubro_id));
  pintarLineas();
}

function quitarLinea(btn){
  lineasForm.splice(+btn.dataset.i, 1);
  if(lineasForm.length === 1) lineasForm[0].importe = null;   // vuelve a tomar el total
  pintarLineas();
}

function tglIvaLinea(){ ivaPorLinea = !ivaPorLinea; pintarLineas(); }

/* Lo que falta imputar. Con una sola línea no falta nada nunca: se
   lleva el total del comprobante. */
function restoLineas(){
  const total = parseFloat(val('imp')) || 0;
  if(lineasForm.length === 1) return 0;
  return total - lineasForm.reduce((s,l) => s + (+l.importe || 0), 0);
}

/* Los importes del comprobante están en su moneda, no siempre en
   dólares: numeroAR() lee números, no los escribe. */
const montoDelForm = v => val('mon') === 'USD' ? fmtUsd2(v) : fmtArs(v);

function avisarResto(){
  const p = document.getElementById('resto-lineas');
  if(!p) return;
  const r = restoLineas(), total = parseFloat(val('imp')) || 0;
  if(lineasForm.length === 1){ p.textContent = 'Una sola línea: se lleva el total.'; p.className = 'ayuda'; }
  else if(Math.abs(r) < 0.01){ p.textContent = `Imputado ${montoDelForm(total)}, completo.`; p.className = 'ayuda'; }
  else if(r > 0){ p.textContent = `Falta imputar ${montoDelForm(r)}.`; p.className = 'ayuda alerta'; }
  else { p.textContent = `Te pasaste ${montoDelForm(-r)} del total.`; p.className = 'ayuda alerta'; }
}

/* El IVA que va a cada línea: el que se cargó a mano, o el de la
   cabecera repartido en proporción al importe. Dos alícuotas pueden
   convivir en una misma factura (materiales 21%, mano de obra 10,5%). */
function ivaDeCadaLinea(){
  const totalIva = parseFloat(val('iva')) || 0;
  const suma = lineasForm.reduce((s,l) => s + (+l.importe || 0), 0);
  if(ivaPorLinea) return lineasForm.map(l => +l.iva || 0);
  if(!totalIva || !suma) return lineasForm.map(() => 0);
  const partes = lineasForm.map(l => Math.round((+l.importe || 0) / suma * totalIva * 100) / 100);
  // El redondeo se acumula en la última, para que la suma dé exacta
  const dif = Math.round((totalIva - partes.reduce((s,x)=>s+x, 0)) * 100) / 100;
  partes[partes.length - 1] += dif;
  return partes;
}

/* ---------- la caja depende del tipo de comprobante ----------
   Lo que va al contador se paga desde una caja de clase A o del banco;
   lo que no tiene comprobante fiscal, desde una de clase B. No es una
   advertencia: la opción no aparece, y la base valida lo mismo. */
function cajasSegunTipo(){
  const sel = document.getElementById('cj');
  if(!sel) return;
  const fiscal = tipoFiscal(val('tipo'));
  const todas  = cajasDe(obra().id);
  const sirven = todas.filter(c => fiscal ? c.clase !== 'B' : c.clase !== 'A');
  const elegida = sel.value || sel.dataset.elegida;

  sel.innerHTML = opciones(sirven, sirven.some(c => c.id === elegida) ? elegida : sirven[0]?.id);

  const ayuda = document.getElementById('ayuda-caja');
  const afuera = todas.length - sirven.length;
  ayuda.textContent = !sirven.length
    ? (fiscal ? 'No hay ninguna caja de clase A ni banco en esta obra.'
              : 'No hay ninguna caja de clase B en esta obra.')
    : fiscal
      ? `Va al contador: se paga desde una caja de clase A o del banco.${
          afuera ? ' Las de clase B quedan afuera.' : ''}`
      : `Sin comprobante fiscal: se paga desde una caja de clase B.${
          afuera ? ' Las de clase A quedan afuera.' : ''}`;
  ayuda.className = sirven.length ? 'ayuda' : 'ayuda alerta';
}

/* Guarda la cabecera y la imputación en un solo paso. La imputación va
   por función de base porque reemplazar las líneas necesita borrar, y
   el rol de carga no borra nunca. */
async function guardarComprobante(datos, id, lineas){
  const q = id ? sb.from('comprobantes').update(datos).eq('id', id)
               : sb.from('comprobantes').insert(datos);
  const { data, error } = await q.select('id');
  if(error){ aviso('No se pudo guardar: ' + error.message, true); return false; }
  if(!data?.length){ aviso(SIN_EFECTO, true); return false; }

  const ivas = ivaDeCadaLinea();
  const total = +datos.importe;
  const carga = lineas.map((l, i) => ({
    rubro_id: l.rubro_id,
    naturaleza: l.naturaleza || '',
    importe: lineas.length === 1 ? total : (+l.importe || 0),
    iva: ivas[i] || 0,
    detalle: ''
  }));

  const { error: e2 } = await sb.rpc('imputar_comprobante',
    { p_comprobante: data[0].id, p_lineas: carga });

  if(e2){
    aviso('El comprobante se guardó, pero la imputación no: ' + e2.message, true);
    await cargarDatos();
    return false;
  }
  aviso('Guardado');
  await cargarDatos();
  return true;
}

function marcarPagado(id){
  const g = D.comprobantes.find(x=>x.id===id);
  modal('Registrar el pago', `
    <div class="campo ancho"><label for="fp">Fecha de pago</label>
      <input id="fp" type="date" value="${hoy()}">
      <span class="ayuda">${esc(g.proveedor)} · ${fmtUsd2(g.usd)}. Recién ahora sale de la caja.</span></div>`,
    async ()=>{ const f = val('fp'); cerrar();
      await guardar('comprobantes', { pago:'pagado', fecha_pago:f }, id); });
}

