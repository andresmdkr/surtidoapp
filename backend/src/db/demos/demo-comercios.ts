/**
 * Comercios de la demostración: TODOS los datos son ficticios (nombres, direcciones, ubicaciones, personas de contacto,
 * teléfonos «264 000-01xx», razones sociales, CUIT, límites, ventas y deudas). Cualquier parecido con un negocio real es
 * casualidad.
 */
export type TipoDeLocal = 'kiosco' | 'almacen' | 'autoservicio';
/** `inactivo`: pagaba al día pero hace semanas que dejó de pedir (para mostrar «comercios que dejaron de pedir»). */
export type PerfilDePago = 'al_dia' | 'debe_en_plazo' | 'vencido' | 'inactivo';
export type CondicionIvaDemo = 'responsable_inscripto' | 'monotributo' | 'consumidor_final';

export interface LocalDeLaDemo {
  /** Identificador interno estable (lo usan los pedidos de ejemplo); no se muestra. */
  clave: string;
  zona: string;
  nombre: string;
  direccion: string;
  lat: number;
  lng: number;
  tipo: TipoDeLocal;
  contacto: string;
  razon: string;
  iva: CondicionIvaDemo;
  telefono: string;
  limite: number;
  perfil: PerfilDePago;
}

export const LOCALES_DE_LA_DEMO: LocalDeLaDemo[] = [
  // Capital
  { clave: 'el-faro', zona: 'Capital', nombre: 'Kiosco El Faro', direccion: 'Los Jazmines 120, Capital', lat: -31.53090, lng: -68.52530, tipo: 'kiosco', contacto: 'Marcelo Aguilera', razon: 'Marcelo Aguilera', iva: 'consumidor_final', telefono: '264 000-0101', limite: 800000, perfil: 'inactivo' },
  { clave: 'los-alamos', zona: 'Capital', nombre: 'Almacén Los Álamos', direccion: 'Las Acacias 455, Capital', lat: -31.54130, lng: -68.52780, tipo: 'almacen', contacto: 'Raquel Montenegro', razon: 'Montenegro Raquel', iva: 'monotributo', telefono: '264 000-0102', limite: 1200000, perfil: 'al_dia' },
  { clave: 'la-estrella', zona: 'Capital', nombre: 'MiniMarket La Estrella', direccion: 'Los Ceibos 87, Capital', lat: -31.53240, lng: -68.53810, tipo: 'autoservicio', contacto: 'Gabriela Peralta', razon: 'Peralta y Asociados S.R.L.', iva: 'responsable_inscripto', telefono: '264 000-0103', limite: 1500000, perfil: 'vencido' },
  { clave: 'el-sol', zona: 'Capital', nombre: 'Maxi Kiosco El Sol', direccion: 'Las Magnolias 310, Capital', lat: -31.53910, lng: -68.53580, tipo: 'kiosco', contacto: 'Leandro Ferrari', razon: 'Ferrari Leandro', iva: 'monotributo', telefono: '264 000-0104', limite: 600000, perfil: 'debe_en_plazo' },
  // Rivadavia
  { clave: 'la-parada', zona: 'Rivadavia', nombre: 'Maxikiosco La Parada', direccion: 'Los Nogales 640, Rivadavia', lat: -31.52720, lng: -68.58330, tipo: 'kiosco', contacto: 'Sergio Bustos', razon: 'Sergio Bustos', iva: 'consumidor_final', telefono: '264 000-0105', limite: 500000, perfil: 'al_dia' },
  { clave: 'el-ceibo', zona: 'Rivadavia', nombre: 'Almacén El Ceibo', direccion: 'Las Retamas 215, Rivadavia', lat: -31.53760, lng: -68.58580, tipo: 'almacen', contacto: 'Patricia Olivares', razon: 'Olivares Patricia', iva: 'monotributo', telefono: '264 000-0106', limite: 700000, perfil: 'debe_en_plazo' },
  { clave: 'la-colina', zona: 'Rivadavia', nombre: 'Super La Colina', direccion: 'Los Algarrobos 78, Rivadavia', lat: -31.52870, lng: -68.59610, tipo: 'autoservicio', contacto: 'Claudio Moya', razon: 'Moya Alimentos S.R.L.', iva: 'responsable_inscripto', telefono: '264 000-0107', limite: 1000000, perfil: 'al_dia' },
  // Santa Lucía
  { clave: 'el-trebol', zona: 'Santa Lucía', nombre: 'Maxi Kiosco El Trébol', direccion: 'Las Violetas 502, Santa Lucía', lat: -31.53620, lng: -68.48830, tipo: 'kiosco', contacto: 'Natalia Cortez', razon: 'Cortez Natalia', iva: 'consumidor_final', telefono: '264 000-0108', limite: 450000, perfil: 'al_dia' },
  { clave: 'la-higuera', zona: 'Santa Lucía', nombre: 'Almacén La Higuera', direccion: 'Los Sauces 133, Santa Lucía', lat: -31.54660, lng: -68.49080, tipo: 'almacen', contacto: 'Rubén Ledesma', razon: 'Ledesma Rubén', iva: 'monotributo', telefono: '264 000-0109', limite: 1100000, perfil: 'inactivo' },
  { clave: 'las-vinas', zona: 'Santa Lucía', nombre: 'MiniMarket Las Viñas', direccion: 'Las Lilas 960, Santa Lucía', lat: -31.53770, lng: -68.50110, tipo: 'autoservicio', contacto: 'Ariel Zeballos', razon: 'Zeballos Comercial S.A.', iva: 'responsable_inscripto', telefono: '264 000-0110', limite: 900000, perfil: 'debe_en_plazo' },
  { clave: 'dona-elvira', zona: 'Santa Lucía', nombre: 'Maxikiosco Doña Elvira', direccion: 'Los Aromos 41, Santa Lucía', lat: -31.54440, lng: -68.49880, tipo: 'kiosco', contacto: 'Omar Tapia', razon: 'Tapia Omar', iva: 'consumidor_final', telefono: '264 000-0111', limite: 300000, perfil: 'al_dia' },
  // Albardón
  { clave: 'el-parral', zona: 'Albardón', nombre: 'Maxikiosco El Parral', direccion: 'Las Azucenas 275, Albardón', lat: -31.42920, lng: -68.52130, tipo: 'kiosco', contacto: 'Franco Riveros', razon: 'Franco Riveros', iva: 'consumidor_final', telefono: '264 000-0112', limite: 500000, perfil: 'al_dia' },
  { clave: 'la-glorieta', zona: 'Albardón', nombre: 'La Glorieta', direccion: 'Los Cipreses 118, Albardón', lat: -31.43960, lng: -68.52380, tipo: 'almacen', contacto: 'Susana Herrera', razon: 'Herrera Susana', iva: 'monotributo', telefono: '264 000-0113', limite: 700000, perfil: 'al_dia' },
  { clave: 'los-olivos', zona: 'Albardón', nombre: 'Minimarket Los Olivos', direccion: 'Las Orquídeas 733, Albardón', lat: -31.43070, lng: -68.53410, tipo: 'autoservicio', contacto: 'Hernán Godoy', razon: 'Arenales Mercado S.R.L.', iva: 'responsable_inscripto', telefono: '264 000-0114', limite: 1000000, perfil: 'debe_en_plazo' },
  // Rawson
  { clave: 'el-molino', zona: 'Rawson', nombre: 'Despensa El Molino', direccion: 'Los Pinos 390, Rawson', lat: -31.57420, lng: -68.52430, tipo: 'almacen', contacto: 'Alberto Funes', razon: 'Funes Alberto', iva: 'monotributo', telefono: '264 000-0115', limite: 400000, perfil: 'debe_en_plazo' },
  { clave: 'santa-elena', zona: 'Rawson', nombre: 'Autoservicio Santa Elena', direccion: 'Las Camelias 56, Rawson', lat: -31.58460, lng: -68.52680, tipo: 'autoservicio', contacto: 'Lorena Castro', razon: 'Castro Lorena y Cía. S.R.L.', iva: 'responsable_inscripto', telefono: '264 000-0116', limite: 1000000, perfil: 'al_dia' },
  { clave: 'el-puente', zona: 'Rawson', nombre: 'Autoservicio El Puente', direccion: 'Los Tilos 821, Rawson', lat: -31.57570, lng: -68.53710, tipo: 'autoservicio', contacto: 'Daniel Rojas', razon: 'Rojas Daniel', iva: 'monotributo', telefono: '264 000-0117', limite: 800000, perfil: 'al_dia' },
  { clave: 'rm', zona: 'Rawson', nombre: 'Autoservicio RM', direccion: 'Las Dalias 204, Rawson', lat: -31.58240, lng: -68.53480, tipo: 'autoservicio', contacto: 'Mariano Quiroga', razon: 'Quiroga Distribución S.R.L.', iva: 'responsable_inscripto', telefono: '264 000-0118', limite: 900000, perfil: 'inactivo' },
  // Chimbas
  { clave: 'la-cumbre', zona: 'Chimbas', nombre: 'Minisuper La Cumbre', direccion: 'Los Fresnos 467, Chimbas', lat: -31.49420, lng: -68.53430, tipo: 'autoservicio', contacto: 'Silvana Paz', razon: 'Paz Silvana', iva: 'monotributo', telefono: '264 000-0119', limite: 800000, perfil: 'al_dia' },
  { clave: 'nueva-era', zona: 'Chimbas', nombre: 'Despensa Nueva Era', direccion: 'Las Gardenias 92, Chimbas', lat: -31.50460, lng: -68.53680, tipo: 'almacen', contacto: 'Gonzalo Pereyra', razon: 'Pereyra Gonzalo', iva: 'consumidor_final', telefono: '264 000-0120', limite: 350000, perfil: 'vencido' },
  { clave: 'el-obelisco', zona: 'Chimbas', nombre: 'Super El Obelisco', direccion: 'Los Paraísos 615, Chimbas', lat: -31.49570, lng: -68.54710, tipo: 'autoservicio', contacto: 'Mirta Aballay', razon: 'Aballay Supermercados S.A.', iva: 'responsable_inscripto', telefono: '264 000-0121', limite: 1200000, perfil: 'al_dia' },
  // Pocito
  { clave: 'dona-rosa', zona: 'Pocito', nombre: 'Almacén Doña Rosa', direccion: 'Las Petunias 148, Pocito', lat: -31.65070, lng: -68.56930, tipo: 'almacen', contacto: 'Mabel Guzmán', razon: 'Guzmán Mabel', iva: 'monotributo', telefono: '264 000-0122', limite: 600000, perfil: 'al_dia' },
  { clave: 'don-hilario', zona: 'Pocito', nombre: 'Almacén Don Hilario', direccion: 'Los Quebrachos 309, Pocito', lat: -31.66110, lng: -68.57180, tipo: 'almacen', contacto: 'Pascual Ontiveros', razon: 'Ontiveros Pascual', iva: 'consumidor_final', telefono: '264 000-0123', limite: 400000, perfil: 'debe_en_plazo' },
  { clave: 'luna', zona: 'Pocito', nombre: 'Kiosco Luna', direccion: 'Las Hortensias 27, Pocito', lat: -31.65220, lng: -68.58210, tipo: 'kiosco', contacto: 'Jonatan Ferreyra', razon: 'Jonatan Ferreyra', iva: 'consumidor_final', telefono: '264 000-0124', limite: 300000, perfil: 'vencido' },
];
