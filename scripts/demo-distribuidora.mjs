// Carga datos de ejemplo en una distribuidora NUEVA a través de la API de SurtidoAPP (sin acceder a la base).
//
// Primero se crea la distribuidora con su administrador:
//   npm run distribuidora:nueva -- --nombre "Distribuidora Del Sur" --admin-nombre "Carolina Benítez" --admin-email carolina@delsur.example.com ...
// Eso muestra una contraseña temporal. Después, contra la versión local o la publicada:
//   node scripts/demo-distribuidora.mjs --url https://distribuidora-marquez.onrender.com \
//        --email carolina@delsur.example.com --temporal <contraseña temporal> --password-nueva <la que quieras para toda la demo>
//
// Crea zonas, categorías, productos, comercios (con sus usuarios) y pedidos en distintos estados (entregados y
// facturados, cobrados, pendientes, en revisión por falta de stock y por crédito, cancelado). Todo pasa por la API,
// así que se respetan las mismas reglas que en el uso real.

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i]?.replace(/^--/, ''), process.argv[i + 1]);
const BASE = (args.get('url') ?? 'http://localhost:3001').replace(/\/$/, '');
const EMAIL = args.get('email');
const TEMPORAL = args.get('temporal');
const PASSWORD = args.get('password-nueva');
if (!EMAIL || !TEMPORAL || !PASSWORD) {
  console.error('Uso: node scripts/demo-distribuidora.mjs --url <dirección> --email <admin> --temporal <contraseña temporal> --password-nueva <contraseña de la demo>');
  process.exit(1);
}
if (PASSWORD.length < 8 || !/[A-Za-z]/.test(PASSWORD) || !/\d/.test(PASSWORD)) {
  console.error('La contraseña nueva necesita al menos 8 caracteres, con una letra y un número.');
  process.exit(1);
}

// ------------------------------------------------------------------ cliente HTTP mínimo
async function llamar(ruta, { metodo = 'GET', cuerpo, token, cookie } = {}) {
  const cabeceras = { 'Content-Type': 'application/json' };
  if (token) cabeceras.Authorization = `Bearer ${token}`;
  if (cookie) cabeceras.Cookie = cookie;
  const respuesta = await fetch(`${BASE}/api${ruta}`, { method: metodo, headers: cabeceras, body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(90_000) });
  const datos = await respuesta.json().catch(() => null);
  return { estado: respuesta.status, datos, cabeceras: respuesta.headers };
}
function exigir(r, descripcion) {
  if (r.estado >= 400) throw new Error(`${descripcion}: ${r.estado} ${r.datos?.error?.mensaje ?? ''} ${JSON.stringify(r.datos?.error?.detalles ?? '')}`);
  return r.datos;
}
/** Sesión con renovación simple: si el token vence, se vuelve a ingresar. */
function sesion(email, password) {
  let token = null;
  const ingresar = async () => {
    const r = await llamar('/auth/login', { metodo: 'POST', cuerpo: { email, password } });
    token = exigir(r, `Ingreso de ${email}`).accessToken;
  };
  return {
    async pedir(ruta, opciones = {}) {
      if (!token) await ingresar();
      let r = await llamar(ruta, { ...opciones, token });
      if (r.estado === 401) {
        await ingresar();
        r = await llamar(ruta, { ...opciones, token });
      }
      return r;
    },
  };
}

// ------------------------------------------------------------------ CUIT válidos de ejemplo
const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
let documento = 31_450_000;
function cuitEjemplo(prefijo) {
  for (;;) {
    const base = `${prefijo}${String(++documento).padStart(8, '0')}`;
    const suma = [...base].reduce((a, d, i) => a + Number(d) * PESOS[i], 0);
    const dv = 11 - (suma % 11);
    const digito = dv === 11 ? 0 : dv;
    if (digito !== 10) return `${base.slice(0, 2)}-${base.slice(2)}-${digito}`;
  }
}

// ------------------------------------------------------------------ datos de ejemplo
const ZONAS = [
  { nombre: 'Mendoza Capital', diasEntrega: [1, 3, 5] },
  { nombre: 'Godoy Cruz y Luján', diasEntrega: [2, 4] },
  { nombre: 'Maipú', diasEntrega: [2, 5] },
];
const CATEGORIAS = ['Almacén', 'Bebidas', 'Golosinas y snacks', 'Limpieza'];
const PRODUCTOS = [
  // [categoría, código, nombre, precio con IVA, alícuota, stock, mínimo, unidad, unidades por bulto]
  ['Almacén', 'ALM-001', 'Arroz largo fino 1 kg', '1850', 10.5, 220, 40, 'caja', 10],
  ['Almacén', 'ALM-002', 'Fideos tirabuzón 500 g', '1250', 10.5, 260, 40, 'caja', 12],
  ['Almacén', 'ALM-003', 'Aceite de girasol 900 cc', '3400', 21, 140, 30, 'caja', 12],
  ['Almacén', 'ALM-004', 'Yerba mate 1 kg', '4300', 21, 180, 40, 'caja', 10],
  ['Almacén', 'ALM-005', 'Azúcar 1 kg', '1700', 10.5, 200, 40, 'bulto', 10],
  ['Almacén', 'ALM-006', 'Harina 000 1 kg', '1100', 10.5, 240, 40, 'bulto', 10],
  ['Bebidas', 'BEB-001', 'Gaseosa cola 2,25 L', '3100', 21, 120, 30, 'pack', 6],
  ['Bebidas', 'BEB-002', 'Agua mineral 2 L', '1400', 21, 160, 30, 'pack', 6],
  ['Bebidas', 'BEB-003', 'Cerveza lata 473 cc', '1900', 21, 150, 30, 'pack', 12],
  ['Golosinas y snacks', 'GOL-001', 'Alfajor triple', '900', 21, 300, 60, 'display', 24],
  ['Golosinas y snacks', 'GOL-002', 'Papas fritas 100 g', '1500', 21, 15, 20, 'caja', 20], // bajo el mínimo: aparece en las alertas
  ['Golosinas y snacks', 'GOL-003', 'Chicles caja x20', '2200', 21, 3, 10, 'caja', 1], // casi sin stock: sirve para mostrar una revisión
  ['Limpieza', 'LIM-001', 'Lavandina 1 L', '1200', 21, 200, 40, 'pack', 12],
  ['Limpieza', 'LIM-002', 'Detergente 750 cc', '2100', 21, 130, 30, 'pack', 12],
  ['Limpieza', 'LIM-003', 'Papel higiénico x4', '2600', 21, 110, 30, 'bulto', 10],
  ['Limpieza', 'LIM-004', 'Jabón en polvo 800 g', '4800', 21, 90, 20, 'caja', 8],
];
const COMERCIOS = [
  { nombre: 'Kiosco El Paraíso', contacto: 'Julián Torres', iva: 'monotributo', cuit: '20', zona: 0, limite: '600000', slug: 'paraiso' },
  { nombre: 'Almacén La Esquina Sur', contacto: 'Marta Quiroga', iva: 'responsable_inscripto', cuit: '30', zona: 0, limite: '1000000', slug: 'esquina-sur' },
  { nombre: 'Maxikiosco Los Andes', contacto: 'Raúl Ibáñez', iva: 'monotributo', cuit: '20', zona: 1, limite: '400000', slug: 'los-andes' },
  { nombre: 'Despensa Doña Marta', contacto: 'Marta Lucero', iva: 'consumidor_final', cuit: null, zona: 1, limite: '150000', slug: 'dona-marta' },
  { nombre: 'Minimercado Maipú', contacto: 'Sergio Funes', iva: 'responsable_inscripto', cuit: '30', zona: 2, limite: '800000', slug: 'maipu' },
  { nombre: 'Kiosco 24 Horas Centro', contacto: 'Daniela Pérez', iva: 'consumidor_final', cuit: null, zona: 0, limite: '0', slug: '24-horas' }, // solo contado
];

// ------------------------------------------------------------------ ejecución
const paso = (texto) => console.log(`\n▸ ${texto}`);
let contadorClaves = 0;
const clave = (prefijo) => `${prefijo}-${Date.now()}-${++contadorClaves}`;

console.log(`Cargando la demostración en ${BASE} como ${EMAIL}…`);

paso('Primer ingreso del administrador (cambio de la contraseña temporal)');
{
  const login = await llamar('/auth/login', { metodo: 'POST', cuerpo: { email: EMAIL, password: TEMPORAL } });
  const datos = exigir(login, 'Ingreso con la contraseña temporal');
  if (datos.usuario.rol !== 'admin') throw new Error('El usuario indicado no es administrador.');
  if (datos.usuario.debeCambiarPassword) {
    const cookie = (login.cabeceras.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
    exigir(await llamar('/auth/cambiar-password', { metodo: 'POST', token: datos.accessToken, cookie, cuerpo: { passwordActual: TEMPORAL, passwordNueva: PASSWORD } }), 'Cambio de contraseña');
    console.log('  contraseña cambiada');
  } else {
    console.log('  el administrador ya tenía contraseña propia: se usa la indicada en --password-nueva');
  }
}
const admin = sesion(EMAIL, PASSWORD);

paso('Zonas de reparto');
const zonaIds = [];
for (const z of ZONAS) zonaIds.push(exigir(await admin.pedir('/zonas', { metodo: 'POST', cuerpo: z }), `Zona ${z.nombre}`).id);

paso('Categorías y productos');
const categoriaIds = new Map();
for (const nombre of CATEGORIAS) categoriaIds.set(nombre, exigir(await admin.pedir('/categorias', { metodo: 'POST', cuerpo: { nombre } }), `Categoría ${nombre}`).id);
const productos = new Map();
for (const [categoria, codigo, nombre, precio, alicuotaIva, stock, minimo, unidadVenta, unidadesPorBulto] of PRODUCTOS) {
  const p = exigir(await admin.pedir('/productos', { metodo: 'POST', cuerpo: { nombre, codigo, categoriaId: categoriaIds.get(categoria), precio, alicuotaIva, stockInicial: stock, stockMinimo: minimo, unidadVenta, unidadesPorBulto } }), `Producto ${nombre}`);
  productos.set(codigo, p.id);
}
console.log(`  ${productos.size} productos`);

paso('Comercios y sus usuarios');
const comercios = [];
for (const c of COMERCIOS) {
  const cuerpo = { nombre: c.nombre, condicionIva: c.iva, zonaId: zonaIds[c.zona], limiteCredito: c.limite, direccion: `${c.nombre.split(' ').slice(-1)[0]} 123, Mendoza`, contacto: c.contacto, ...(c.cuit ? { cuit: cuitEjemplo(c.cuit) } : {}) };
  const creado = exigir(await admin.pedir('/comercios', { metodo: 'POST', cuerpo }), `Comercio ${c.nombre}`);
  const email = `${c.slug}@delsur.example.com`;
  const usuario = exigir(await admin.pedir('/usuarios', { metodo: 'POST', cuerpo: { nombre: c.contacto, email, rol: 'comercio', comercioId: creado.id } }), `Usuario de ${c.nombre}`);
  // El kiosco entra por primera vez y elige su contraseña (la de la demo).
  const login = await llamar('/auth/login', { metodo: 'POST', cuerpo: { email, password: usuario.passwordTemporal } });
  const sesionNueva = exigir(login, `Ingreso de ${email}`);
  const cookie = (login.cabeceras.getSetCookie?.() ?? []).map((x) => x.split(';')[0]).join('; ');
  exigir(await llamar('/auth/cambiar-password', { metodo: 'POST', token: sesionNueva.accessToken, cookie, cuerpo: { passwordActual: usuario.passwordTemporal, passwordNueva: PASSWORD } }), `Cambio de contraseña de ${email}`);
  comercios.push({ ...c, id: creado.id, email, sesion: sesion(email, PASSWORD) });
}
// Un vendedor y un repartidor, para mostrar todos los roles.
const internos = [];
for (const [nombre, email, rol] of [['Lucas Herrera', 'vendedor@delsur.example.com', 'vendedor'], ['Pablo Sosa', 'repartidor@delsur.example.com', 'repartidor'], ['Marta Gil', 'administrativo@delsur.example.com', 'administrativo'], ['Raúl Peña', 'deposito@delsur.example.com', 'deposito']]) {
  const u = exigir(await admin.pedir('/usuarios', { metodo: 'POST', cuerpo: { nombre, email, rol } }), `Usuario ${rol}`);
  const login = await llamar('/auth/login', { metodo: 'POST', cuerpo: { email, password: u.passwordTemporal } });
  const s = exigir(login, `Ingreso de ${email}`);
  const cookie = (login.cabeceras.getSetCookie?.() ?? []).map((x) => x.split(';')[0]).join('; ');
  exigir(await llamar('/auth/cambiar-password', { metodo: 'POST', token: s.accessToken, cookie, cuerpo: { passwordActual: u.passwordTemporal, passwordNueva: PASSWORD } }), `Cambio de contraseña de ${email}`);
  internos.push({ rol, email });
}
console.log(`  ${comercios.length} comercios, un usuario por rol (vendedor, repartidor, administrativo y depósito)`);

paso('Pedidos en distintos estados');
const pedir = async (comercio, lineas) => {
  const r = await comercio.sesion.pedir('/pedidos', { metodo: 'POST', cuerpo: { lineas: lineas.map(([codigo, cantidad]) => ({ productoId: productos.get(codigo), cantidad })), claveIdempotencia: clave('demo') } });
  return exigir(r, `Pedido de ${comercio.nombre}`);
};
const avanzar = async (pedido, hasta) => {
  const etapas = ['confirmar', 'preparar', 'entregar'];
  for (const etapa of etapas.slice(0, etapas.indexOf(hasta) + 1)) exigir(await admin.pedir(`/pedidos/${pedido.id}/${etapa}`, { metodo: 'POST', cuerpo: {} }), `${etapa} el pedido #${pedido.numero}`);
};
const facturar = async (pedido) => exigir(await admin.pedir(`/pedidos/${pedido.id}/facturar`, { metodo: 'POST', cuerpo: {} }), `Facturar el pedido #${pedido.numero}`);
const cobrar = async (comercio, monto, medio, referencia) => exigir(await admin.pedir('/pagos', { metodo: 'POST', cuerpo: { comercioId: comercio.id, monto, medio, referencia, claveIdempotencia: clave('pago') } }), `Pago de ${comercio.nombre}`);

const [paraiso, esquina, andes, marta, maipu, cuatro] = comercios;
// 1) Entregados, facturados y cobrados (parcial o total)
let p = await pedir(paraiso, [['ALM-001', 5], ['ALM-004', 3], ['BEB-001', 4]]);
await avanzar(p, 'entregar');
await facturar(p);
await cobrar(paraiso, '20000', 'transferencia', 'Transferencia 0001');
p = await pedir(esquina, [['ALM-003', 6], ['LIM-004', 4], ['ALM-005', 8]]);
await avanzar(p, 'entregar');
await facturar(p);
await cobrar(esquina, String(Math.round(Number(p.total))), 'efectivo', 'Recibo 001');
p = await pedir(andes, [['BEB-002', 6], ['BEB-003', 4], ['GOL-001', 5]]);
await avanzar(p, 'entregar');
await facturar(p);
// 2) Entregado y sin facturar (aparece en "Por facturar")
p = await pedir(marta, [['ALM-002', 6], ['LIM-001', 4], ['LIM-002', 3]]);
await avanzar(p, 'entregar');
// 3) Preparado y confirmado (para mostrar el reparto)
p = await pedir(maipu, [['ALM-006', 10], ['LIM-003', 5], ['ALM-001', 4]]);
await avanzar(p, 'preparar');
p = await pedir(paraiso, [['GOL-001', 8], ['BEB-001', 3]]);
await avanzar(p, 'confirmar');
// 4) Pendientes (esperan confirmación)
await pedir(esquina, [['ALM-004', 4], ['ALM-002', 6]]);
await pedir(andes, [['LIM-001', 6], ['LIM-004', 2]]);
// 5) En revisión: sin stock (se pide más de lo que hay) y por crédito (comercio de solo contado)
p = await pedir(maipu, [['GOL-003', 10], ['ALM-005', 3]]);
exigir(await admin.pedir(`/pedidos/${p.id}/confirmar`, { metodo: 'POST', cuerpo: {} }), 'Confirmar (revisión por stock)');
p = await pedir(cuatro, [['GOL-001', 6], ['BEB-002', 4]]);
exigir(await admin.pedir(`/pedidos/${p.id}/confirmar`, { metodo: 'POST', cuerpo: {} }), 'Confirmar (revisión por crédito)');
// 6) Cancelado por el comercio
p = await pedir(marta, [['LIM-002', 2]]);
exigir(await marta.sesion.pedir(`/pedidos/${p.id}/cancelar`, { metodo: 'POST', cuerpo: { motivo: 'Me equivoqué de producto' } }), 'Cancelar pedido');
console.log('  entregados (3 facturados y 1 por facturar), preparado, confirmado, pendientes, 2 en revisión y 1 cancelado');

console.log(`
✔ Listo. Entrá a ${BASE} con:

  Rol              Email                                   Contraseña
  Administrador    ${EMAIL.padEnd(38)}  (la de --password-nueva)
  Vendedor         vendedor@delsur.example.com              (la misma)
  Repartidor       repartidor@delsur.example.com            (la misma)
  Administrativo   administrativo@delsur.example.com        (la misma)
  Depósito         deposito@delsur.example.com              (la misma)
  Comercios        ${comercios.map((c) => c.email).join(', ')}
`);
