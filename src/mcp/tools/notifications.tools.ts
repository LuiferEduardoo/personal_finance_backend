import { z } from 'zod';
import { ApiScope } from '../../common/enums/api-scope.enum';
import { asFilter, id } from './common-schemas';
import { defineTools } from './tool-definition';

const NOTIFICATION_FIELDS = 'id type title body link read readAt createdAt';

export const NOTIFICATION_TOOLS = defineTools([
  {
    name: 'list_notifications',
    description:
      'Lista las notificaciones de la app (presupuestos, cuotas por vencer, correos fallidos, topes tributarios...).',
    inputSchema: {
      unreadOnly: z.boolean().optional(),
      limit: z.number().int().min(1).max(100).optional(),
      offset: z.number().int().min(0).optional(),
    },
    scopes: [ApiScope.NOTIFICATIONS_READ],
    document: `query ($filter: NotificationsFilterInput) {
      notifications(filter: $filter) { ${NOTIFICATION_FIELDS} }
    }`,
    variables: asFilter,
    resultField: 'notifications',
    readOnly: true,
  },
  {
    name: 'mark_notification_read',
    description: 'Marca una notificación como leída (idempotente).',
    inputSchema: { id: id('la notificación') },
    scopes: [ApiScope.NOTIFICATIONS_WRITE],
    document: `mutation ($id: ID!) {
      markNotificationRead(id: $id) { ${NOTIFICATION_FIELDS} }
    }`,
    resultField: 'markNotificationRead',
    readOnly: false,
  },
  {
    name: 'mark_all_notifications_read',
    description:
      'Marca todas las notificaciones como leídas; devuelve cuántas cambiaron.',
    inputSchema: {},
    scopes: [ApiScope.NOTIFICATIONS_WRITE],
    document: `mutation { markAllNotificationsRead }`,
    resultField: 'markAllNotificationsRead',
    readOnly: false,
  },
]);
