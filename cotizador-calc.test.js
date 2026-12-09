// node --test cotizador-calc.test.js
const test = require('node:test');
const assert = require('node:assert');
const { calcular, estadoVisible } = require('./cotizador-calc.js');

test('totales: margen global/propio, comodato fuera del inicial, monitoreo y alarma en el mensual', () => {
    const c = calcular({
        margenGlobal: 30,
        items: [
            { tipo: 'INICIAL', descripcion: 'Cámara', cantidad: 4, precioLista: 100, margen: null, esCamara: true },
            { tipo: 'INICIAL', descripcion: 'NVR', cantidad: 1, precioLista: 200, margen: 50 },
            { tipo: 'INICIAL', descripcion: 'Comodato', cantidad: 1, precioLista: 80, margen: null, comodato: true },
            { tipo: 'MENSUAL', descripcion: 'Abono', cantidad: 1, precioLista: 10, margen: 0 }
        ],
        monitoreoLineas: [{ modalidad: '24H', analitica: false, cantidad: 4, precio: 12.5 }],
        alarmaPaneles: 2, alarmaPrecio: 15
    });
    assert.deepStrictEqual(c.inicial, { costo: 600, venta: 820 }); // 4*130 + 300
    assert.strictEqual(c.comodatoCosto, 80);
    assert.strictEqual(c.monitoreoTotal, 50);
    assert.strictEqual(c.alarmaTotal, 30);
    assert.deepStrictEqual(c.mensual, { costo: 10, venta: 90 });
    assert.strictEqual(c.camaras, 4);
});

test('monitoreo viejo de una sola línea sigue contando', () => {
    const c = calcular({ margenGlobal: 0, items: [], monitoreoLineas: [], monitoreoModalidad: '24H', monitoreoCamaras: 3, monitoreoPrecio: '10' });
    assert.strictEqual(c.monitoreoTotal, 30);
});

test('vencida = borrador/enviada pasada la validez', () => {
    const now = new Date('2026-12-09T12:00:00Z').getTime();
    assert.strictEqual(estadoVisible({ estado: 'ENVIADA', emision: '2026-11-01T12:00:00Z', validezDias: 15 }, now), 'VENCIDA');
    assert.strictEqual(estadoVisible({ estado: 'ACEPTADA', emision: '2026-11-01T12:00:00Z', validezDias: 15 }, now), 'ACEPTADA');
    assert.strictEqual(estadoVisible({ estado: 'BORRADOR', emision: '2026-12-01T12:00:00Z', validezDias: 15 }, now), 'BORRADOR');
});
