/**
 * Genera el diagrama E/R (Mermaid) leyendo el esquema real de la base ya migrada.
 * Uso: npm run docs:er   →   escribe docs/er.md
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';
import { crearPool } from '../pool.js';

const salida = path.resolve(import.meta.dirname, '../../../../docs/er.md');

interface Columna { tabla: string; nombre: string; tipo: string; esPk: boolean; esFk: boolean }
interface Relacion { hija: string; padre: string; columna: string; opcional: boolean }

const TIPOS: Record<string, string> = {
  int4: 'integer', int8: 'bigint', int2: 'smallint', _int2: 'smallint_array', varchar: 'varchar', bpchar: 'char',
  text: 'text', numeric: 'numeric', timestamptz: 'timestamptz', timestamp: 'timestamp', date: 'date',
  bool: 'boolean', citext: 'citext', jsonb: 'jsonb', inet: 'inet',
};

async function main(): Promise<void> {
  const pool = crearPool(env.DATABASE_URL);
  try {
    const columnas = (
      await pool.query(`
        SELECT c.relname AS tabla, a.attname AS nombre, t.typname AS tipo,
               COALESCE(i.indisprimary, FALSE) AS es_pk,
               EXISTS (SELECT 1 FROM pg_constraint f
                       WHERE f.conrelid = c.oid AND f.contype = 'f' AND a.attnum = ANY (f.conkey)) AS es_fk
        FROM pg_class c
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
        JOIN pg_type t ON t.oid = a.atttypid
        LEFT JOIN pg_index i ON i.indrelid = c.oid AND i.indisprimary AND a.attnum = ANY (i.indkey)
        WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
          AND c.relname NOT IN ('pgmigrations', 'contadores')
        ORDER BY c.relname, a.attnum`)
    ).rows.map((r): Columna => ({ tabla: r.tabla, nombre: r.nombre, tipo: r.tipo, esPk: r.es_pk, esFk: r.es_fk }));

    const relaciones = (
      await pool.query(`
        SELECT hija.relname AS hija, padre.relname AS padre,
               (SELECT array_agg(a.attname::text ORDER BY k.ord)
                  FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord)
                  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS columnas,
               (SELECT bool_and(NOT a.attnotnull)
                  FROM unnest(c.conkey) k(attnum)
                  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
                 WHERE a.attname <> 'distribuidora_id') AS opcional
        FROM pg_constraint c
        JOIN pg_class hija ON hija.oid = c.conrelid
        JOIN pg_class padre ON padre.oid = c.confrelid
        WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
          AND hija.relname NOT IN ('pgmigrations', 'contadores')
        ORDER BY hija.relname, c.conname`)
    ).rows;

    const lista: Relacion[] = [];
    for (const r of relaciones) {
      const columnasFk = (r.columnas as string[]).filter((c) => c !== 'distribuidora_id');
      // Las claves hacia distribuidoras se omiten: todas las tablas de negocio llevan distribuidora_id.
      if (r.padre === 'distribuidoras' && columnasFk.length === 0) continue;
      lista.push({ hija: r.hija, padre: r.padre, columna: columnasFk[0] ?? 'distribuidora_id', opcional: Boolean(r.opcional) });
    }

    const porTabla = new Map<string, Columna[]>();
    for (const c of columnas) porTabla.set(c.tabla, [...(porTabla.get(c.tabla) ?? []), c]);

    const lineas: string[] = ['erDiagram'];
    for (const r of lista) {
      const cardinalidad = r.opcional ? '|o--o{' : '||--o{';
      lineas.push(`  ${r.padre} ${cardinalidad} ${r.hija} : "${r.columna}"`);
    }
    for (const [tabla, cols] of porTabla) {
      lineas.push(`  ${tabla} {`);
      for (const c of cols) {
        const marca = c.esPk ? ' PK' : c.esFk ? ' FK' : '';
        lineas.push(`    ${TIPOS[c.tipo] ?? c.tipo} ${c.nombre}${marca}`);
      }
      lineas.push('  }');
    }

    const contenido = `# Esquema de base de datos (E/R) — SurtidoAPP

> Generado automáticamente desde la base migrada con \`npm run docs:er\`. No se edita a mano:
> si cambia una migración, se vuelve a generar. Para la sección **Diseño del sistema → Esquema completo de base de datos (E/R)**.

**Cómo leerlo.** \`||--o{\` significa "uno a muchos" (un padre, muchos hijos); \`|o--o{\` indica que la relación
es opcional del lado del hijo (la clave foránea admite \`NULL\`). El nombre de la relación es la columna que la
implementa. Para no saturar el diagrama no se dibuja la relación de cada tabla con \`distribuidoras\`: **todas las
tablas de negocio llevan \`distribuidora_id\`** y las claves foráneas son compuestas \`(id, distribuidora_id)\`, de
modo que la propia base impide mezclar datos de dos distribuidoras.

\`\`\`mermaid
${lineas.join('\n')}
\`\`\`

## Tablas por área

| Área | Tablas |
|---|---|
| Organización | \`distribuidoras\`, \`zonas\`, \`comercios\`, \`usuarios\`, \`planes\`, \`cobros_plataforma\` |
| Catálogo y stock | \`categorias\`, \`productos\`, \`imagenes_producto\`, \`etiquetas\`, \`producto_etiquetas\`, \`promociones\`, \`movimientos_stock\` |
| Pedidos | \`pedidos\`, \`detalle_pedido\`, \`pedido_incidencias\`, \`pedido_estados_historial\` |
| Cobranzas y cuenta corriente | \`pagos\`, \`movimientos_cuenta\`, \`pago_aplicaciones\` (y las vistas \`deudas_pendientes\`, \`saldos_comercio\`) |
| Facturación | \`facturas\`, \`factura_iva\`, \`arca_tokens\` |
| Comunicación y seguridad | \`notificaciones\`, \`push_suscripciones\`, \`refresh_tokens\`, \`password_resets\`, \`auditoria\` |
| Soporte | \`contadores\` (numeración de pedidos por distribuidora; no se dibuja) |

## Reglas de integridad destacadas

- **Aislamiento entre distribuidoras** mediante claves foráneas compuestas.
- **Registros históricos de solo escritura** (triggers): \`movimientos_stock\`, \`movimientos_cuenta\`,
  \`pedido_estados_historial\` y \`auditoria\`. Los errores se corrigen con un registro nuevo, nunca editando.
- **Cuenta corriente como libro mayor:** el saldo es débitos − créditos; el vencimiento y la imputación de
  pagos salen de \`pago_aplicaciones\` y de las vistas.
- **Precios con IVA incluido** en \`productos.precio\`; cada línea de pedido guarda precio, alícuota, neto e IVA
  del momento (\`detalle_pedido\`).
- **Restricciones \`CHECK\`:** stock no negativo, reserva ≤ stock, signo de cada movimiento de stock, coherencia
  de importes (\`total = neto + IVA\`), estados válidos, factura emitida con CAE y número.
`;
    await writeFile(salida, contenido, 'utf8');
    console.log(`Diagrama E/R generado en ${salida} (${porTabla.size} tablas, ${lista.length} relaciones)`);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
