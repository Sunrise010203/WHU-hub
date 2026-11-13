import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { NotificationContext, type NotificationAccess } from './notifications';
import { markNotificationRead } from './notification-write';
import { notificationUnreadCount } from './notification-count';

export function notificationRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { enabled: boolean; writeEnabled?: boolean; countEnabled?: boolean; current(request: FastifyRequest): Promise<Identity>; access(request: FastifyRequest, id: number): ReturnType<NotificationAccess> }) {
  app.get('/api/portal/v1/notifications/unread-count', async request => {
    await options.current(request);
    if (!options.enabled || !options.countEnabled) throw new PortalError(503, 'NOTIFICATION_COUNT_DISABLED', '当前环境未开放未读统计。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_NOTIFICATIONS', '演示环境不模拟真实通知。');
    if (Object.keys(request.query as object).length || request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined) throw new PortalError(400, 'INVALID_NOTIFICATION_REQUEST', '未读统计不接受参数或正文。');
    return notificationUnreadCount(adapter, () => options.current(request), id => options.access(request, id));
  });
  app.get('/api/portal/v1/notifications', async request => {
    await options.current(request);
    if (!options.enabled) throw new PortalError(503, 'NOTIFICATIONS_DISABLED', '当前环境未开放通知收件箱。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_NOTIFICATIONS', '演示环境不模拟真实通知。');
    if (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined) throw new PortalError(400, 'INVALID_NOTIFICATION_REQUEST', '通知读取不接受请求正文。');
    return NotificationContext.list(adapter, () => options.current(request), id => options.access(request, id), request.query);
  });
  app.post('/api/portal/v1/notifications/:id/read', { bodyLimit: 32 * 1024 }, async request => {
    await options.current(request);
    if (!options.enabled || !options.writeEnabled) throw new PortalError(503, 'NOTIFICATION_WRITE_DISABLED', '当前环境未开放通知已读写入。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_NOTIFICATIONS', '演示环境不模拟真实通知。');
    const id = (request.params as { id: string }).id;
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) || Object.keys(request.query as object).length) throw new PortalError(400, 'INVALID_NOTIFICATION_REQUEST', '通知编号或参数无效。');
    return markNotificationRead(adapter, () => options.current(request), id => options.access(request, id), Number(id), request.body);
  });
}
