import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import { CODIGO_COMPROBANTE, CODIGO_NOTA_CREDITO, numeroDeComprobante, soloDigitos, urlDeQr } from '../../dominio/facturacion.js';
import { formatearFecha } from '../../utilidades/formato.js';
import type { DatosPdf } from './facturacion.servicio.js';

const dinero = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const $ = (valor: string | number): string => `$ ${dinero.format(Number(valor))}`;

const CONDICION: Record<string, string> = { responsable_inscripto: 'IVA Responsable Inscripto', monotributo: 'Responsable Monotributo', exento: 'IVA Sujeto Exento', consumidor_final: 'Consumidor Final' };

/**
 * Dibuja la factura en PDF (A4) con el código QR de ARCA. La factura A discrimina el IVA; la B y la C muestran los
 * precios finales. Las facturas del emisor simulado llevan una marca visible: no tienen validez ante ARCA.
 */
export async function generarPdfFactura(d: DatosPdf): Promise<Buffer> {
  const f = d.factura;
  const nombreDelComprobante = f.esNotaCredito ? 'NOTA DE CRÉDITO' : 'FACTURA';
  const codigo = (f.esNotaCredito ? CODIGO_NOTA_CREDITO : CODIGO_COMPROBANTE)[f.tipo];
  const documento = new PDFDocument({ size: 'A4', margin: 36, info: { Title: `${f.esNotaCredito ? 'Nota de crédito' : 'Factura'} ${f.tipo} ${f.numeroCompleto}`, Author: d.emisor.razonSocial } });
  const partes: Buffer[] = [];
  documento.on('data', (p: Buffer) => partes.push(p));
  const terminado = new Promise<Buffer>((ok) => documento.on('end', () => ok(Buffer.concat(partes))));

  const ancho = documento.page.width - 72;
  const izq = 36;
  const discrimina = f.tipo === 'A';

  // Marca de agua para comprobantes que no son reales.
  if (f.ambiente !== 'produccion') {
    documento.save().rotate(-30, { origin: [300, 420] }).fontSize(54).fillColor('#e5484d').opacity(0.12);
    documento.font('Helvetica-Bold').text(f.ambiente === 'simulado' ? 'COMPROBANTE SIMULADO' : 'HOMOLOGACIÓN', 40, 380, { width: 520, align: 'center' });
    documento.restore().opacity(1).fillColor('#111318');
  }

  // Una factura anulada lleva un sello bien visible con la nota de crédito que la compensó.
  if (f.estado === 'anulada') {
    documento.save().rotate(-30, { origin: [300, 400] }).fontSize(96).fillColor('#e5484d').opacity(0.2);
    documento.font('Helvetica-Bold').text('ANULADA', 40, 330, { width: 520, align: 'center' });
    documento.restore().opacity(1).fillColor('#111318');
    if (f.notaCredito) documento.font('Helvetica-Bold').fontSize(8).fillColor('#e5484d').text(`Anulada por la nota de crédito ${f.tipo} Nº ${f.notaCredito.numeroCompleto}${f.motivoAnulacion ? ` · Motivo: ${f.motivoAnulacion}` : ''}`, izq, 24, { width: ancho, align: 'center', lineBreak: false, ellipsis: true }).fillColor('#111318');
  }

  // Encabezado: emisor | letra | datos del comprobante
  documento.rect(izq, 36, ancho, 118).stroke('#999999');
  documento.moveTo(izq + ancho / 2, 36 + 44).lineTo(izq + ancho / 2, 154).stroke('#999999');
  documento.rect(izq + ancho / 2 - 24, 36, 48, 44).fillAndStroke('#ffffff', '#999999');
  documento.fillColor('#111318').font('Helvetica-Bold').fontSize(28).text(f.tipo, izq + ancho / 2 - 24, 42, { width: 48, align: 'center' });
  documento.fontSize(7).text(`COD. ${String(codigo).padStart(2, '0')}`, izq + ancho / 2 - 24, 72, { width: 48, align: 'center' });

  documento.font('Helvetica-Bold').fontSize(13).text(d.emisor.razonSocial, izq + 10, 48, { width: ancho / 2 - 40 });
  documento.font('Helvetica').fontSize(8.5).text(`Domicilio: ${d.emisor.domicilio}`, izq + 10, 92, { width: ancho / 2 - 40 });
  documento.text(`Condición frente al IVA: ${CONDICION[d.emisor.condicionIva] ?? d.emisor.condicionIva}`, izq + 10, 120, { width: ancho / 2 - 40 });

  const xDer = izq + ancho / 2 + 34;
  documento.font('Helvetica-Bold').fontSize(f.esNotaCredito ? 12 : 14).text(`${nombreDelComprobante} ${f.tipo}`, xDer, 46);
  documento.fontSize(9).text(`Nº ${f.numeroCompleto}`, xDer, 66);
  documento.font('Helvetica').fontSize(8.5);
  documento.text(`Fecha de emisión: ${f.fechaEmision ? formatearFecha(f.fechaEmision) : '-'}`, xDer, 86);
  documento.text(`CUIT: ${d.emisor.cuit}`, xDer, 100);
  if (d.emisor.inicioActividades) documento.text(`Inicio de actividades: ${formatearFecha(d.emisor.inicioActividades)}`, xDer, 114);
  documento.text(`Pedido #${f.pedidoNumero}`, xDer, 128);
  if (f.facturaAsociada) documento.font('Helvetica-Bold').text(`Anula la factura ${f.facturaAsociada.tipo} Nº ${f.facturaAsociada.numeroCompleto}`, xDer, 141);

  // Receptor
  documento.rect(izq, 162, ancho, 56).stroke('#999999');
  documento.font('Helvetica-Bold').fontSize(9).text('Cliente', izq + 10, 168);
  documento.font('Helvetica').fontSize(9);
  documento.text(`Razón social: ${d.receptor.razonSocial}`, izq + 10, 182, { width: ancho - 20 });
  documento.text(d.receptor.cuit ? `CUIT: ${d.receptor.cuit}` : 'CUIT/DNI: No informado', izq + 10, 195);
  documento.text(`Condición IVA: ${CONDICION[d.receptor.condicionIva] ?? d.receptor.condicionIva}`, izq + 200, 195);
  if (d.receptor.domicilio) documento.text(`Domicilio: ${d.receptor.domicilio}`, izq + 10, 207, { width: ancho - 20 });

  // Líneas
  const columnas = discrimina
    ? [{ t: 'Código', x: izq, w: 50 }, { t: 'Producto', x: izq + 54, w: 170 }, { t: 'Cant.', x: izq + 228, w: 36, a: 'right' }, { t: 'Precio neto', x: izq + 268, w: 70, a: 'right' }, { t: 'IVA %', x: izq + 342, w: 38, a: 'right' }, { t: 'Subtotal', x: izq + 384, w: 70, a: 'right' }, { t: 'Subt. c/IVA', x: izq + 458, w: 69, a: 'right' }]
    : [{ t: 'Código', x: izq, w: 60 }, { t: 'Producto', x: izq + 66, w: 250 }, { t: 'Cant.', x: izq + 320, w: 40, a: 'right' }, { t: 'Precio unit.', x: izq + 364, w: 80, a: 'right' }, { t: 'Subtotal', x: izq + 448, w: 79, a: 'right' }];
  let y = 232;
  documento.rect(izq, y, ancho, 16).fill('#eeeeee');
  documento.fillColor('#111318').font('Helvetica-Bold').fontSize(8);
  for (const c of columnas) documento.text(c.t, c.x + 2, y + 4, { width: c.w - 4, align: (c.a as 'right' | undefined) ?? 'left' });
  y += 20;
  documento.font('Helvetica').fontSize(8);
  for (const l of d.lineas) {
    if (y > 640) {
      documento.addPage();
      y = 40;
    }
    const celdas = discrimina
      ? [l.codigo ?? '', l.nombre, String(l.cantidad), $(l.precioUnitarioNeto), `${String(l.alicuotaIva).replace('.', ',')}`, $(l.subtotalNeto), $(l.subtotal)]
      : [l.codigo ?? '', l.nombre, String(l.cantidad), $(l.precioUnitario), $(l.subtotal)];
    columnas.forEach((c, i) => documento.text(celdas[i]!, c.x + 2, y, { width: c.w - 4, align: (c.a as 'right' | undefined) ?? 'left', lineBreak: false, ellipsis: true }));
    y += 14;
  }

  // Totales
  y = Math.max(y + 10, 640);
  if (y > 700) {
    documento.addPage();
    y = 40;
  }
  const xTot = izq + ancho - 200;
  documento.font('Helvetica').fontSize(9);
  const fila = (etiqueta: string, valor: string, negrita = false): void => {
    documento.font(negrita ? 'Helvetica-Bold' : 'Helvetica').text(etiqueta, xTot, y, { width: 110 }).text(valor, xTot + 100, y, { width: 100, align: 'right' });
    y += 14;
  };
  if (discrimina) {
    fila('Importe neto gravado', $(f.importeNeto));
    for (const i of d.iva) fila(`IVA ${String(i.alicuota).replace('.', ',')} %`, $(i.importe));
  }
  fila('IMPORTE TOTAL', $(f.importeTotal), true);

  // Pie: QR + CAE
  const url = urlDeQr({ fecha: f.fechaEmision!, cuitEmisor: d.emisor.cuit, puntoVenta: f.puntoVenta, tipoComprobante: codigo, numero: f.numero!, importe: f.importeTotal, tipoDocReceptor: d.receptor.cuit ? 80 : 99, nroDocReceptor: d.receptor.cuit ? soloDigitos(d.receptor.cuit) : '0', cae: f.cae! });
  const qr = await QRCode.toBuffer(url, { margin: 0, width: 220, errorCorrectionLevel: 'M' });
  const yPie = 722;
  documento.image(qr, izq, yPie, { width: 84 });
  documento.font('Helvetica-Bold').fontSize(9).text(`CAE Nº: ${f.cae}`, izq + 96, yPie + 10);
  documento.font('Helvetica').text(`Fecha de vencimiento del CAE: ${f.caeVencimiento ? formatearFecha(f.caeVencimiento) : '-'}`, izq + 96, yPie + 24);
  if (d.vencimientoPago) documento.text(`Vencimiento del pago: ${formatearFecha(d.vencimientoPago)}`, izq + 96, yPie + 38);
  documento.fontSize(7).fillColor('#6b7079').text(`Comprobante ${numeroDeComprobante(f.puntoVenta, f.numero!)} · ${f.ambiente === 'produccion' ? 'Autorizado por ARCA' : f.ambiente === 'homologacion' ? 'Emitido en el ambiente de pruebas de ARCA: sin validez fiscal' : 'Emitido con el emisor simulado: sin validez fiscal'}`, izq + 96, yPie + 58, { width: 420 });

  documento.end();
  return terminado;
}
