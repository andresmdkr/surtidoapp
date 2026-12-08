# Referencia de la API REST

> Generada automáticamente desde el código (`npm run docs:api`): no editar a mano. Todas las rutas responden JSON con el formato de error `{ "error": { "codigo", "mensaje", "detalles?" } }`, salvo las descargas (PDF y CSV). Las rutas protegidas piden `Authorization: Bearer <token>`; el permiso indicado es el que necesita el usuario (ver la matriz de permisos en `seguridad.md`). Un recurso de otra distribuidora responde 404.

Base: `/api`. Total de endpoints: **140**.

## /api/asistente

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/asistente/capacidades` | reportes:ver |
| POST | `/api/asistente/preguntar` | reportes:ver |
| GET | `/api/asistente/resumen-del-dia` | reportes:ver |
| POST | `/api/asistente/mensaje` | reportes:ver |

## /api/config/mapas

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/config/mapas` | sesión iniciada |

## /api/etiquetas

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/etiquetas` | productos:gestionar |
| POST | `/api/etiquetas` | productos:gestionar |
| PATCH | `/api/etiquetas/{id}` | productos:gestionar |
| DELETE | `/api/etiquetas/{id}` | productos:gestionar |
| PUT | `/api/etiquetas/{id}/productos` | productos:gestionar |

## /api/preventistas

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/preventistas/mi-resumen` | pedidos:ver_cartera |

## /api/promociones

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/promociones` | productos:gestionar |
| POST | `/api/promociones` | productos:gestionar |
| POST | `/api/promociones/lote` | productos:gestionar |
| PUT | `/api/promociones/lote/{lote}/imagen` | productos:gestionar |
| DELETE | `/api/promociones/lote/{lote}/imagen` | productos:gestionar |
| PUT | `/api/promociones/{id}/imagen` | productos:gestionar |
| DELETE | `/api/promociones/{id}/imagen` | productos:gestionar |
| PATCH | `/api/promociones/lote/{lote}` | productos:gestionar |
| DELETE | `/api/promociones/lote/{lote}` | productos:gestionar |
| PATCH | `/api/promociones/{id}` | productos:gestionar |
| DELETE | `/api/promociones/{id}` | productos:gestionar |

## /api/reparto

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/reparto/dia` | pedidos:entregar |
| GET | `/api/reparto/seguimiento` | pedidos:ver_todos |
| GET | `/api/reparto/pedido/{id}` | pedidos:ver_propios · pedidos:ver_todos |
| POST | `/api/reparto/iniciar` | pedidos:entregar |
| POST | `/api/reparto/pausar` | pedidos:entregar |
| PUT | `/api/reparto/orden` | pedidos:entregar |
| POST | `/api/reparto/quitar` | pedidos:entregar |
| POST | `/api/reparto/terminar` | pedidos:entregar |
| PUT | `/api/reparto/salida` | comercios:gestionar |
| POST | `/api/reparto/salida/ubicar` | comercios:gestionar |

## /api/sugerencias

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/sugerencias/pedido` | pedidos:crear |
| GET | `/api/sugerencias/capacidades` | pedidos:crear |
| POST | `/api/sugerencias/texto` | pedidos:crear |

## Autenticación

| Método | Ruta | Permiso |
|---|---|---|
| POST | `/api/auth/login` | (según el endpoint) |
| POST | `/api/auth/refresh` | (según el endpoint) |
| POST | `/api/auth/logout` | (según el endpoint) |
| GET | `/api/auth/me` | (según el endpoint) |
| POST | `/api/auth/cambiar-password` | (según el endpoint) |
| POST | `/api/auth/olvide-password` | (según el endpoint) |
| POST | `/api/auth/restablecer-password` | (según el endpoint) |

## Catálogo (comercio)

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/catalogo/secciones` | productos:ver |
| GET | `/api/catalogo/etiquetas` | productos:ver |
| GET | `/api/catalogo` | productos:ver |

## Categorías

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/categorias` | productos:ver |
| POST | `/api/categorias` | productos:gestionar |
| PATCH | `/api/categorias/{id}` | productos:gestionar |
| DELETE | `/api/categorias/{id}` | productos:gestionar |

## Cobranzas

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/cobranzas/resumen` | cuenta:ver_todas |
| GET | `/api/cobranzas/deudores` | cuenta:ver_todas |
| GET | `/api/cobranzas/comercios/{id}/cuenta` | cuenta:ver_todas |
| GET | `/api/cobranzas/comercios/{id}/movimientos` | cuenta:ver_todas |

## Comercios

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/comercios` | comercios:ver |
| POST | `/api/comercios` | comercios:gestionar |
| GET | `/api/comercios/mapa` | comercios:ver |
| GET | `/api/comercios/preventistas` | comercios:gestionar |
| POST | `/api/comercios/asignar-zona` | comercios:gestionar |
| POST | `/api/comercios/ubicar-pendientes` | comercios:gestionar |
| POST | `/api/comercios/{id}/ubicar` | comercios:gestionar |
| GET | `/api/comercios/{id}` | comercios:ver |
| PATCH | `/api/comercios/{id}` | comercios:gestionar |

## Estado del servicio

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/salud` | pública |

## Facturación (configuración y estado)

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/facturacion/estado` | facturas:ver_todas |
| POST | `/api/facturacion/verificar-delegacion` | facturas:emitir |
| PATCH | `/api/facturacion/configuracion` | facturas:emitir |
| GET | `/api/facturacion/pendientes` | facturas:ver_todas |

## Facturas

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/facturas` | facturas:ver_todas · facturas:ver_propias |
| GET | `/api/facturas/{id}` | facturas:ver_todas · facturas:ver_propias |
| POST | `/api/facturas/{id}/anular` | facturas:emitir |
| GET | `/api/facturas/{id}/pdf` | facturas:ver_todas · facturas:ver_propias |

## Mi comercio (datos del kiosco)

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/mi-comercio` | cuenta:ver_propia |

## Mi cuenta (comercio)

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/mi-cuenta` | cuenta:ver_propia |
| GET | `/api/mi-cuenta/movimientos` | cuenta:ver_propia |
| GET | `/api/mi-cuenta/pagos` | cuenta:ver_propia |

## Notificaciones y push

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/notificaciones` | sesión iniciada |
| GET | `/api/notificaciones/contador` | sesión iniciada |
| POST | `/api/notificaciones/leer-todas` | sesión iniciada |
| GET | `/api/notificaciones/push/configuracion` | sesión iniciada |
| POST | `/api/notificaciones/push/suscripciones` | sesión iniciada |
| POST | `/api/notificaciones/push/prueba` | sesión iniciada |
| DELETE | `/api/notificaciones/push/suscripciones` | sesión iniciada |
| POST | `/api/notificaciones/{id}/leer` | sesión iniciada |

## Pagos

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/pagos` | cuenta:ver_todas |
| GET | `/api/pagos/mios` | pagos:registrar |
| POST | `/api/pagos` | pagos:registrar |
| POST | `/api/pagos/{id}/anular` | pagos:anular |

## Pedidos

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/pedidos` | pedidos:ver_propios · pedidos:ver_cartera · pedidos:ver_todos |
| POST | `/api/pedidos` | pedidos:crear |
| GET | `/api/pedidos/ultimo/repetir` | pedidos:crear |
| GET | `/api/pedidos/contadores` | pedidos:ver_todos |
| GET | `/api/pedidos/{id}` | pedidos:ver_propios · pedidos:ver_cartera · pedidos:ver_todos |
| GET | `/api/pedidos/{id}/repetir` | pedidos:crear |
| POST | `/api/pedidos/{id}/cancelar` | pedidos:crear · pedidos:gestionar |
| POST | `/api/pedidos/{id}/confirmar` | pedidos:confirmar · pedidos:gestionar · pedidos:autorizar |
| POST | `/api/pedidos/{id}/preparar` | pedidos:preparar |
| POST | `/api/pedidos/{id}/problema` | pedidos:preparar |
| POST | `/api/pedidos/{id}/entregar` | pedidos:entregar |
| POST | `/api/pedidos/{id}/facturar` | facturas:emitir |
| PATCH | `/api/pedidos/{id}` | pedidos:gestionar |

## Plataforma (dueño de SurtidoAPP)

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/plataforma/resumen` | plataforma:gestionar |
| GET | `/api/plataforma/planes` | plataforma:gestionar |
| POST | `/api/plataforma/planes` | plataforma:gestionar |
| PUT | `/api/plataforma/planes/{id}` | plataforma:gestionar |
| GET | `/api/plataforma/distribuidoras` | plataforma:gestionar |
| POST | `/api/plataforma/distribuidoras` | plataforma:gestionar |
| GET | `/api/plataforma/distribuidoras/{id}` | plataforma:gestionar |
| PUT | `/api/plataforma/distribuidoras/{id}/suscripcion` | plataforma:gestionar |
| POST | `/api/plataforma/distribuidoras/{id}/estado` | plataforma:gestionar |
| POST | `/api/plataforma/distribuidoras/{id}/restablecer-admin` | plataforma:gestionar |
| POST | `/api/plataforma/distribuidoras/{id}/cobros` | plataforma:gestionar |
| GET | `/api/plataforma/cobros` | plataforma:gestionar |
| POST | `/api/plataforma/cobros/{id}/pagar` | plataforma:gestionar |
| POST | `/api/plataforma/cobros/{id}/anular` | plataforma:gestionar |

## Productos

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/productos` | productos:gestionar |
| POST | `/api/productos` | productos:gestionar |
| POST | `/api/productos/precios` | productos:gestionar |
| GET | `/api/productos/leer-etiqueta` | productos:gestionar |
| POST | `/api/productos/leer-etiqueta` | productos:gestionar |
| GET | `/api/productos/{id}` | productos:gestionar |
| PATCH | `/api/productos/{id}` | productos:gestionar |
| PUT | `/api/productos/{id}/imagen` | productos:gestionar |
| DELETE | `/api/productos/{id}/imagen` | productos:gestionar |

## Reportes

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/reportes/resumen` | reportes:ver |
| GET | `/api/reportes/{nombre}` | reportes:ver |

## Stock

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/stock/alertas` | stock:gestionar |
| GET | `/api/stock/existencias` | stock:gestionar |
| GET | `/api/stock/movimientos` | stock:gestionar |
| POST | `/api/stock/movimientos` | stock:gestionar |
| POST | `/api/stock/movimientos/lote` | stock:gestionar |

## Suscripción al servicio (distribuidora)

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/suscripcion` | usuarios:gestionar |

## Usuarios

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/usuarios` | usuarios:gestionar |
| POST | `/api/usuarios` | usuarios:gestionar |
| GET | `/api/usuarios/{id}` | usuarios:gestionar |
| PATCH | `/api/usuarios/{id}` | usuarios:gestionar |
| POST | `/api/usuarios/{id}/restablecer-password` | usuarios:gestionar |

## Zonas de reparto

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/api/zonas` | comercios:ver |
| POST | `/api/zonas` | zonas:gestionar |
| PUT | `/api/zonas/{id}` | zonas:gestionar |
| DELETE | `/api/zonas/{id}` | zonas:gestionar |

