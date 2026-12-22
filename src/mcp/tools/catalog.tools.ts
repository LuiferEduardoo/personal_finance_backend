import { z } from 'zod';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { id } from './common-schemas';
import { defineTools } from './tool-definition';

// categorías, artículos, productos e inventario
export const CATALOG_TOOLS = defineTools([
  {
    name: 'list_categories',
    description:
      'Lista las categorías (propias y del sistema). parentId indica la categoría padre.',
    inputSchema: {
      kind: z
        .enum(['EXPENSE', 'INCOME'])
        .optional()
        .describe('Solo de gasto o de ingreso'),
    },
    scopes: [ApiScope.CATEGORIES_READ],
    document: `query ($kind: TransactionKind) {
      categories(kind: $kind) { id name kind parentId isActive userId }
    }`,
    resultField: 'categories',
    readOnly: true,
  },
  {
    name: 'list_articles',
    description:
      'Lista el catálogo de artículos (productos, servicios u otros), con búsqueda por nombre.',
    inputSchema: {
      search: z.string().optional(),
      type: z.enum(['PRODUCT', 'SERVICE', 'OTHER']).optional(),
      includeInactive: z.boolean().optional(),
    },
    scopes: [ApiScope.ARTICLES_READ],
    document: `query ($search: String, $type: ArticleType, $includeInactive: Boolean) {
      articles(search: $search, type: $type, includeInactive: $includeInactive) {
        id name type brand unit categoryId barcode isActive
        category { id name }
      }
    }`,
    resultField: 'articles',
    readOnly: true,
  },
  {
    name: 'list_products',
    description:
      'Lista los productos del inventario (artículos tipo PRODUCT) e indica si hay existencias (inStock).',
    inputSchema: {
      search: z.string().optional(),
      includeInactive: z.boolean().optional(),
    },
    scopes: [ApiScope.PRODUCTS_READ],
    document: `query ($search: String, $includeInactive: Boolean) {
      products(search: $search, includeInactive: $includeInactive) {
        id name brand unit categoryId isConsumable inStock
      }
    }`,
    resultField: 'products',
    readOnly: true,
  },
  {
    name: 'get_product_stats',
    description:
      'Estadísticas de consumo por producto: precio promedio, duración promedio y fecha estimada de agotamiento.',
    inputSchema: {},
    scopes: [ApiScope.PRODUCTS_READ],
    document: `query {
      productStats {
        articleId name avgUnitPrice avgDaysLasted minDaysLasted
        maxDaysLasted closedCycles lastPurchasedOn estimatedDepletionDate
      }
    }`,
    resultField: 'productStats',
    readOnly: true,
  },
  {
    name: 'list_product_purchases',
    description:
      'Lista las compras registradas en el inventario, opcionalmente de un producto.',
    inputSchema: { articleId: id('el producto').optional() },
    scopes: [ApiScope.INVENTORY_READ],
    document: `query ($articleId: ID) {
      productPurchases(articleId: $articleId) {
        id articleId purchasedOn quantity unitPrice totalPrice discount store expenseId
      }
    }`,
    resultField: 'productPurchases',
    readOnly: true,
  },
]);
