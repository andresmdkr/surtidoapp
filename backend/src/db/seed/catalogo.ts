/**
 * Catálogo de ejemplo de una distribuidora de kioscos. Los precios son aproximados, por unidad de
 * venta (caja, pack, display…) y con IVA incluido. Las alícuotas son de ejemplo, no una validación
 * fiscal.
 */

export type UnidadVenta = 'unidad' | 'caja' | 'bulto' | 'pack' | 'display';

export interface ProductoSemilla {
  categoria: string;
  codigo: string;
  nombre: string;
  unidadVenta: UnidadVenta;
  unidadesPorBulto: number;
  precio: number; // pesos, IVA incluido
  alicuotaIva: number;
  stockMinimo: number;
  /** 1 (se vende poco) a 5 (rota mucho): pondera la elección en los pedidos. */
  popularidad: number;
}

export const CATEGORIAS = [
  'Yerbas e infusiones',
  'Bebidas',
  'Galletitas y alfajores',
  'Golosinas y chicles',
  'Snacks',
  'Cigarrillos y tabaco',
  'Almacén',
  'Limpieza',
  'Higiene personal',
] as const;

type Categoria = (typeof CATEGORIAS)[number];

const PREFIJOS: Record<Categoria, string> = {
  'Yerbas e infusiones': 'YER',
  Bebidas: 'BEB',
  'Galletitas y alfajores': 'GAL',
  'Golosinas y chicles': 'GOL',
  Snacks: 'SNA',
  'Cigarrillos y tabaco': 'CIG',
  Almacén: 'ALM',
  Limpieza: 'LIM',
  'Higiene personal': 'HIG',
};

// [nombre, unidadVenta, unidadesPorBulto, precio, popularidad, stockMínimo, alícuota (opcional)]
type Fila = [string, UnidadVenta, number, number, number, number, number?];

const FILAS: Record<Categoria, Fila[]> = {
  'Yerbas e infusiones': [
    ['Yerba mate Playadito 1 kg', 'caja', 10, 62000, 5, 12],
    ['Yerba mate Taragüí 1 kg', 'caja', 10, 66000, 5, 12],
    ['Yerba mate Rosamonte 1 kg', 'caja', 10, 68000, 4, 10],
    ['Yerba mate Amanda 1 kg', 'caja', 10, 64000, 4, 10],
    ['Yerba mate Unión 500 g', 'caja', 20, 70000, 3, 8],
    ['Yerba mate Cruz de Malta 500 g', 'caja', 20, 64000, 3, 8],
    ['Yerba mate La Merced 500 g', 'caja', 20, 76000, 2, 6],
    ['Mate cocido Taragüí 25 saquitos', 'caja', 24, 36000, 3, 6],
    ['Té La Virginia 25 saquitos', 'caja', 24, 40000, 3, 6],
    ['Café instantáneo Nescafé Dolca 100 g', 'caja', 12, 78000, 2, 5],
    ['Café molido La Morenita 250 g', 'caja', 20, 90000, 2, 4],
  ],
  Bebidas: [
    ['Coca-Cola 2,25 L', 'pack', 6, 24000, 5, 20],
    ['Coca-Cola Zero 2,25 L', 'pack', 6, 24000, 3, 10],
    ['Coca-Cola 500 cc', 'pack', 12, 21000, 5, 20],
    ['Sprite 2,25 L', 'pack', 6, 22500, 3, 10],
    ['Fanta Naranja 2,25 L', 'pack', 6, 22500, 3, 10],
    ['Pepsi 2,25 L', 'pack', 6, 19500, 3, 12],
    ['7UP 2,25 L', 'pack', 6, 19500, 2, 8],
    ['Manaos Cola 2,25 L', 'pack', 6, 12000, 4, 15],
    ['Manaos Lima Limón 2,25 L', 'pack', 6, 12000, 3, 10],
    ['Cunnington Pomelo 2,25 L', 'pack', 6, 13500, 2, 8],
    ['Agua mineral Villavicencio 2 L', 'pack', 6, 12000, 4, 15],
    ['Agua sin gas Ser 2 L', 'pack', 6, 9000, 3, 12],
    ['Agua saborizada Levité Pomelo 1,5 L', 'pack', 6, 15000, 3, 10],
    ['Gatorade Naranja 500 cc', 'pack', 12, 36000, 3, 8],
    ['Powerade Mountain Blast 500 cc', 'pack', 12, 33000, 2, 6],
    ['Jugo Cepita Naranja 1 L', 'caja', 12, 42000, 3, 8],
    ['Jugo Baggio Multifruta 1 L', 'caja', 12, 36000, 2, 8],
    ['Energizante Speed 250 cc', 'pack', 24, 60000, 4, 8],
    ['Energizante Monster Green 473 cc', 'pack', 12, 48000, 3, 6],
    ['Cerveza Quilmes lata 473 cc', 'pack', 24, 44000, 4, 10],
    ['Cerveza Brahma lata 473 cc', 'pack', 24, 40000, 3, 8],
    ['Fernet Branca 750 cc', 'caja', 6, 98000, 3, 6],
  ],
  'Galletitas y alfajores': [
    ['Galletitas Oreo 117 g', 'caja', 20, 32000, 4, 8],
    ['Galletitas Pepitos 119 g', 'caja', 20, 30000, 4, 8],
    ['Galletitas Traviata 303 g', 'bulto', 12, 21600, 3, 8],
    ['Galletitas Criollitas 300 g', 'bulto', 12, 24000, 3, 8],
    ['Galletitas Express crackers 100 g', 'bulto', 24, 26000, 3, 6],
    ['Galletitas Terrabusi Variedad 400 g', 'bulto', 12, 36000, 2, 5],
    ['Galletitas Rumba 112 g', 'bulto', 24, 28000, 2, 5],
    ['Alfajor Jorgito Chocolate', 'caja', 24, 24000, 5, 10],
    ['Alfajor Guaymallén Triple', 'caja', 36, 21000, 5, 12],
    ['Alfajor Cachafaz Maicena', 'caja', 12, 16000, 3, 6],
    ['Alfajor Terrabusi Triple', 'caja', 18, 22000, 3, 6],
    ['Alfajor Capitán del Espacio', 'caja', 24, 28000, 3, 6],
    ['Alfajor Havanna surtido x 6', 'caja', 6, 38000, 1, 3],
  ],
  'Golosinas y chicles': [
    ['Chicles Beldent Menta', 'display', 20, 14000, 4, 8],
    ['Chicles Topline Menta', 'display', 12, 13000, 3, 6],
    ['Caramelos Halls Mentol', 'display', 20, 15000, 3, 6],
    ['Gomitas Mogul ácidas 80 g', 'display', 12, 14400, 3, 6],
    ['Caramelos Sugus Surtido', 'display', 20, 12000, 3, 6],
    ['Bombones Bon o Bon', 'caja', 30, 24000, 4, 8],
    ['Chocolatines Rocklets', 'display', 24, 18000, 3, 6],
    ['Caramelos Media Hora 600 g', 'bulto', 10, 30000, 2, 4],
    ['Chupetines Pico Dulce', 'caja', 50, 16000, 3, 6],
    ['Chicles Bazooka', 'display', 24, 11000, 2, 5],
    ['Chocolate Milka Leger 100 g', 'caja', 18, 46000, 2, 4],
    ['Chocolate Cofler Aireado 55 g', 'caja', 20, 30000, 3, 6],
    ['Turrón Arcor', 'caja', 50, 20000, 3, 6],
    ['Obleas Terrabusi', 'caja', 20, 17000, 2, 4],
  ],
  Snacks: [
    ["Papas fritas Lay's Clásicas 140 g", 'caja', 12, 48000, 4, 6],
    ['Doritos Queso 145 g', 'caja', 12, 50000, 4, 6],
    ['Cheetos Pelotitas 125 g', 'caja', 12, 42000, 3, 5],
    ['Pringles Original 124 g', 'caja', 12, 78000, 2, 4],
    ['Palitos salados Pehuamar 100 g', 'caja', 24, 30000, 3, 6],
    ['Maní salado Pehuamar 120 g', 'caja', 24, 34000, 3, 6],
    ['Chizitos 3 Críticos 150 g', 'caja', 20, 32000, 3, 5],
    ['Mix de frutos secos 100 g', 'caja', 20, 36000, 1, 3],
  ],
  'Cigarrillos y tabaco': [
    ['Cigarrillos Marlboro Box 20', 'caja', 10, 52000, 5, 15],
    ['Cigarrillos Philip Morris Box 20', 'caja', 10, 46000, 5, 15],
    ['Cigarrillos Lucky Strike Box 20', 'caja', 10, 47000, 4, 12],
    ['Cigarrillos Camel Box 20', 'caja', 10, 48000, 3, 10],
    ['Cigarrillos Chesterfield Box 20', 'caja', 10, 36000, 4, 12],
    ['Cigarrillos Jockey Club Box 20', 'caja', 10, 30000, 3, 10],
    ['Cigarrillos Red Point Box 20', 'caja', 10, 28000, 3, 10],
    ['Cigarrillos Parisiennes 20', 'caja', 10, 33000, 2, 8],
    ['Cigarrillos Pall Mall Box 20', 'caja', 10, 40000, 2, 8],
    ['Papel de armar OCB', 'caja', 50, 38000, 3, 4],
    ['Encendedor Bic', 'caja', 50, 70000, 4, 5],
  ],
  Almacén: [
    ['Azúcar Ledesma 1 kg', 'bulto', 10, 17000, 4, 8],
    ['Aceite de girasol Cocinero 900 cc', 'caja', 12, 36000, 3, 6],
    ['Arroz Gallo Oro 1 kg', 'bulto', 10, 20000, 3, 6],
    ['Fideos Matarazzo Spaghetti 500 g', 'bulto', 12, 17000, 3, 8],
    ['Fideos Lucchetti Tirabuzón 500 g', 'bulto', 12, 17500, 3, 8],
    ['Harina Pureza 000 1 kg', 'bulto', 10, 11000, 3, 6],
    ['Sal fina Celusal 500 g', 'bulto', 12, 7500, 2, 4],
    ['Puré de tomate Arcor 520 g', 'caja', 12, 12000, 3, 6],
    ['Arvejas Arcor 300 g', 'caja', 12, 13000, 2, 4],
    ['Atún Gomes da Costa 170 g', 'caja', 24, 78000, 2, 4],
    ['Mayonesa Hellmann\'s 237 g', 'caja', 12, 24000, 2, 4],
    ['Caldo Knorr Gallina 12 cubos', 'caja', 12, 19000, 3, 5],
    ['Gelatina Royal 25 g', 'caja', 24, 15000, 2, 4],
    ['Leche entera La Serenísima larga vida 1 L', 'pack', 12, 22000, 4, 10, 10.5],
    ['Galletitas de agua Don Satur 200 g', 'bulto', 18, 25000, 2, 5],
    ['Pan lactal Bimbo 350 g', 'bulto', 10, 32000, 2, 4, 10.5],
  ],
  Limpieza: [
    ['Lavandina Ayudín 1 L', 'pack', 12, 14400, 3, 6],
    ['Detergente Magistral Limón 500 cc', 'caja', 12, 30000, 3, 6],
    ['Jabón en polvo Skip 800 g', 'caja', 10, 52000, 2, 4],
    ['Jabón en polvo Ariel 800 g', 'caja', 10, 56000, 2, 4],
    ['Limpiador Cif crema 500 cc', 'caja', 12, 42000, 2, 4],
    ['Esponja Scotch-Brite', 'caja', 24, 26000, 2, 4],
    ['Suavizante Vivere 900 cc', 'caja', 8, 40000, 2, 4],
    ['Desodorante de ambiente Poett 360 cc', 'caja', 12, 38000, 1, 3],
    ['Trapo de piso', 'bulto', 12, 14000, 1, 3],
    ['Bolsas de residuos 50 x 70 cm', 'bulto', 20, 22000, 2, 4],
  ],
  'Higiene personal': [
    ['Papel higiénico Higienol 30 m x 4 rollos', 'bulto', 10, 44000, 4, 8],
    ['Rollo de cocina Sussex x 3', 'bulto', 10, 36000, 2, 4],
    ['Pasta dental Colgate Total 90 g', 'caja', 12, 33000, 3, 5],
    ['Shampoo Sedal 340 ml', 'caja', 12, 52000, 2, 4],
    ['Jabón de tocador Rexona', 'caja', 24, 26000, 2, 4],
    ['Desodorante Rexona aerosol', 'caja', 12, 58000, 2, 4],
    ['Toallitas Always x 8', 'caja', 24, 46000, 2, 4],
    ['Pañuelos descartables Elite x 6', 'caja', 24, 21000, 2, 4],
    ['Cepillo dental Colgate', 'caja', 24, 34000, 1, 3],
    ['Preservativos Prime x 3', 'display', 24, 30000, 2, 4],
  ],
};

export function construirCatalogo(): ProductoSemilla[] {
  const productos: ProductoSemilla[] = [];
  for (const categoria of CATEGORIAS) {
    FILAS[categoria].forEach((fila, indice) => {
      const [nombre, unidadVenta, unidadesPorBulto, precio, popularidad, stockMinimo, alicuota] = fila;
      productos.push({
        categoria,
        codigo: `${PREFIJOS[categoria]}-${String(indice + 1).padStart(3, '0')}`,
        nombre,
        unidadVenta,
        unidadesPorBulto,
        precio,
        alicuotaIva: alicuota ?? 21,
        stockMinimo,
        popularidad,
      });
    });
  }
  return productos;
}
