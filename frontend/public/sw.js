/* Service worker de SurtidoAPP.
 *
 * 1. Aplicación sin conexión: guarda la "cáscara" de la aplicación (HTML, JS, CSS, fuentes, íconos) para que abra
 *    aunque no haya internet. Los DATOS (pedidos, stock, cuentas) nunca se guardan: siempre salen del servidor,
 *    así nadie ve información vieja ni de otra sesión.
 * 2. Notificaciones push: muestra el aviso y abre la pantalla correspondiente al tocarlo.
 */

const VERSION = 'v5';
const CACHE_APP = `marquez-app-${VERSION}`;
const CACHE_IMAGENES = `marquez-imagenes-${VERSION}`;
const MAX_IMAGENES = 120;
const PRECARGA = ['/', '/manifest.webmanifest', '/favicon.svg', '/icons/icono-192.png', '/icons/icono-512.png', '/icons/insignia-96.png'];

self.addEventListener('install', (evento) => {
  evento.waitUntil(caches.open(CACHE_APP).then((cache) => cache.addAll(PRECARGA)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((claves) => Promise.all(claves.filter((c) => c.startsWith('marquez-') && c !== CACHE_APP && c !== CACHE_IMAGENES).map((c) => caches.delete(c))))
      .then(() => self.clients.claim()),
  );
});

async function recortar(cache, maximo) {
  const claves = await cache.keys();
  for (const clave of claves.slice(0, Math.max(0, claves.length - maximo))) await cache.delete(clave);
}

self.addEventListener('fetch', (evento) => {
  const pedido = evento.request;
  const url = new URL(pedido.url);
  // Solo lo propio y solo lecturas. La API, el tiempo real y todo lo que lleva sesión pasan directo a la red.
  if (pedido.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/') || url.pathname === '/salud') return;

  // Pantallas: primero la red (siempre la versión más nueva); sin conexión, la cáscara guardada.
  if (pedido.mode === 'navigate') {
    evento.respondWith(
      fetch(pedido)
        .then((respuesta) => {
          if (respuesta.ok) {
            const copia = respuesta.clone();
            caches.open(CACHE_APP).then((cache) => cache.put('/', copia));
          }
          return respuesta;
        })
        .catch(() => caches.match('/').then((guardada) => guardada ?? new Response('Sin conexión', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }))),
    );
    return;
  }

  // Archivos con hash (nunca cambian), íconos y fuentes: primero lo guardado.
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/') || url.pathname === '/favicon.svg') {
    evento.respondWith(
      caches.match(pedido).then(
        (guardada) =>
          guardada ??
          fetch(pedido).then((respuesta) => {
            if (respuesta.ok) {
              const copia = respuesta.clone();
              caches.open(CACHE_APP).then((cache) => cache.put(pedido, copia));
            }
            return respuesta;
          }),
      ),
    );
    return;
  }

  // Imágenes de productos: se muestran al instante y se actualizan por detrás.
  if (url.pathname.startsWith('/uploads/')) {
    evento.respondWith(
      caches.open(CACHE_IMAGENES).then(async (cache) => {
        const guardada = await cache.match(pedido);
        const nueva = fetch(pedido)
          .then((respuesta) => {
            if (respuesta.ok) {
              cache.put(pedido, respuesta.clone()).then(() => recortar(cache, MAX_IMAGENES));
            }
            return respuesta;
          })
          .catch(() => guardada);
        return guardada ?? nueva;
      }),
    );
  }
});

/* ---------------------------------------------------------------- notificaciones push */

/* Cómo se ve cada tipo de aviso: emoji en el título, ícono de color (/icons/avisos/<estilo>.png), vibración propia y el texto del botón que abre la
 * pantalla. El servidor manda el «estilo» en cada aviso (ver backend/src/servicios/muestras-de-avisos.ts). Los avisos urgentes
 * («insistir») quedan en pantalla hasta que se los toca, en las computadoras que lo permiten. */
const ESTILOS = {
  prueba: { emoji: '🔔', boton: 'Abrir', vibrar: [200, 100, 200] },
  pedido_nuevo: { emoji: '🛒', boton: 'Ver pedidos', vibrar: [100, 60, 100, 60, 100] },
  pedido_confirmado: { emoji: '✅', boton: 'Ver pedido', vibrar: [200, 100, 200] },
  pedido_revisar: { emoji: '⚠️', boton: 'Ver pedido', vibrar: [300, 150, 300] },
  pedido_a_revisar: { emoji: '⚠️', boton: 'Revisar', vibrar: [300, 150, 300] },
  pedido_para_preparar: { emoji: '📦', boton: 'Preparar', vibrar: [150, 80, 150] },
  pedido_preparado: { emoji: '📦', boton: 'Ver pedido', vibrar: [150, 80, 150] },
  pedido_para_repartir: { emoji: '🚚', boton: 'Ver entregas', vibrar: [150, 80, 150, 80, 150] },
  pedido_en_camino: { emoji: '🚚', boton: 'Seguir mi pedido', vibrar: [400, 150, 200], insistir: true },
  pedido_proximo: { emoji: '📍', boton: 'Ver pedido', vibrar: [300, 100, 300, 100, 300], insistir: true },
  pedido_reparto_detenido: { emoji: '⏸️', boton: 'Ver pedido', vibrar: [250, 120, 250] },
  pedido_entregado: { emoji: '🎉', boton: 'Ver pedido', vibrar: [120, 60, 120, 60, 300] },
  pedido_cancelado: { emoji: '❌', boton: 'Ver pedido', vibrar: [500, 200, 500] },
  stock_bajo: { emoji: '📉', boton: 'Ver stock', vibrar: [400, 200, 400] },
  pago_registrado: { emoji: '💰', boton: 'Ver cuenta', vibrar: [100, 50, 100, 50, 250] },
  pago_anulado: { emoji: '↩️', boton: 'Ver cuenta', vibrar: [250, 120, 250] },
  deuda_vencida: { emoji: '⏰', boton: 'Ver mi cuenta', vibrar: [500, 200, 500, 200, 500], insistir: true },
  factura_emitida: { emoji: '🧾', boton: 'Ver factura', vibrar: [150, 80, 150] },
  factura_anulada: { emoji: '🚫', boton: 'Ver cuenta', vibrar: [300, 150, 300] },
  cobro_servicio: { emoji: '💳', boton: 'Ver cuota', vibrar: [200, 100, 200] },
  cobro_servicio_vencido: { emoji: '⏰', boton: 'Ver cuota', vibrar: [500, 200, 500], insistir: true },
};

self.addEventListener('push', (evento) => {
  let datos = {};
  try {
    datos = evento.data ? evento.data.json() : {};
  } catch {
    datos = {};
  }
  const estilo = ESTILOS[datos.estilo] ? datos.estilo : null;
  const e = estilo ? ESTILOS[estilo] : { emoji: '', boton: 'Abrir', vibrar: [200, 100, 200] };
  const titulo = datos.titulo || 'SurtidoAPP';
  evento.waitUntil(
    self.registration.showNotification(e.emoji ? `${e.emoji} ${titulo}` : titulo, {
      body: datos.mensaje || undefined,
      tag: datos.tag || 'aviso',
      // Con el mismo «tag» el aviso nuevo reemplaza al anterior: sin «renotify» Android lo hace en silencio y parece que no llegó.
      renotify: true,
      vibrate: e.vibrar,
      requireInteraction: Boolean(e.insistir),
      timestamp: Date.now(),
      icon: estilo ? `/icons/avisos/${estilo}.png` : '/icons/icono-192.png',
      // La insignia de la barra de estado de Android tiene que ser blanca sobre transparente (un ícono de color se ve como un cuadrado).
      badge: '/icons/insignia-96.png',
      actions: [{ action: 'abrir', title: e.boton }],
      data: { link: typeof datos.link === 'string' && datos.link.startsWith('/') ? datos.link : '/' },
    }),
  );
});

self.addEventListener('notificationclick', (evento) => {
  evento.notification.close();
  const destino = new URL(evento.notification.data?.link || '/', self.location.origin).href;
  evento.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ventanas) => {
      for (const ventana of ventanas) {
        if ('focus' in ventana) {
          ventana.navigate(destino);
          return ventana.focus();
        }
      }
      return self.clients.openWindow(destino);
    }),
  );
});
