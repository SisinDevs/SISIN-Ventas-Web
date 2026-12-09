'use strict';
// ponytail: copia de RRHH (SISIN-RRHH-Web/src/pages/cotizador/calc.ts y del
// backend, que arma el PDF con la suya). Si cambia la fórmula allá, cambiarla acá.
(function (root) {
    const r2 = (n) => Math.round(n * 100) / 100;
    const precioVenta = (lista, margen) => r2(lista * (1 + margen / 100));

    // Líneas de monitoreo efectivas: las nuevas o, en cotizaciones viejas, la única línea de los campos sueltos.
    function lineasMonitoreo(c) {
        if (c.monitoreoLineas && c.monitoreoLineas.length) return c.monitoreoLineas;
        if (c.monitoreoModalidad && Number(c.monitoreoCamaras) > 0) {
            return [{ modalidad: c.monitoreoModalidad, analitica: !!c.monitoreoAnalitica, cantidad: Number(c.monitoreoCamaras), precio: Number(c.monitoreoPrecio) || 0 }];
        }
        return [];
    }

    function calcular(c) {
        const margenGlobal = Number(c.margenGlobal) || 0;
        const lineas = (c.items || []).map((it) => {
            const margen = it.margen == null || it.margen === '' ? margenGlobal : Number(it.margen);
            const lista = Number(it.precioLista) || 0, cantidad = Number(it.cantidad) || 0;
            const unit = precioVenta(lista, margen);
            return { ...it, margen, precioUnit: unit, subtotal: r2(unit * cantidad), costo: r2(lista * cantidad) };
        });
        const suma = (tipo) => {
            const ls = lineas.filter((l) => l.tipo === tipo && !l.comodato);
            return { costo: r2(ls.reduce((s, l) => s + l.costo, 0)), venta: r2(ls.reduce((s, l) => s + l.subtotal, 0)) };
        };
        const mon = lineasMonitoreo(c);
        const monitoreoTotal = r2(mon.reduce((s, l) => s + (Number(l.cantidad) || 0) * (Number(l.precio) || 0), 0));
        const monitoreoCamaras = mon.reduce((s, l) => s + (Number(l.cantidad) || 0), 0);
        const alarmaTotal = r2((Number(c.alarmaPaneles) || 0) * (Number(c.alarmaPrecio) || 0));
        const mItems = suma('MENSUAL');
        return {
            lineas, inicial: suma('INICIAL'), monitoreoTotal, monitoreoCamaras, alarmaTotal,
            mensual: { costo: mItems.costo, venta: r2(mItems.venta + monitoreoTotal + alarmaTotal) },
            comodatoCosto: r2(lineas.filter((l) => l.comodato).reduce((s, l) => s + l.costo, 0)),
            camaras: lineas.filter((l) => l.esCamara).reduce((s, l) => s + (Number(l.cantidad) || 0), 0)
        };
    }

    // VENCIDA no se guarda: es BORRADOR/ENVIADA con la validez ya pasada.
    function estadoVisible(c, now = Date.now()) {
        if (c.estado !== 'BORRADOR' && c.estado !== 'ENVIADA') return c.estado;
        return new Date(c.emision).getTime() + c.validezDias * 86400000 < now ? 'VENCIDA' : c.estado;
    }

    const usd = (n) => 'U$S ' + Number(n || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    const api = { precioVenta, lineasMonitoreo, calcular, estadoVisible, usd };
    if (typeof module !== 'undefined') module.exports = api; else root.Cotiz = api;
})(this);
