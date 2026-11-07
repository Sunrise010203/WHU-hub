import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { DemoAdapter } from './demo';
import { GiteaAdapter } from './gitea';
import { PortalError, type Identity } from './domain';
import { NotificationContext, type NotificationAccess } from './notifications';

export function notificationRoutes(app: FastifyInstance, adapter: GiteaAdapter | DemoAdapter, options: { enabled: boolean; current(request: FastifyRequest): Promise<Identity>; access(request: FastifyRequest, id: number): ReturnType<NotificationAccess> }) {
  app.get('/api/portal/v1/notifications', async request => {
    await options.current(request);
    if (!options.enabled) throw new PortalError(503, 'NOTIFICATIONS_DISABLED', '当前环境未开放通知收件箱。');
    if (!(adapter instanceof GiteaAdapter)) throw new PortalError(422, 'UNSUPPORTED_NOTIFICATIONS', '演示环境不模拟真实通知。');
    if (request.body !== undefined || Number(request.headers['content-length'] || 0) > 0 || request.headers['transfer-encoding'] !== undefined) throw new PortalError(400, 'INVALID_NOTIFICATION_REQUEST', '通知读取不接受请求正文。');
    return NotificationContext.list(adapter, () => options.current(request), id => options.access(request, id), request.query);
  });
}
