# Esquema de base de datos (E/R) — SurtidoAPP

> Generado automáticamente desde la base migrada con `npm run docs:er`. No se edita a mano:
> si cambia una migración, se vuelve a generar. Para la sección **Diseño del sistema → Esquema completo de base de datos (E/R)**.

**Cómo leerlo.** `||--o{` significa "uno a muchos" (un padre, muchos hijos); `|o--o{` indica que la relación
es opcional del lado del hijo (la clave foránea admite `NULL`). El nombre de la relación es la columna que la
implementa. Para no saturar el diagrama no se dibuja la relación de cada tabla con `distribuidoras`: **todas las
tablas de negocio llevan `distribuidora_id`** y las claves foráneas son compuestas `(id, distribuidora_id)`, de
modo que la propia base impide mezclar datos de dos distribuidoras.

```mermaid
erDiagram
  usuarios |o--o{ auditoria : "usuario_id"
  usuarios |o--o{ cobros_plataforma : "registrado_por"
  usuarios |o--o{ comercios : "preventista_id"
  zonas |o--o{ comercios : "zona_id"
  pedidos ||--o{ detalle_pedido : "pedido_id"
  productos ||--o{ detalle_pedido : "producto_id"
  planes |o--o{ distribuidoras : "plan_id"
  facturas ||--o{ factura_iva : "factura_id"
  facturas |o--o{ facturas : "factura_asociada_id"
  pedidos ||--o{ facturas : "pedido_id"
  comercios ||--o{ movimientos_cuenta : "comercio_id"
  facturas |o--o{ movimientos_cuenta : "factura_id"
  pagos |o--o{ movimientos_cuenta : "pago_id"
  pedidos |o--o{ movimientos_cuenta : "pedido_id"
  usuarios |o--o{ movimientos_cuenta : "usuario_id"
  pedidos |o--o{ movimientos_stock : "pedido_id"
  productos ||--o{ movimientos_stock : "producto_id"
  usuarios |o--o{ movimientos_stock : "usuario_id"
  usuarios ||--o{ notificaciones : "usuario_id"
  movimientos_cuenta ||--o{ pago_aplicaciones : "movimiento_id"
  pagos ||--o{ pago_aplicaciones : "pago_id"
  usuarios |o--o{ pagos : "anulado_por"
  comercios ||--o{ pagos : "comercio_id"
  usuarios |o--o{ pagos : "usuario_id"
  usuarios ||--o{ password_resets : "usuario_id"
  pedidos ||--o{ pedido_estados_historial : "pedido_id"
  usuarios |o--o{ pedido_estados_historial : "usuario_id"
  detalle_pedido |o--o{ pedido_incidencias : "detalle_pedido_id"
  pedidos ||--o{ pedido_incidencias : "pedido_id"
  usuarios |o--o{ pedido_incidencias : "resuelta_por"
  comercios ||--o{ pedidos : "comercio_id"
  usuarios |o--o{ pedidos : "preventista_id"
  usuarios |o--o{ pedidos : "repartidor_id"
  usuarios |o--o{ pedidos : "usuario_id"
  etiquetas ||--o{ producto_etiquetas : "etiqueta_id"
  productos ||--o{ producto_etiquetas : "producto_id"
  categorias |o--o{ productos : "categoria_id"
  usuarios |o--o{ promociones : "creado_por"
  productos ||--o{ promociones : "producto_id"
  usuarios ||--o{ push_suscripciones : "usuario_id"
  usuarios ||--o{ refresh_tokens : "usuario_id"
  comercios |o--o{ usuarios : "comercio_id"
  arca_tokens {
    varchar servicio PK
    varchar ambiente PK
    text token
    text sign
    timestamptz expira_en
    timestamptz creado_en
    varchar huella PK
  }
  auditoria {
    bigint id PK
    integer distribuidora_id FK
    integer usuario_id FK
    varchar accion
    varchar entidad
    integer entidad_id
    jsonb datos
    inet ip
    timestamptz creado_en
  }
  categorias {
    integer id PK
    integer distribuidora_id FK
    varchar nombre
    timestamptz creado_en
  }
  cobros_plataforma {
    integer id PK
    integer distribuidora_id FK
    char periodo
    text concepto
    numeric importe
    date emitido_en
    date fecha_vencimiento
    varchar estado
    timestamptz pagado_en
    varchar medio_pago
    varchar referencia
    integer registrado_por FK
    text anulado_motivo
    timestamptz creado_en
  }
  comercios {
    integer id PK
    integer distribuidora_id FK
    integer zona_id FK
    varchar nombre
    varchar razon_social
    varchar cuit
    varchar condicion_iva
    varchar direccion
    varchar telefono
    citext email
    varchar contacto
    numeric limite_credito
    boolean activo
    timestamptz creado_en
    timestamptz actualizado_en
    numeric latitud
    numeric longitud
    varchar ubicacion_origen
    integer preventista_id FK
  }
  detalle_pedido {
    integer id PK
    integer distribuidora_id FK
    integer pedido_id FK
    integer producto_id FK
    integer cantidad
    numeric precio_unitario
    numeric alicuota_iva
    numeric precio_unitario_neto
    numeric subtotal_neto
    numeric subtotal_iva
    numeric subtotal
  }
  distribuidoras {
    integer id PK
    varchar nombre
    varchar razon_social
    varchar cuit
    varchar condicion_iva
    varchar domicilio
    date inicio_actividades
    integer punto_venta
    varchar ambiente_arca
    text certificado_ref
    integer plazo_pago_dias
    boolean activo
    timestamptz creado_en
    timestamptz actualizado_en
    boolean es_plataforma
    varchar estado
    text estado_motivo
    timestamptz estado_cambiado_en
    integer plan_id FK
    numeric precio_mensual
    smallint dia_vencimiento
    date servicio_desde
    timestamptz arca_delegacion_verificada_en
    numeric latitud
    numeric longitud
    varchar domicilio_deposito
  }
  etiquetas {
    integer id PK
    integer distribuidora_id FK
    varchar nombre
    timestamptz creado_en
  }
  factura_iva {
    integer factura_id PK
    numeric alicuota PK
    numeric base_imponible
    numeric importe
  }
  facturas {
    integer id PK
    integer distribuidora_id FK
    integer pedido_id FK
    varchar tipo
    boolean es_nota_credito
    integer factura_asociada_id FK
    varchar ambiente
    integer punto_venta
    integer numero
    date fecha_emision
    varchar cae
    date cae_vencimiento
    varchar receptor_cuit
    varchar receptor_razon_social
    varchar receptor_condicion_iva
    varchar receptor_domicilio
    numeric importe_neto
    numeric importe_iva
    numeric importe_total
    date fecha_vencimiento_pago
    varchar estado
    text error_detalle
    text pdf_url
    timestamptz creado_en
    timestamptz actualizado_en
    timestamptz anulada_en
    text motivo_anulacion
  }
  imagenes_producto {
    text nombre PK
    integer distribuidora_id FK
    varchar tipo
    bytea datos
    timestamptz creado_en
  }
  movimientos_cuenta {
    integer id PK
    integer distribuidora_id FK
    integer comercio_id FK
    varchar tipo
    varchar origen
    numeric importe
    integer pedido_id FK
    integer pago_id FK
    integer factura_id FK
    date fecha_vencimiento
    text concepto
    integer usuario_id FK
    timestamptz creado_en
  }
  movimientos_stock {
    integer id PK
    integer distribuidora_id FK
    integer producto_id FK
    varchar tipo
    integer cantidad
    integer stock_resultante
    integer pedido_id FK
    integer usuario_id FK
    text motivo
    timestamptz creado_en
  }
  notificaciones {
    integer id PK
    integer usuario_id FK
    varchar tipo
    varchar titulo
    text mensaje
    varchar link
    boolean leida
    timestamptz creado_en
  }
  pago_aplicaciones {
    integer id PK
    integer pago_id FK
    integer movimiento_id FK
    numeric importe
    timestamptz creado_en
  }
  pagos {
    integer id PK
    integer distribuidora_id FK
    integer comercio_id FK
    numeric monto
    varchar medio
    varchar referencia
    integer usuario_id FK
    boolean anulado
    timestamptz anulado_en
    integer anulado_por FK
    text motivo_anulacion
    timestamptz creado_en
    varchar clave_idempotencia
  }
  password_resets {
    integer id PK
    integer usuario_id FK
    text token_hash
    timestamptz expira_en
    timestamptz usado_en
    timestamptz creado_en
  }
  pedido_estados_historial {
    integer id PK
    integer distribuidora_id FK
    integer pedido_id FK
    varchar estado_anterior
    varchar estado_nuevo
    integer usuario_id FK
    text comentario
    timestamptz creado_en
  }
  pedido_incidencias {
    integer id PK
    integer distribuidora_id FK
    integer pedido_id FK
    integer detalle_pedido_id FK
    varchar motivo
    text detalle
    integer cantidad_faltante
    numeric monto_afectado
    boolean resuelta
    integer resuelta_por FK
    timestamptz resuelta_en
    timestamptz creado_en
  }
  pedidos {
    integer id PK
    integer distribuidora_id FK
    integer numero
    integer comercio_id FK
    integer usuario_id FK
    varchar estado
    date fecha_entrega
    numeric subtotal_neto
    numeric total_iva
    numeric total
    text observaciones
    timestamptz creado_en
    timestamptz actualizado_en
    varchar clave_idempotencia
    integer orden_reparto
    timestamptz salio_a_reparto_en
    timestamptz proximo_avisado_en
    integer repartidor_id FK
    timestamptz reparto_pausado_en
    _text excepciones_autorizadas
    timestamptz reparto_detenido_en
    varchar reparto_detenido_motivo
    integer preventista_id FK
  }
  planes {
    integer id PK
    varchar nombre
    text descripcion
    numeric precio_mensual
    boolean activo
    timestamptz creado_en
    timestamptz actualizado_en
  }
  producto_etiquetas {
    integer distribuidora_id FK
    integer producto_id PK
    integer etiqueta_id PK
  }
  productos {
    integer id PK
    integer distribuidora_id FK
    integer categoria_id FK
    varchar codigo
    varchar nombre
    text descripcion
    text imagen_url
    varchar unidad_venta
    integer unidades_por_bulto
    numeric precio
    numeric alicuota_iva
    integer stock
    integer stock_reservado
    integer stock_minimo
    boolean activo
    timestamptz precio_actualizado_en
    timestamptz creado_en
    timestamptz actualizado_en
  }
  promociones {
    integer id PK
    integer distribuidora_id FK
    integer producto_id FK
    numeric precio_promocional
    date desde
    date hasta
    boolean activa
    integer creado_por FK
    timestamptz creado_en
    timestamptz actualizado_en
    uuid lote
    varchar titulo
    text imagen_url
  }
  push_suscripciones {
    integer id PK
    integer usuario_id FK
    text endpoint
    text p256dh
    text auth
    text user_agent
    timestamptz creado_en
  }
  refresh_tokens {
    integer id PK
    integer usuario_id FK
    text token_hash
    timestamptz expira_en
    timestamptz revocado_en
    text user_agent
    inet ip
    timestamptz creado_en
    uuid familia
    timestamptz familia_expira_en
  }
  usuarios {
    integer id PK
    integer distribuidora_id FK
    integer comercio_id FK
    varchar nombre
    citext email
    text password_hash
    varchar rol
    boolean activo
    timestamptz ultimo_acceso_en
    timestamptz creado_en
    timestamptz actualizado_en
    boolean debe_cambiar_password
    numeric comision_porcentaje
  }
  zonas {
    integer id PK
    integer distribuidora_id FK
    varchar nombre
    smallint_array dias_entrega
    timestamptz creado_en
    timestamptz actualizado_en
  }
```

## Tablas por área

| Área | Tablas |
|---|---|
| Organización | `distribuidoras`, `zonas`, `comercios`, `usuarios`, `planes`, `cobros_plataforma` |
| Catálogo y stock | `categorias`, `productos`, `imagenes_producto`, `etiquetas`, `producto_etiquetas`, `promociones`, `movimientos_stock` |
| Pedidos | `pedidos`, `detalle_pedido`, `pedido_incidencias`, `pedido_estados_historial` |
| Cobranzas y cuenta corriente | `pagos`, `movimientos_cuenta`, `pago_aplicaciones` (y las vistas `deudas_pendientes`, `saldos_comercio`) |
| Facturación | `facturas`, `factura_iva`, `arca_tokens` |
| Comunicación y seguridad | `notificaciones`, `push_suscripciones`, `refresh_tokens`, `password_resets`, `auditoria` |
| Soporte | `contadores` (numeración de pedidos por distribuidora; no se dibuja) |

## Reglas de integridad destacadas

- **Aislamiento entre distribuidoras** mediante claves foráneas compuestas.
- **Registros históricos de solo escritura** (triggers): `movimientos_stock`, `movimientos_cuenta`,
  `pedido_estados_historial` y `auditoria`. Los errores se corrigen con un registro nuevo, nunca editando.
- **Cuenta corriente como libro mayor:** el saldo es débitos − créditos; el vencimiento y la imputación de
  pagos salen de `pago_aplicaciones` y de las vistas.
- **Precios con IVA incluido** en `productos.precio`; cada línea de pedido guarda precio, alícuota, neto e IVA
  del momento (`detalle_pedido`).
- **Restricciones `CHECK`:** stock no negativo, reserva ≤ stock, signo de cada movimiento de stock, coherencia
  de importes (`total = neto + IVA`), estados válidos, factura emitida con CAE y número.
