import type { CobroServicio, Cumplimiento, DetalleDistribuidora, Plan, ResumenDistribuidora, ResumenPlataforma, Suscripcion } from '../src/api/plataforma';

export const CUMPLIMIENTO_AL_DIA: Cumplimiento = { cuotas: 3, pagadasATermino: 3, pagadasConDemora: 0, impagas: 0, porcentaje: 100, demoraPromedioDias: 0, importeVencido: '0', diasDeAtrasoMaximo: 0 };
export const CUMPLIMIENTO_EN_MORA: Cumplimiento = { cuotas: 4, pagadasATermino: 2, pagadasConDemora: 1, impagas: 1, porcentaje: 50, demoraPromedioDias: 6, importeVencido: '48000.00', diasDeAtrasoMaximo: 35 };

export const PLANES: Plan[] = [
  { id: 1, nombre: 'Estándar', descripcion: 'Hasta 80 comercios', precioMensual: '48000.00', activo: true, distribuidoras: 2 },
  { id: 2, nombre: 'Básico', descripcion: null, precioMensual: '25000.00', activo: false, distribuidoras: 0 },
];

export function distribuidora(extra: Partial<ResumenDistribuidora> = {}): ResumenDistribuidora {
  return {
    id: 1,
    nombre: 'Distribuidora Marquez',
    cuit: '30-71234567-1',
    estado: 'activa',
    estadoMotivo: null,
    estadoCambiadoEn: null,
    plan: { id: 1, nombre: 'Estándar' },
    precioMensual: '48000.00',
    diaVencimiento: 10,
    servicioDesde: '2026-07-01',
    adminEmail: 'admin@marquez.test',
    comercios: 14,
    pedidosMes: 82,
    ultimoAcceso: '2026-10-05T15:00:00.000Z',
    cumplimiento: CUMPLIMIENTO_AL_DIA,
    ...extra,
  };
}

export const DISTRIBUIDORAS: ResumenDistribuidora[] = [
  distribuidora(),
  distribuidora({ id: 2, nombre: 'Distribuidora Del Sur', cuit: '30-71500000-4', adminEmail: 'carolina@delsur.example.com', comercios: 0, pedidosMes: 0, ultimoAcceso: null, cumplimiento: CUMPLIMIENTO_EN_MORA }),
  distribuidora({ id: 3, nombre: 'Mayorista Norte', estado: 'suspendida', estadoMotivo: 'Falta de pago', plan: null, precioMensual: null }),
];

export function cobro(extra: Partial<CobroServicio> = {}): CobroServicio {
  return {
    id: 10,
    distribuidoraId: 2,
    distribuidora: 'Distribuidora Del Sur',
    periodo: '2026-10',
    concepto: 'Servicio SurtidoAPP · plan Estándar · 10/2026',
    importe: '48000.00',
    emitidoEn: '2026-10-01',
    fechaVencimiento: '2026-10-10',
    estado: 'pendiente',
    diasDeAtraso: 0,
    pagadoEn: null,
    medioPago: null,
    referencia: null,
    anuladoMotivo: null,
    ...extra,
  };
}

export const COBROS: CobroServicio[] = [
  cobro(),
  cobro({ id: 9, periodo: '2026-08', estado: 'vencido', fechaVencimiento: '2026-08-10', diasDeAtraso: 56 }),
  cobro({ id: 8, periodo: '2026-07', estado: 'pagado', fechaVencimiento: '2026-07-10', pagadoEn: '2026-07-08T15:00:00.000Z', medioPago: 'transferencia', referencia: 'Op 5521' }),
];

export function detalle(extra: Partial<DetalleDistribuidora> = {}): DetalleDistribuidora {
  return {
    ...distribuidora({ id: 2, nombre: 'Distribuidora Del Sur', cuit: '30-71500000-4', adminEmail: 'carolina@delsur.example.com', cumplimiento: CUMPLIMIENTO_EN_MORA }),
    razonSocial: 'Del Sur Distribuciones S.R.L.',
    condicionIva: 'responsable_inscripto',
    domicilio: 'Av. San Martín 850, Mendoza',
    puntoVenta: 1,
    ambienteArca: 'homologacion',
    delegacionVerificadaEn: null,
    creadoEn: '2026-07-01T12:00:00.000Z',
    cobros: COBROS,
    ...extra,
  };
}

export const RESUMEN_PLATAFORMA: ResumenPlataforma = {
  distribuidoras: { activas: 2, suspendidas: 1, baja: 0 },
  ingresoMensualRecurrente: '96000.00',
  mes: { periodo: '2026-10', emitido: '96000.00', cobrado: '48000.00', pendiente: '48000.00' },
  vencido: { importe: '48000.00', distribuidoras: 1 },
  enMora: [{ id: 2, nombre: 'Distribuidora Del Sur', importe: '48000.00', diasDeAtraso: 56 }],
};

export const SUSCRIPCION_AL_DIA: Suscripcion = {
  estado: 'activa',
  plan: { id: 1, nombre: 'Estándar' },
  precioMensual: '48000.00',
  diaVencimiento: 10,
  servicioDesde: '2026-07-01',
  cobros: [cobro({ id: 8, periodo: '2026-07', estado: 'pagado', pagadoEn: '2026-07-08T15:00:00.000Z', medioPago: 'transferencia' }), cobro({ id: 10 })],
  pendiente: '48000.00',
  vencido: { importe: '0.00', cuotas: 0, diasDeAtraso: 0 },
  proximoVencimiento: '2026-10-10',
  delegacionVerificadaEn: null,
};

export const SUSCRIPCION_EN_MORA: Suscripcion = {
  ...SUSCRIPCION_AL_DIA,
  cobros: [cobro({ id: 9, periodo: '2026-08', estado: 'vencido', fechaVencimiento: '2026-08-10', diasDeAtraso: 56 }), cobro({ id: 10 })],
  pendiente: '96000.00',
  vencido: { importe: '48000.00', cuotas: 1, diasDeAtraso: 56 },
};
