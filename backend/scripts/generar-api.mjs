// Genera docs/api.md: referencia de todos los endpoints (método, ruta, permiso requerido) leyendo el código real.
//   npm run docs:api
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modulos = path.join(raiz, 'src/modulos');
const app = readFileSync(path.join(raiz, 'src/app.ts'), 'utf8');

// 1. Dónde se monta cada función de rutas: app.use('/api/pedidos', crearRutasPedidos(...))
const montajes = new Map();
for (const m of app.matchAll(/app\.use\('(\/api\/[\w-]+)',\s*(crearRutas\w+)\(/g)) montajes.set(m[2], m[1]);

const TITULOS = {
  '/api/auth': 'Autenticación', '/api/usuarios': 'Usuarios', '/api/categorias': 'Categorías', '/api/productos': 'Productos', '/api/catalogo': 'Catálogo (comercio)',
  '/api/stock': 'Stock', '/api/comercios': 'Comercios', '/api/zonas': 'Zonas de reparto', '/api/pedidos': 'Pedidos', '/api/cobranzas': 'Cobranzas',
  '/api/pagos': 'Pagos', '/api/mi-cuenta': 'Mi cuenta (comercio)', '/api/facturacion': 'Facturación (configuración y estado)', '/api/facturas': 'Facturas',
  '/api/reportes': 'Reportes', '/api/notificaciones': 'Notificaciones y push', '/api/mi-comercio': 'Mi comercio (datos del kiosco)',
  '/api/suscripcion': 'Suscripción al servicio (distribuidora)', '/api/plataforma': 'Plataforma (dueño de SurtidoAPP)',
};

const filas = [];
for (const carpeta of readdirSync(modulos)) {
  for (const archivo of readdirSync(path.join(modulos, carpeta)).filter((f) => f.endsWith('.rutas.ts'))) {
    const fuente = readFileSync(path.join(modulos, carpeta, archivo), 'utf8');
    // Permisos guardados en constantes (const ver = requiereAlgunPermiso('a', 'b'))
    const constantes = new Map();
    for (const c of fuente.matchAll(/const (\w+) = (requiere(?:Algun)?Permiso)\(([^)]*)\)/g)) constantes.set(c[1], c[3].replace(/'/g, '').replace(/\s+/g, ' ').trim());
    // Cada función crearRutasX(...) { ... } es una unidad con su propio montaje
    const trozos = fuente.split(/export function (crearRutas\w+)\(/).slice(1);
    for (let i = 0; i < trozos.length; i += 2) {
      const base = montajes.get(trozos[i]);
      if (!base) continue;
      const cuerpo = trozos[i + 1];
      const permisoGlobal = cuerpo.match(/router\.use\([^)]*requiere(?:Algun)?Permiso\(([^)]*)\)/);
      for (const r of cuerpo.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']*)'\s*,\s*([^\n]*)/g)) {
        const [, metodo, ruta, resto] = r;
        let permiso = '';
        const directo = resto.match(/^requiere(?:Algun)?Permiso\(([^)]*)\)/);
        if (directo) permiso = directo[1].replace(/'/g, '').replace(/\s+/g, ' ').trim();
        else {
          const nombre = resto.match(/^(\w+),/)?.[1];
          if (nombre && constantes.has(nombre)) permiso = constantes.get(nombre);
          else if (nombre && /^(verTodas|ver)$/.test(nombre)) permiso = '';
        }
        if (!permiso && permisoGlobal) permiso = permisoGlobal[1].replace(/'/g, '').replace(/\s+/g, ' ').trim();
        filas.push({ base, metodo: metodo.toUpperCase(), ruta: (base + (ruta === '/' ? '' : ruta)).replace(/:(\w+)/g, '{$1}'), permiso: permiso || (base === '/api/auth' ? '(según el endpoint)' : 'sesión iniciada') });
      }
    }
  }
}
// El resto de las rutas montadas directamente en app.ts
for (const m of app.matchAll(/app\.(get|post)\('(\/[\w/.-]+)'([^\n]*)/g)) {
  const permiso = m[2] === '/salud' ? 'pública' : (/requierePermiso\('([^']+)'\)/.exec(m[3])?.[1] ?? 'sesión iniciada');
  filas.push({ base: m[2], metodo: m[1].toUpperCase(), ruta: m[2], permiso });
}

const grupos = new Map();
for (const f of filas) {
  const clave = f.ruta === '/salud' ? 'Estado del servicio' : (TITULOS[f.base] ?? f.base);
  grupos.set(clave, [...(grupos.get(clave) ?? []), f]);
}

let md = `# Referencia de la API REST

> Generada automáticamente desde el código (\`npm run docs:api\`): no editar a mano. Todas las rutas responden JSON con el formato de error \`{ "error": { "codigo", "mensaje", "detalles?" } }\`, salvo las descargas (PDF y CSV). Las rutas protegidas piden \`Authorization: Bearer <token>\`; el permiso indicado es el que necesita el usuario (ver la matriz de permisos en \`seguridad.md\`). Un recurso de otra distribuidora responde 404.

Base: \`/api\`. Total de endpoints: **${filas.length}**.

`;
for (const [titulo, lista] of [...grupos].sort((a, b) => a[0].localeCompare(b[0], 'es'))) {
  md += `## ${titulo}\n\n| Método | Ruta | Permiso |\n|---|---|---|\n`;
  for (const f of lista) md += `| ${f.metodo} | \`${f.ruta}\` | ${f.permiso.replace(/,/g, ' ·') } |\n`;
  md += '\n';
}
const destino = path.resolve(raiz, '../docs/api.md');
writeFileSync(destino, md);
console.log(`Referencia generada: ${filas.length} endpoints → ${path.relative(path.resolve(raiz, '..'), destino)}`);
