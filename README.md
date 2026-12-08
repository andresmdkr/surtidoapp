# SurtidoAPP

Sistema de **pedidos, cobranzas y facturación** para distribuidoras y sus comercios (kioscos y almacenes). Es una aplicación web instalable (PWA), pensada primero para el celular.

Proyecto final de la Tecnicatura Universitaria en Desarrollo de Software.

![Resumen de la distribuidora](docs/capturas/resumen.jpg)

| El comercio | El catálogo | El preventista | El depósito |
|---|---|---|---|
| ![Inicio del comercio](docs/capturas/comercio.jpg) | ![Catálogo](docs/capturas/catalogo.jpg) | ![Ruta del preventista](docs/capturas/preventista.jpg) | ![Inicio del depósito](docs/capturas/deposito.jpg) |

## El problema

En muchas distribuidoras los pedidos llegan por WhatsApp o teléfono y se pasan a mano: se confirma mercadería que no hay, se le entrega a quien ya debe y las cuentas viven en un cuaderno. SurtidoAPP junta todo el circuito: **pedido → confirmación → armado → reparto → cobranza → factura**.

## Qué hace

- **Pedidos** con validación automática de stock, precio, límite de crédito y deuda vencida; lo que no pasa queda «a revisar» con el motivo.
- **Stock** con reserva al confirmar, movimientos auditados, alertas de reposición y baja rotación.
- **Cuenta corriente y cobranzas**, con imputación de pagos a las deudas más viejas.
- **Facturación electrónica** con ARCA (ex AFIP): facturas A, B y C con CAE, PDF con QR y notas de crédito.
- **Reparto** con mapa, recorrido ordenado y aviso al comercio cuando su pedido está en camino.
- **Preventista** con cartera, ruta de visitas, toma de pedidos y comisión.
- **Asistente con IA** (opcional): pedido por voz o texto, carga de productos desde una foto, resumen del día y preguntas sobre los datos. La IA propone; siempre confirma una persona.
- **Notificaciones** en tiempo real, por email y push.
- **Multi-distribuidora**: varias distribuidoras en la misma plataforma, con sus datos aislados.

![Pedido a revisar](docs/capturas/pedido-a-revisar.jpg)

## Tecnologías

| Parte | Tecnologías |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS, TanStack Query, PWA |
| Backend | Node.js, Express, TypeScript, Socket.IO, Zod |
| Base de datos | PostgreSQL (migraciones propias, 29 tablas) |
| Integraciones | ARCA (WSAA y WSFEv1), Google Maps, API de Anthropic, Web Push, SMTP |
| Pruebas | Vitest, Testing Library, Playwright |

## Decisiones de diseño

- **Aislamiento entre distribuidoras:** una sola base; cada registro lleva `distribuidora_id`, el servidor lo toma del token de sesión (nunca del navegador) y las claves foráneas compuestas impiden mezclar datos.
- **Stock sin sobreventa:** al confirmar un pedido se bloquean las filas de sus productos (`SELECT … FOR UPDATE`) dentro de una transacción.
- **Seguridad:** contraseñas con argon2id, access token de corta duración y refresh token rotativo en cookie `HttpOnly`, límite de intentos de ingreso, permisos por rol validados en el servidor y auditoría.
- **Dinero:** importes en `NUMERIC` y cálculos en centavos.

La referencia de la API está en [`docs/api.md`](docs/api.md) y el modelo de datos en [`docs/er.md`](docs/er.md).

## Cómo ejecutarlo

Requisitos: Node.js 22 o superior y PostgreSQL.

```bash
git clone https://github.com/andresmdkr/surtidoapp.git
cd surtidoapp
npm ci
cp .env.example .env      # completar DATABASE_URL y JWT_SECRET
```

Cargar la demostración (⚠️ **borra la base** indicada en `DATABASE_URL`; usá una vacía):

```bash
npm run db:demo-definitiva -- --confirmar --password "elegí-una-contraseña" \
  --dueno-nombre "Dueño" --dueno-email dueno@surtidoapp.test --dueno-password "otra-de-10-o-más"
```

Levantar el servidor y la aplicación (en dos terminales):

```bash
npm run dev:backend
npm run dev:frontend
```

Abrir http://localhost:5173.

### Usuarios de la demo

Todos usan la contraseña elegida al cargarla.

| Rol | Email |
|---|---|
| Administrador | `admin@marquez.test` |
| Administrativo | `administrativo@marquez.test` |
| Vendedor | `vendedor@marquez.test` |
| Preventista | `preventista@marquez.test` |
| Depósito | `deposito@marquez.test` |
| Repartidor | `repartidor@marquez.test` |
| Comercio | `kiosco.el.faro@example.com` |
| Dueño de la plataforma | el indicado al cargar la demo |

### Integraciones opcionales

Sin claves, la aplicación funciona igual y esas funciones simplemente no aparecen. Ver `.env.example`: Google Maps, API de Anthropic, correo SMTP, claves VAPID para las notificaciones push y certificado de ARCA (por defecto la facturación es simulada).

## Pruebas

```bash
npm test          # backend y frontend (el backend necesita PostgreSQL)
npm run e2e:instalar && npm run e2e
```

## Aviso

Todos los datos de la demostración (comercios, personas, importes y deudas) son **ficticios**. Los nombres de productos y marcas pertenecen a sus dueños y se usan solo como ejemplo; los productos se muestran con ilustraciones generadas por la aplicación.

© 2026. Código publicado como muestra de trabajo.
