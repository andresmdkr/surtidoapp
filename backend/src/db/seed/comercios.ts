export interface ZonaSemilla {
  nombre: string;
  /** Días de entrega ISO: 1 = lunes … 7 = domingo. */
  diasEntrega: number[];
}

export const ZONAS: ZonaSemilla[] = [
  { nombre: 'Capital · Centro', diasEntrega: [1, 3, 5] },
  { nombre: 'Rivadavia', diasEntrega: [2, 4] },
  { nombre: 'Rawson', diasEntrega: [1, 4] },
  { nombre: 'Chimbas y Santa Lucía', diasEntrega: [2, 5] },
];

/** Centro aproximado de cada zona (San Juan), para ubicar los comercios de ejemplo en el mapa. */
export const CENTRO_DE_ZONA: Record<string, { latitud: number; longitud: number }> = {
  'Capital · Centro': { latitud: -31.5375, longitud: -68.5364 },
  Rivadavia: { latitud: -31.5372, longitud: -68.5775 },
  Rawson: { latitud: -31.5865, longitud: -68.5335 },
  'Chimbas y Santa Lucía': { latitud: -31.5075, longitud: -68.5195 },
};

/** Depósito de la distribuidora de ejemplo (Av. Ignacio de la Roza 1250 Oeste, aproximado). */
export const DEPOSITO_DE_EJEMPLO = { latitud: -31.5382, longitud: -68.5521 };

/** Ubicación de ejemplo de un comercio: el centro de su zona con un desvío fijo (no usa números al azar: no altera la semilla). */
export function ubicacionDeEjemplo(zona: string, indice: number): { latitud: number; longitud: number } {
  const centro = CENTRO_DE_ZONA[zona] ?? CENTRO_DE_ZONA['Capital · Centro']!;
  const desvio = (sal: number): number => {
    const x = Math.sin((indice + 1) * 12.9898 + sal * 78.233) * 43758.5453;
    return x - Math.floor(x) - 0.5;
  };
  return { latitud: Number((centro.latitud + desvio(1) * 0.016).toFixed(6)), longitud: Number((centro.longitud + desvio(2) * 0.02).toFixed(6)) };
}

export type CondicionIva = 'responsable_inscripto' | 'monotributo' | 'exento' | 'consumidor_final';

export interface ComercioSemilla {
  nombre: string;
  zona: string;
  direccion: string;
  condicionIva: CondicionIva;
  /** null = sin tope; 0 = solo contado. */
  limiteCredito: number | null;
  contacto: string;
  /** Pedidos por semana, aproximadamente. */
  frecuencia: number;
  /** Comercio que se atrasa en los pagos (sirve para mostrar deuda vencida). */
  moroso?: boolean;
}

export const COMERCIOS: ComercioSemilla[] = [
  { nombre: 'Kiosco Don Pepe', zona: 'Capital · Centro', direccion: 'Av. Ignacio de la Roza 480 Este', condicionIva: 'monotributo', limiteCredito: 1500000, contacto: 'José Ferreyra', frecuencia: 1.6 },
  { nombre: 'Kiosco La Esquina', zona: 'Capital · Centro', direccion: 'Mendoza 215 Sur', condicionIva: 'monotributo', limiteCredito: 900000, contacto: 'Marta Olivera', frecuencia: 1.2 },
  { nombre: 'Almacén Los Pinos', zona: 'Capital · Centro', direccion: 'Laprida 1120 Oeste', condicionIva: 'responsable_inscripto', limiteCredito: 3000000, contacto: 'Ricardo Pinto', frecuencia: 1.5 },
  { nombre: 'Kiosco 24 Horas Centro', zona: 'Capital · Centro', direccion: 'Rivadavia 75 Oeste', condicionIva: 'responsable_inscripto', limiteCredito: 2500000, contacto: 'Lucas Videla', frecuencia: 1.6 },
  { nombre: 'Despensa Doña Rosa', zona: 'Capital · Centro', direccion: 'General Paz 640 Este', condicionIva: 'monotributo', limiteCredito: 700000, contacto: 'Rosa Maturano', frecuencia: 0.9 },
  { nombre: 'Kiosco El Gaucho', zona: 'Capital · Centro', direccion: 'Sarmiento 890 Sur', condicionIva: 'monotributo', limiteCredito: 600000, contacto: 'Hugo Tejada', frecuencia: 0.8, moroso: true },
  { nombre: 'Maxikiosco Las Heras', zona: 'Capital · Centro', direccion: 'Av. Libertador 1450 Oeste', condicionIva: 'responsable_inscripto', limiteCredito: 3500000, contacto: 'Facundo Las Heras', frecuencia: 1.6 },
  { nombre: 'Kiosco Tito', zona: 'Capital · Centro', direccion: 'Entre Ríos 330 Sur', condicionIva: 'monotributo', limiteCredito: 0, contacto: 'Tito Cuello', frecuencia: 0.6 },
  { nombre: 'Almacén El Progreso', zona: 'Rivadavia', direccion: 'Av. Rawson 2210', condicionIva: 'responsable_inscripto', limiteCredito: 2800000, contacto: 'Gustavo Ortiz', frecuencia: 1.5 },
  { nombre: 'Kiosco La Plaza', zona: 'Rivadavia', direccion: 'Mitre 560 Oeste', condicionIva: 'monotributo', limiteCredito: 1200000, contacto: 'Silvia Quiroga', frecuencia: 1.2 },
  { nombre: 'Despensa San Cayetano', zona: 'Rivadavia', direccion: 'Calle 5 Nº 1840', condicionIva: 'monotributo', limiteCredito: 800000, contacto: 'Cayetano Moya', frecuencia: 0.9 },
  { nombre: 'Kiosco Los Amigos', zona: 'Rivadavia', direccion: 'Av. Córdoba 1330 Oeste', condicionIva: 'monotributo', limiteCredito: 1000000, contacto: 'Daniel Ruiz', frecuencia: 1.1 },
  { nombre: 'Minimercado El Sol', zona: 'Rivadavia', direccion: 'Av. José Ignacio de la Roza 3120 Oeste', condicionIva: 'responsable_inscripto', limiteCredito: null, contacto: 'Patricia Soria', frecuencia: 1.6 },
  { nombre: 'Kiosco Vale Todo', zona: 'Rivadavia', direccion: 'Libertador 2870 Oeste', condicionIva: 'exento', limiteCredito: 500000, contacto: 'Walter Páez', frecuencia: 0.7, moroso: true },
  { nombre: 'Kiosco Doña Nelly', zona: 'Rivadavia', direccion: 'Pasaje Los Sauces 120', condicionIva: 'consumidor_final', limiteCredito: 0, contacto: 'Nelly Aguilera', frecuencia: 0.6 },
  { nombre: 'Almacén Rawson Centro', zona: 'Rawson', direccion: 'Av. San Martín 1180 Sur', condicionIva: 'responsable_inscripto', limiteCredito: 2200000, contacto: 'Mauricio Bustos', frecuencia: 1.4 },
  { nombre: 'Kiosco El Mirador', zona: 'Rawson', direccion: 'Calle 9 de Julio 760', condicionIva: 'monotributo', limiteCredito: 900000, contacto: 'Andrea Carrizo', frecuencia: 1.0 },
  { nombre: 'Kiosco La Parada', zona: 'Rawson', direccion: 'Av. Benavidez 1520 Oeste', condicionIva: 'monotributo', limiteCredito: 800000, contacto: 'Jorge Sosa', frecuencia: 1.0 },
  { nombre: 'Despensa Los Álamos', zona: 'Rawson', direccion: 'Calle Las Heras 340', condicionIva: 'monotributo', limiteCredito: 1100000, contacto: 'Elena Álamos', frecuencia: 1.1 },
  { nombre: 'Kiosco Express Rawson', zona: 'Rawson', direccion: 'Av. Libertador 3950 Este', condicionIva: 'monotributo', limiteCredito: 700000, contacto: 'Nicolás Gil', frecuencia: 0.8 },
  { nombre: 'Maxikiosco Bella Vista', zona: 'Rawson', direccion: 'Calle Bella Vista 450', condicionIva: 'responsable_inscripto', limiteCredito: 2000000, contacto: 'Carolina Vega', frecuencia: 1.4 },
  { nombre: 'Kiosco El Ñandú', zona: 'Chimbas y Santa Lucía', direccion: 'Av. Benavidez 480 Norte', condicionIva: 'monotributo', limiteCredito: 1000000, contacto: 'Mario Ñanco', frecuencia: 1.2 },
  { nombre: 'Almacén Chimbas', zona: 'Chimbas y Santa Lucía', direccion: 'Calle Mendoza 1320 Norte', condicionIva: 'responsable_inscripto', limiteCredito: 2600000, contacto: 'Liliana Rojas', frecuencia: 1.5 },
  { nombre: 'Kiosco Santa Lucía', zona: 'Chimbas y Santa Lucía', direccion: 'Av. Ignacio de la Roza 2250 Oeste', condicionIva: 'monotributo', limiteCredito: 900000, contacto: 'Pablo Herrera', frecuencia: 1.0 },
  { nombre: 'Despensa La Familia', zona: 'Chimbas y Santa Lucía', direccion: 'Calle Sarmiento 2140 Norte', condicionIva: 'monotributo', limiteCredito: 750000, contacto: 'Graciela Díaz', frecuencia: 0.9 },
  { nombre: 'Kiosco Los Primos', zona: 'Chimbas y Santa Lucía', direccion: 'Calle Urquiza 880 Norte', condicionIva: 'monotributo', limiteCredito: 600000, contacto: 'Emanuel Torres', frecuencia: 0.7, moroso: true },
  { nombre: 'Maxikiosco El Cruce', zona: 'Chimbas y Santa Lucía', direccion: 'Ruta 40 Km 3', condicionIva: 'responsable_inscripto', limiteCredito: 3000000, contacto: 'Sergio Castro', frecuencia: 1.6 },
  { nombre: 'Kiosco Doña Juana', zona: 'Chimbas y Santa Lucía', direccion: 'Calle Alberdi 410 Norte', condicionIva: 'monotributo', limiteCredito: 500000, contacto: 'Juana Salinas', frecuencia: 0.7 },
  { nombre: 'Kiosco Moreno', zona: 'Capital · Centro', direccion: 'Moreno 1010 Sur', condicionIva: 'monotributo', limiteCredito: 1000000, contacto: 'Ariel Moreno', frecuencia: 1.0 },
  { nombre: 'Despensa Mi Barrio', zona: 'Rivadavia', direccion: 'Calle Tucumán 1560 Oeste', condicionIva: 'monotributo', limiteCredito: 850000, contacto: 'Noemí Barrionuevo', frecuencia: 0.9 },
];
