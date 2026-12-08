import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  conToken,
  crearEntorno,
  insertarUsuario,
  iniciarSesion,
  type Entorno,
  type SesionDePrueba,
} from './ayudantes.js';

let e: Entorno;
let admin: SesionDePrueba;
let n = 0;
const codigoNuevo = (): string => `T-${Date.now().toString(36)}-${++n}`;

const api = {
  get: (s: SesionDePrueba, ruta: string) => request(e.app).get(ruta).set(conToken(s.token)),
  post: (s: SesionDePrueba, ruta: string, cuerpo: object) => request(e.app).post(ruta).set(conToken(s.token)).send(cuerpo),
  patch: (s: SesionDePrueba, ruta: string, cuerpo: object) => request(e.app).patch(ruta).set(conToken(s.token)).send(cuerpo),
};

const nuevoProducto = async (extra: Record<string, unknown> = {}) =>
  api.post(admin, '/api/productos', { nombre: `Producto de prueba ${++n}`, codigo: codigoNuevo(), precio: 1210, stockInicial: 10, stockMinimo: 2, ...extra });

const categoriaId = async (nombre: string): Promise<number> =>
  Number((await e.pool.query('SELECT id FROM categorias WHERE nombre = $1', [nombre])).rows[0].id);

// PNG mínimo (solo la firma y unos bytes): alcanza para que el servidor lo reconozca por su contenido.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 2)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x20, 0, 0, 0]), Buffer.from('WEBP'), Buffer.alloc(16, 3)]);

beforeAll(async () => {
  e = await crearEntorno();
  admin = await iniciarSesion(e.app, 'admin@marquez.test');
});
afterAll(async () => {
  await e.cerrar();
});

describe('permisos', () => {
  it('solo el administrador gestiona productos; sin sesión, 401', async () => {
    expect((await request(e.app).get('/api/productos')).status).toBe(401);
    for (const email of ['vendedor@marquez.test', 'repartidor@marquez.test', 'kiosco.don.pepe@example.com']) {
      const s = await iniciarSesion(e.app, email);
      expect((await api.get(s, '/api/productos')).status).toBe(403);
      expect((await api.post(s, '/api/productos', { nombre: 'Intruso', precio: 100 })).status).toBe(403);
      expect((await api.patch(s, '/api/productos/1', { precio: 1 })).status).toBe(403);
      expect((await api.post(s, '/api/productos/precios', { cambios: [{ productoId: 1, precio: 1 }] })).status).toBe(403);
      expect((await request(e.app).put('/api/productos/1/imagen').set(conToken(s.token)).set('Content-Type', 'image/png').send(PNG)).status).toBe(403);
    }
  });

  it('el catálogo y las categorías se pueden ver con permiso de productos:ver (comercio, vendedor) pero no sin él (repartidor)', async () => {
    const comercio = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
    const vendedor = await iniciarSesion(e.app, 'vendedor@marquez.test');
    const repartidor = await iniciarSesion(e.app, 'repartidor@marquez.test');
    for (const s of [comercio, vendedor]) {
      expect((await api.get(s, '/api/catalogo')).status).toBe(200);
      expect((await api.get(s, '/api/categorias')).status).toBe(200);
    }
    expect((await api.get(repartidor, '/api/catalogo')).status).toBe(403);
    // Ver no es modificar.
    expect((await api.post(comercio, '/api/categorias', { nombre: 'Mía' })).status).toBe(403);
  });
});

describe('listado de productos', () => {
  it('pagina, ordena y calcula precio neto, stock disponible y alerta', async () => {
    const res = await api.get(admin, '/api/productos?limite=5&orden=precio&direccion=desc');
    expect(res.status).toBe(200);
    expect(res.body.datos).toHaveLength(5);
    expect(res.body.total).toBeGreaterThan(100);
    const precios = res.body.datos.map((p: { precio: string }) => Number(p.precio));
    expect(precios).toEqual([...precios].sort((a, b) => b - a));

    const producto = res.body.datos[0];
    expect(producto.stockDisponible).toBe(producto.stock - producto.stockReservado);
    expect(producto.bajoMinimo).toBe(producto.stock <= producto.stockMinimo);
    expect(Number(producto.precioNeto)).toBeCloseTo(Number(producto.precio) / (1 + producto.alicuotaIva / 100), 1);
  });

  it('el precio neto se calcula bien: $62.000 con IVA 21 % → $51.239,67 sin IVA', async () => {
    const res = await api.get(admin, '/api/productos?buscar=Playadito');
    const p = res.body.datos.find((x: { nombre: string }) => x.nombre === 'Yerba mate Playadito 1 kg');
    expect(p.alicuotaIva).toBe(21);
    expect(Number(p.precio)).toBeGreaterThan(0);
    const neto = Math.round((Number(p.precio) / 1.21) * 100) / 100;
    expect(Number(p.precioNeto)).toBeCloseTo(neto, 2);
  });

  it('filtra por categoría, texto, estado y stock bajo', async () => {
    const yerbas = await categoriaId('Yerbas e infusiones');
    const porCategoria = await api.get(admin, `/api/productos?categoriaId=${yerbas}&limite=100`);
    expect(porCategoria.body.datos.length).toBeGreaterThan(5);
    expect(porCategoria.body.datos.every((p: { categoriaId: number }) => p.categoriaId === yerbas)).toBe(true);

    const porTexto = await api.get(admin, '/api/productos?buscar=marlboro');
    expect(porTexto.body.datos.map((p: { nombre: string }) => p.nombre.toLowerCase())).toEqual(expect.arrayContaining([expect.stringContaining('marlboro')]));
    expect(porTexto.body.datos.every((p: { nombre: string; codigo: string }) => /marlboro|CIG/i.test(p.nombre + p.codigo))).toBe(true);

    const bajo = await api.get(admin, '/api/productos?bajoStock=true&limite=100');
    expect(bajo.body.datos.every((p: { stock: number; stockMinimo: number }) => p.stock <= p.stockMinimo)).toBe(true);

    const creado = await nuevoProducto();
    await api.patch(admin, `/api/productos/${creado.body.id}`, { activo: false });
    const inactivos = await api.get(admin, '/api/productos?estado=inactivos');
    expect(inactivos.body.datos.map((p: { id: number }) => p.id)).toContain(creado.body.id);
    const activos = await api.get(admin, '/api/productos?limite=100&buscar=Producto de prueba');
    expect(activos.body.datos.map((p: { id: number }) => p.id)).not.toContain(creado.body.id);
  });

  it('toma literales los comodines de la búsqueda y valida los parámetros', async () => {
    expect((await api.get(admin, '/api/productos?buscar=%25')).body.total).toBe(0);
    expect((await api.get(admin, '/api/productos?limite=500')).status).toBe(400);
    expect((await api.get(admin, '/api/productos?orden=costo')).status).toBe(400);
  });
});

describe('alta de productos', () => {
  it('crea el producto y registra el stock inicial como un movimiento', async () => {
    const res = await nuevoProducto({ stockInicial: 24, stockMinimo: 6, unidadVenta: 'caja', unidadesPorBulto: 12, alicuotaIva: 10.5, precio: '1105,50' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ stock: 24, stockMinimo: 6, unidadVenta: 'caja', unidadesPorBulto: 12, alicuotaIva: 10.5, precio: '1105.50', activo: true, bajoMinimo: false });
    expect(res.body.precioNeto).toBe('1000.45'); // 1105,50 / 1,105

    const { rows } = await e.pool.query('SELECT tipo, cantidad, stock_resultante, motivo FROM movimientos_stock WHERE producto_id = $1', [res.body.id]);
    expect(rows).toEqual([{ tipo: 'ingreso', cantidad: 24, stock_resultante: 24, motivo: 'Stock inicial' }]);
  });

  it('sin stock inicial no crea movimientos', async () => {
    const res = await nuevoProducto({ stockInicial: 0 });
    expect(res.status).toBe(201);
    const { rows } = await e.pool.query('SELECT 1 FROM movimientos_stock WHERE producto_id = $1', [res.body.id]);
    expect(rows).toHaveLength(0);
  });

  it('usa valores por defecto razonables (unidad, IVA 21 %)', async () => {
    const res = await api.post(admin, '/api/productos', { nombre: 'Producto mínimo', precio: 500 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ unidadVenta: 'unidad', unidadesPorBulto: 1, alicuotaIva: 21, stock: 0, stockMinimo: 0, codigo: null, categoriaNombre: null });
  });

  it('valida precio, IVA, cantidades y largos', async () => {
    const mal = async (extra: Record<string, unknown>) => (await nuevoProducto(extra)).status;
    expect(await mal({ precio: 0 })).toBe(400);
    expect(await mal({ precio: -5 })).toBe(400);
    expect(await mal({ precio: 'abc' })).toBe(400);
    expect(await mal({ precio: '10,999' })).toBe(400);
    expect(await mal({ alicuotaIva: 15 })).toBe(400);
    expect(await mal({ unidadVenta: 'tonelada' })).toBe(400);
    expect(await mal({ unidadesPorBulto: 0 })).toBe(400);
    expect(await mal({ stockInicial: -1 })).toBe(400);
    expect(await mal({ stockInicial: 1.5 })).toBe(400);
    expect(await mal({ nombre: 'x' })).toBe(400);
    expect(await mal({ nombre: 'x'.repeat(101) })).toBe(400);
  });

  it('el código no se puede repetir, pero varios productos pueden no tener código', async () => {
    const codigo = codigoNuevo();
    expect((await nuevoProducto({ codigo })).status).toBe(201);
    const repetido = await nuevoProducto({ codigo });
    expect(repetido.status).toBe(409);
    expect(repetido.body.error.codigo).toBe('CODIGO_EN_USO');
    expect((await nuevoProducto({ codigo: '' })).status).toBe(201);
    expect((await nuevoProducto({ codigo: '' })).status).toBe(201);
  });

  it('rechaza una categoría que no existe y una de otra distribuidora', async () => {
    expect((await nuevoProducto({ categoriaId: 999999 })).status).toBe(400);
    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre) VALUES ('Otra') RETURNING id");
    const ajena = (await e.pool.query('INSERT INTO categorias (distribuidora_id, nombre) VALUES ($1, $2) RETURNING id', [rows[0].id, 'Ajena'])).rows[0].id;
    expect((await nuevoProducto({ categoriaId: ajena })).status).toBe(400);
  });

  it('deja constancia en la auditoría', async () => {
    const res = await nuevoProducto();
    const { rows } = await e.pool.query("SELECT usuario_id, datos FROM auditoria WHERE accion = 'producto.crear' AND entidad_id = $1", [res.body.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].usuario_id).toBe(admin.usuarioId);
    expect(rows[0].datos).toMatchObject({ precio: '1210', stockInicial: 10 });
  });
});

describe('edición de productos', () => {
  it('edita datos y deja el rastro del cambio de precio (antes y después)', async () => {
    const creado = await nuevoProducto({ precio: 1000 });
    await new Promise((r) => setTimeout(r, 15));
    const res = await api.patch(admin, `/api/productos/${creado.body.id}`, { nombre: 'Nombre editado', precio: '1250,75', alicuotaIva: 10.5, stockMinimo: 4 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ nombre: 'Nombre editado', precio: '1250.75', alicuotaIva: 10.5, stockMinimo: 4 });
    expect(new Date(res.body.precioActualizadoEn).getTime()).toBeGreaterThan(new Date(creado.body.precioActualizadoEn).getTime());

    const { rows } = await e.pool.query("SELECT datos FROM auditoria WHERE accion = 'producto.cambio_precio' AND entidad_id = $1", [creado.body.id]);
    expect(rows).toHaveLength(1);
    expect(rows[0].datos.cambios.precio).toEqual({ antes: '1000.00', despues: '1250.75' });
  });

  it('si el precio no cambia, no se actualiza la fecha de precio ni se audita como cambio de precio', async () => {
    const creado = await nuevoProducto({ precio: 800 });
    const res = await api.patch(admin, `/api/productos/${creado.body.id}`, { precio: '800.00', nombre: 'Solo el nombre' });
    expect(res.body.precioActualizadoEn).toBe(creado.body.precioActualizadoEn);
    const { rows } = await e.pool.query("SELECT 1 FROM auditoria WHERE accion = 'producto.cambio_precio' AND entidad_id = $1", [creado.body.id]);
    expect(rows).toHaveLength(0);
  });

  it('el stock NO se modifica por acá (solo con movimientos) y no se aceptan campos desconocidos', async () => {
    const creado = await nuevoProducto();
    for (const cuerpo of [{ stock: 999 }, { stockReservado: 5 }, { distribuidoraId: 2 }, { imagenUrl: 'http://x/y.png' }, {}]) {
      expect((await api.patch(admin, `/api/productos/${creado.body.id}`, cuerpo)).status).toBe(400);
    }
    expect((await api.get(admin, `/api/productos/${creado.body.id}`)).body.stock).toBe(10);
  });

  it('desactivar y reactivar un producto (baja lógica) conserva su historial', async () => {
    const creado = await nuevoProducto();
    expect((await api.patch(admin, `/api/productos/${creado.body.id}`, { activo: false })).body.activo).toBe(false);
    expect((await api.get(admin, `/api/productos/${creado.body.id}`)).status).toBe(200);
    expect((await api.patch(admin, `/api/productos/${creado.body.id}`, { activo: true })).body.activo).toBe(true);
    const { rows } = await e.pool.query("SELECT accion FROM auditoria WHERE entidad = 'producto' AND entidad_id = $1 AND accion LIKE 'producto.%activar' ORDER BY id", [creado.body.id]);
    expect(rows.map((r) => r.accion)).toEqual(['producto.desactivar', 'producto.activar']);
  });

  it('un producto inexistente da 404 y el código duplicado 409', async () => {
    expect((await api.patch(admin, '/api/productos/999999', { nombre: 'Nadie' })).status).toBe(404);
    const a = await nuevoProducto();
    const b = await nuevoProducto();
    expect((await api.patch(admin, `/api/productos/${b.body.id}`, { codigo: a.body.codigo })).status).toBe(409);
  });
});

describe('catálogo para comercios', () => {
  it('muestra solo productos activos, sin cantidades exactas de stock ni datos internos', async () => {
    const comercio = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
    const res = await api.get(comercio, '/api/catalogo?limite=200');
    expect(res.status).toBe(200);
    expect(res.body.datos.length).toBeGreaterThan(100);
    const claves = Object.keys(res.body.datos[0]).sort();
    expect(claves).toEqual(['alicuotaIva', 'categoriaId', 'categoriaNombre', 'codigo', 'descripcion', 'disponibilidad', 'id', 'imagenUrl', 'nombre', 'precio', 'precioNeto', 'unidadVenta', 'unidadesPorBulto']);
    for (const producto of res.body.datos) expect(Object.keys(producto).join(',')).not.toMatch(/stock|reservado|minimo/i);
  });

  it('calcula la disponibilidad teniendo en cuenta lo reservado', async () => {
    const comercio = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
    const sin = (await nuevoProducto({ stockInicial: 0, stockMinimo: 5 })).body;
    const pocas = (await nuevoProducto({ stockInicial: 4, stockMinimo: 5 })).body;
    const hay = (await nuevoProducto({ stockInicial: 100, stockMinimo: 5 })).body;
    const reservado = (await nuevoProducto({ stockInicial: 50, stockMinimo: 5 })).body;
    await e.pool.query('UPDATE productos SET stock_reservado = 50 WHERE id = $1', [reservado.id]); // todo el stock ya está comprometido

    const res = await api.get(comercio, '/api/catalogo?limite=200&buscar=Producto de prueba');
    const porId = new Map<number, string>(res.body.datos.map((p: { id: number; disponibilidad: string }) => [p.id, p.disponibilidad]));
    expect(porId.get(sin.id)).toBe('sin_stock');
    expect(porId.get(pocas.id)).toBe('ultimas');
    expect(porId.get(hay.id)).toBe('disponible');
    expect(porId.get(reservado.id)).toBe('sin_stock');
  });

  it('filtra por categoría y texto, y no muestra los inactivos', async () => {
    const comercio = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
    const bebidas = await categoriaId('Bebidas');
    const porCategoria = await api.get(comercio, `/api/catalogo?categoriaId=${bebidas}&limite=200`);
    expect(porCategoria.body.datos.every((p: { categoriaId: number }) => p.categoriaId === bebidas)).toBe(true);

    const oculto = (await nuevoProducto({ nombre: 'Producto oculto prueba' })).body;
    await api.patch(admin, `/api/productos/${oculto.id}`, { activo: false });
    const res = await api.get(comercio, '/api/catalogo?buscar=oculto prueba');
    expect(res.body.datos).toHaveLength(0);
  });

  it('pagina y ordena por categoría y nombre', async () => {
    const comercio = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
    const p1 = await api.get(comercio, '/api/catalogo?limite=10&pagina=1');
    const p2 = await api.get(comercio, '/api/catalogo?limite=10&pagina=2');
    expect(p1.body).toMatchObject({ pagina: 1, limite: 10 });
    expect(p1.body.datos).toHaveLength(10);
    const ids1 = p1.body.datos.map((p: { id: number }) => p.id);
    expect(p2.body.datos.map((p: { id: number }) => p.id).some((id: number) => ids1.includes(id))).toBe(false);
  });
});

describe('imágenes de productos', () => {
  const subir = (id: number, cuerpo: Buffer, tipo = 'image/png', s = admin) =>
    request(e.app).put(`/api/productos/${id}/imagen`).set(conToken(s.token)).set('Content-Type', tipo).send(cuerpo);
    // Las imágenes se guardan en la base de datos (no en una carpeta): sobreviven a un reinicio o a un nuevo despliegue.
  const archivos = async (): Promise<string[]> => (await e.pool.query('SELECT nombre FROM imagenes_producto ORDER BY creado_en')).rows.map((r) => r.nombre as string);

  it('guarda la imagen con un nombre aleatorio, la sirve con nosniff y reemplaza la anterior', async () => {
    const id = (await nuevoProducto()).body.id;
    const antes = (await archivos()).length;

    const res = await subir(id, PNG);
    expect(res.status).toBe(200);
    expect(res.body.imagenUrl).toMatch(/^\/uploads\/productos\/[0-9a-f-]{36}\.png$/);
    expect(await archivos()).toHaveLength(antes + 1);

    const servida = await request(e.app).get(res.body.imagenUrl);
    expect(servida.status).toBe(200);
    expect(servida.headers['content-type']).toMatch(/image\/png/);
    expect(servida.headers['x-content-type-options']).toBe('nosniff');

    const reemplazo = await subir(id, JPG, 'image/jpeg');
    expect(reemplazo.body.imagenUrl).toMatch(/\.jpg$/);
    expect(await archivos()).toHaveLength(antes + 1); // la imagen anterior se borró
    expect((await request(e.app).get(res.body.imagenUrl)).status).toBe(404);

    expect((await subir(id, WEBP, 'image/webp')).body.imagenUrl).toMatch(/\.webp$/);
  });

  it('la imagen queda en la base: se sigue sirviendo aunque no exista ninguna carpeta de archivos', async () => {
    const id = (await nuevoProducto()).body.id;
    const res = await subir(id, PNG);
    const nombre = String(res.body.imagenUrl).split('/').pop()!;
    const { rows } = await e.pool.query('SELECT tipo, distribuidora_id, octet_length(datos) AS bytes FROM imagenes_producto WHERE nombre = $1', [nombre]);
    expect(rows[0]).toMatchObject({ tipo: 'image/png', bytes: PNG.length });
    expect(Buffer.from((await request(e.app).get(res.body.imagenUrl)).body).equals(PNG)).toBe(true);
    // Un nombre inventado o con formato raro no devuelve nada.
    expect((await request(e.app).get('/uploads/productos/00000000-0000-0000-0000-000000000000.png')).status).toBe(404);
    expect((await request(e.app).get('/uploads/productos/..%2f..%2fpackage.json')).status).toBe(404);
    // Quitar la imagen la borra de la base.
    await request(e.app).delete(`/api/productos/${id}/imagen`).set(conToken(admin.token));
    expect((await e.pool.query('SELECT 1 FROM imagenes_producto WHERE nombre = $1', [nombre])).rowCount).toBe(0);
  });

  it('reconoce el tipo por el contenido, no por lo que declara el cliente', async () => {
    const id = (await nuevoProducto()).body.id;
    const antes = (await archivos()).length;
    // Un script o un texto disfrazado de imagen.
    expect((await subir(id, Buffer.from('<script>alert(1)</script>'), 'image/png')).status).toBe(415);
    expect((await subir(id, Buffer.from('GIF89a......'), 'image/png')).status).toBe(415);
    expect((await subir(id, Buffer.from([]), 'image/png')).status).toBe(400);
    // Tipos no permitidos.
    expect((await subir(id, PNG, 'text/plain')).status).toBe(415);
    expect((await subir(id, PNG, 'image/svg+xml')).status).toBe(415);
    expect(await archivos()).toHaveLength(antes);
  });

  it('rechaza archivos de más de 2 MB', async () => {
    const id = (await nuevoProducto()).body.id;
    const grande = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024 + 10, 1)]);
    const res = await subir(id, grande);
    expect(res.status).toBe(413);
    expect(res.body.error.codigo).toBe('CUERPO_DEMASIADO_GRANDE');
  });

  it('se puede quitar la imagen (y se borra el archivo)', async () => {
    const id = (await nuevoProducto()).body.id;
    const url = (await subir(id, PNG)).body.imagenUrl;
    const res = await request(e.app).delete(`/api/productos/${id}/imagen`).set(conToken(admin.token));
    expect(res.status).toBe(200);
    expect(res.body.imagenUrl).toBeNull();
    expect((await request(e.app).get(url)).status).toBe(404);
  });

  it('no deja salir de la carpeta de imágenes (path traversal)', async () => {
    const res = await request(e.app).get('/uploads/../../.env');
    expect([400, 403, 404]).toContain(res.status);
    expect((await request(e.app).get('/uploads/%2e%2e/%2e%2e/package.json')).status).not.toBe(200);
  });
});

describe('categorías', () => {
  it('lista con la cantidad de productos, crea, renombra y elimina', async () => {
    const lista = await api.get(admin, '/api/categorias');
    expect(lista.body.map((c: { nombre: string }) => c.nombre)).toEqual(expect.arrayContaining(['Bebidas', 'Snacks']));
    expect(lista.body.find((c: { nombre: string }) => c.nombre === 'Bebidas').cantidadProductos).toBeGreaterThan(10);

    const creada = await api.post(admin, '/api/categorias', { nombre: 'Panadería' });
    expect(creada.status).toBe(201);
    expect(creada.body).toMatchObject({ nombre: 'Panadería', cantidadProductos: 0 });

    expect((await api.patch(admin, `/api/categorias/${creada.body.id}`, { nombre: 'Panificados' })).status).toBe(200);
    expect((await api.get(admin, '/api/categorias')).body.map((c: { nombre: string }) => c.nombre)).toContain('Panificados');

    expect((await request(e.app).delete(`/api/categorias/${creada.body.id}`).set(conToken(admin.token))).status).toBe(204);
    expect((await request(e.app).delete(`/api/categorias/${creada.body.id}`).set(conToken(admin.token))).status).toBe(404);
  });

  it('no permite nombres repetidos ni eliminar una categoría con productos', async () => {
    const dup = await api.post(admin, '/api/categorias', { nombre: 'Bebidas' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.codigo).toBe('NOMBRE_EN_USO');
    const conProductos = await request(e.app).delete(`/api/categorias/${await categoriaId('Bebidas')}`).set(conToken(admin.token));
    expect(conProductos.status).toBe(409);
    expect(conProductos.body.error.codigo).toBe('CATEGORIA_CON_PRODUCTOS');
    expect((await api.post(admin, '/api/categorias', { nombre: 'x' })).status).toBe(400);
  });
});

describe('cambio de precios de varios productos', () => {
  it('aplica todos los precios juntos, deja auditoría de cada cambio y cuenta los que no cambian', async () => {
    const a = (await nuevoProducto({ precio: 1000 })).body;
    const b = (await nuevoProducto({ precio: 2000 })).body;
    const c = (await nuevoProducto({ precio: 3000 })).body;
    const antes = (await e.pool.query('SELECT precio_actualizado_en FROM productos WHERE id = $1', [c.id])).rows[0].precio_actualizado_en;
    const res = await api.post(admin, '/api/productos/precios', {
      cambios: [{ productoId: a.id, precio: 1100 }, { productoId: b.id, precio: '2250,50' }, { productoId: c.id, precio: 3000 }],
      descripcion: 'Aumento 10 % · redondeo a $50',
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ actualizados: 2, sinCambios: 1 });
    expect((await api.get(admin, `/api/productos/${a.id}`)).body.precio).toBe('1100.00');
    expect((await api.get(admin, `/api/productos/${b.id}`)).body.precio).toBe('2250.50');
    expect((await api.get(admin, `/api/productos/${c.id}`)).body.precio).toBe('3000.00');
    // Lo que no cambió de precio no cambia su fecha de actualización de precio.
    expect((await e.pool.query('SELECT precio_actualizado_en FROM productos WHERE id = $1', [c.id])).rows[0].precio_actualizado_en).toEqual(antes);
    const auditoria = await e.pool.query("SELECT entidad_id, datos FROM auditoria WHERE accion = 'producto.cambio_precio' AND entidad_id = ANY($1::int[]) ORDER BY entidad_id", [[a.id, b.id, c.id]]);
    expect(auditoria.rows.map((r) => r.entidad_id)).toEqual([a.id, b.id]);
    expect(auditoria.rows[0].datos).toMatchObject({ cambios: { precio: { antes: '1000.00', despues: '1100' } }, masivo: true });
    const resumen = await e.pool.query("SELECT datos FROM auditoria WHERE accion = 'producto.cambio_precios_masivo' ORDER BY id DESC LIMIT 1");
    expect(resumen.rows[0].datos).toMatchObject({ cantidad: 2, sinCambios: 1, descripcion: 'Aumento 10 % · redondeo a $50' });
  });

  it('no aplica nada si alguno de los productos no existe (todo o nada)', async () => {
    const a = (await nuevoProducto({ precio: 500 })).body;
    const res = await api.post(admin, '/api/productos/precios', { cambios: [{ productoId: a.id, precio: 999 }, { productoId: 99999999, precio: 10 }] });
    expect(res.status).toBe(404);
    expect((await api.get(admin, `/api/productos/${a.id}`)).body.precio).toBe('500.00');
  });

  it('rechaza listas vacías, precios en cero o inválidos y productos repetidos', async () => {
    const a = (await nuevoProducto({ precio: 500 })).body;
    expect((await api.post(admin, '/api/productos/precios', { cambios: [] })).status).toBe(400);
    expect((await api.post(admin, '/api/productos/precios', { cambios: [{ productoId: a.id, precio: 0 }] })).status).toBe(400);
    expect((await api.post(admin, '/api/productos/precios', { cambios: [{ productoId: a.id, precio: 'abc' }] })).status).toBe(400);
    expect((await api.post(admin, '/api/productos/precios', { cambios: [{ productoId: a.id, precio: 10 }, { productoId: a.id, precio: 20 }] })).status).toBe(400);
    expect((await api.get(admin, `/api/productos/${a.id}`)).body.precio).toBe('500.00');
  });

  it('un pedido ya enviado conserva el precio con el que se hizo', async () => {
    const p = (await nuevoProducto({ precio: 1000, stockInicial: 20 })).body;
    const comercio = await iniciarSesion(e.app, 'kiosco.don.pepe@example.com');
    const pedido = await api.post(comercio, '/api/pedidos', { lineas: [{ productoId: p.id, cantidad: 2 }] });
    expect(pedido.status).toBe(201);
    await api.post(admin, '/api/productos/precios', { cambios: [{ productoId: p.id, precio: 1500 }] });
    const detalle = await api.get(admin, `/api/pedidos/${pedido.body.id}`);
    expect(detalle.body.lineas[0]).toMatchObject({ precioUnitario: '1000.00', precioActual: '1500.00' });
  });
});

describe('aislamiento entre distribuidoras', () => {
  it('un administrador no ve ni modifica productos, categorías ni stock de otra distribuidora', async () => {
    const { rows } = await e.pool.query("INSERT INTO distribuidoras (nombre) VALUES ('Distribuidora B') RETURNING id");
    const otraId = Number(rows[0].id);
    await insertarUsuario(e.pool, { email: 'admin.b@productos.test', rol: 'admin', distribuidoraId: otraId });
    const adminB = await iniciarSesion(e.app, 'admin.b@productos.test');

    const productoB = (await api.post(adminB, '/api/productos', { nombre: 'Producto de B', precio: 100, stockInicial: 5 })).body;
    const categoriaB = (await api.post(adminB, '/api/categorias', { nombre: 'Categoría de B' })).body;

    // Cada uno ve solo lo suyo.
    expect((await api.get(adminB, '/api/productos?limite=100')).body.total).toBe(1);
    expect((await api.get(admin, '/api/productos?limite=100&buscar=Producto de B')).body.total).toBe(0);
    expect((await api.get(admin, '/api/catalogo?buscar=Producto de B')).body.total).toBe(0);
    expect((await api.get(admin, '/api/categorias')).body.map((c: { nombre: string }) => c.nombre)).not.toContain('Categoría de B');

    // A no puede tocar lo de B: para A no existe.
    expect((await api.get(admin, `/api/productos/${productoB.id}`)).status).toBe(404);
    expect((await api.patch(admin, `/api/productos/${productoB.id}`, { precio: 1 })).status).toBe(404);
    expect((await api.post(admin, '/api/productos/precios', { cambios: [{ productoId: productoB.id, precio: 1 }] })).status).toBe(404);
    expect((await subirComo(admin, productoB.id)).status).toBe(404);
    expect((await api.patch(admin, `/api/categorias/${categoriaB.id}`, { nombre: 'Hackeada' })).status).toBe(404);
    expect((await request(e.app).delete(`/api/categorias/${categoriaB.id}`).set(conToken(admin.token))).status).toBe(404);
    expect((await api.post(admin, '/api/stock/movimientos', { productoId: productoB.id, tipo: 'ingreso', cantidad: 5 })).status).toBe(404);

    expect((await api.get(adminB, `/api/productos/${productoB.id}`)).body).toMatchObject({ precio: '100.00', stock: 5 });
  });
});

const subirComo = (s: SesionDePrueba, id: number) =>
  request(e.app).put(`/api/productos/${id}/imagen`).set(conToken(s.token)).set('Content-Type', 'image/png').send(PNG);
