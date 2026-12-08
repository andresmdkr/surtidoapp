// Carga datos de demostración en el panel del dueño de SurtidoAPP, a través de la API: planes, distribuidoras en
// distintas situaciones (al día, con demora, en mora, suspendida y de baja) y sus cuotas.
//
//   node scripts/demo-plataforma.mjs --url https://distribuidora-marquez.onrender.com --email <dueño> --password <contraseña del dueño>
//
// Es seguro repetirlo: lo que ya existe se saltea. Las contraseñas temporales de los administradores nuevos se
// imprimen una sola vez al crearlos. No carga datos de negocio (pedidos, comercios…) de esas distribuidoras.

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i]?.replace(/^--/, ''), process.argv[i + 1]);
const BASE = (args.get('url') ?? 'http://localhost:3001').replace(/\/$/, '');
const EMAIL = args.get('email');
const PASSWORD = args.get('password');
if (!EMAIL || !PASSWORD) {
  console.error('Uso: node scripts/demo-plataforma.mjs --url <dirección> --email <dueño> --password <contraseña del dueño>');
  process.exit(1);
}

let token = null;
async function llamar(ruta, metodo = 'GET', cuerpo) {
  const r = await fetch(`${BASE}/api${ruta}`, { method: metodo, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: cuerpo ? JSON.stringify(cuerpo) : undefined, signal: AbortSignal.timeout(60_000) });
  return { estado: r.status, datos: await r.json().catch(() => null) };
}
const login = await llamar('/auth/login', 'POST', { email: EMAIL, password: PASSWORD });
if (login.estado !== 200) throw new Error(`No pude ingresar como dueño: ${login.estado} ${login.datos?.error?.mensaje ?? ''}`);
token = login.datos.accessToken;

// CUIT válidos de ejemplo
const PESOS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
let documento = 33_100_000;
function cuitEjemplo() {
  for (;;) {
    const base = `30${String(++documento).padStart(8, '0')}`;
    const suma = [...base].reduce((a, d, i) => a + Number(d) * PESOS[i], 0);
    const dv = 11 - (suma % 11);
    const d = dv === 11 ? 0 : dv;
    if (d !== 10) return `${base.slice(0, 2)}-${base.slice(2)}-${d}`;
  }
}

// ---------------------------------------------------------------- planes
const PLANES = [
  { nombre: 'Básico', descripcion: 'Hasta 20 comercios', precioMensual: '25000', activo: true },
  { nombre: 'Estándar', descripcion: 'Hasta 80 comercios', precioMensual: '48000', activo: true },
  { nombre: 'Premium', descripcion: 'Comercios ilimitados y soporte prioritario', precioMensual: '90000', activo: true },
];
for (const p of PLANES) {
  const r = await llamar('/plataforma/planes', 'POST', p);
  console.log(`Plan ${p.nombre}: ${r.estado === 201 ? 'creado' : r.estado === 409 ? 'ya existía' : `error ${r.estado}`}`);
}
const planes = (await llamar('/plataforma/planes')).datos;
const plan = (n) => planes.find((p) => p.nombre === n)?.id ?? null;

// ---------------------------------------------------------------- distribuidoras
const hoy = new Date();
const mes = (atras) => {
  const d = new Date(hoy.getFullYear(), hoy.getMonth() - atras, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

// `cuotas`: [meses hacia atrás, ¿se paga?]. Los pagos se registran hoy, así que los de meses pasados quedan "con demora".
const CASOS = [
  { nombre: 'Distribuidora Del Sur', razonSocial: 'Del Sur Distribuciones S.R.L.', cuit: '30-71500000-4', domicilio: 'Av. San Martín 850, Mendoza', pv: 1, admin: ['Carolina Benítez', 'carolina@delsur.example.com'], plan: 'Estándar', cuotas: [[0, true]], estado: 'activa' },
  { nombre: 'Cuyo Mayorista', razonSocial: 'Cuyo Mayorista S.A.', domicilio: 'Ruta 7 km 1020, San Luis', pv: 3, admin: ['Marcelo Quiroga', 'marcelo@cuyomayorista.example.com'], plan: 'Premium', cuotas: [[3, true], [2, true], [1, true], [0, true]], estado: 'activa' },
  { nombre: 'Distribuidora La Cordillera', razonSocial: 'La Cordillera Distribuciones S.R.L.', domicilio: 'Mitre 455, San Juan', pv: 2, admin: ['Valeria Ortiz', 'valeria@lacordillera.example.com'], plan: 'Básico', cuotas: [[3, true], [2, true], [1, false], [0, false]], estado: 'activa' },
  { nombre: 'Mayorista Norte', razonSocial: 'Norte Mayorista S.A.', domicilio: 'Belgrano 120, Tucumán', pv: 1, admin: ['Raúl Medina', 'raul@mayoristanorte.example.com'], plan: 'Estándar', cuotas: [[3, true], [2, false], [1, false], [0, false]], estado: 'suspendida', motivo: 'Falta de pago de tres cuotas del servicio' },
  { nombre: 'Distribuidora Patagonia', razonSocial: 'Patagonia Distribuciones S.R.L.', domicilio: 'Av. Argentina 900, Neuquén', pv: 4, admin: ['Julieta Salazar', 'julieta@patagonia.example.com'], plan: 'Básico', cuotas: [[2, true], [1, true]], estado: 'baja', motivo: 'El cliente cerró su operación y pidió la baja' },
];

for (const c of CASOS) {
  const existentes = (await llamar(`/plataforma/distribuidoras?buscar=${encodeURIComponent(c.nombre)}`)).datos ?? [];
  let id = existentes.find((d) => d.nombre === c.nombre)?.id;
  if (id) {
    console.log(`${c.nombre}: ya existía, se saltea`);
    continue;
  }
  const r = await llamar('/plataforma/distribuidoras', 'POST', {
    nombre: c.nombre,
    razonSocial: c.razonSocial,
    cuit: c.cuit ?? cuitEjemplo(),
    condicionIva: 'responsable_inscripto',
    domicilio: c.domicilio,
    puntoVenta: c.pv,
    admin: { nombre: c.admin[0], email: c.admin[1] },
    planId: plan(c.plan),
    precioMensual: null,
    diaVencimiento: 10,
  });
  if (r.estado !== 201) {
    console.log(`${c.nombre}: no se pudo crear (${r.estado} ${r.datos?.error?.mensaje ?? ''})`);
    continue;
  }
  id = r.datos.distribuidora.id;
  console.log(`${c.nombre}: creada · admin ${c.admin[1]} · contraseña temporal ${r.datos.admin.passwordTemporal}`);

  for (const [atras, pagar] of c.cuotas) {
    await llamar(`/plataforma/distribuidoras/${id}/cobros`, 'POST', { periodo: mes(atras) }); // la del mes actual ya existe: 409, se ignora
  }
  const cobros = (await llamar(`/plataforma/cobros?distribuidoraId=${id}&limite=50`)).datos.datos;
  for (const [atras, pagar] of c.cuotas) {
    const cobro = cobros.find((x) => x.periodo === mes(atras));
    if (cobro && pagar && cobro.estado !== 'pagado') await llamar(`/plataforma/cobros/${cobro.id}/pagar`, 'POST', { medio: atras % 2 ? 'transferencia' : 'efectivo', referencia: `Pago ${mes(atras)}` });
  }
  if (c.estado !== 'activa') await llamar(`/plataforma/distribuidoras/${id}/estado`, 'POST', { estado: c.estado, motivo: c.motivo });
}

const resumen = (await llamar('/plataforma/resumen')).datos;
console.log('\nResumen del dueño:', JSON.stringify({ distribuidoras: resumen.distribuidoras, ingresoMensual: resumen.ingresoMensualRecurrente, vencido: resumen.vencido }));
