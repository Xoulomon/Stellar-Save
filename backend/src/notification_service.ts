import sgMail from '@sendgrid/mail';

import { config } from '../../config';
import { logger } from '../../logger';
import { prisma } from '../../prisma_client';
import { createPushProvider } from '../../push_provider';
import { runInTransaction } from './transaction';

import type { PushProvider } from '../../push_provider';

export interface TemplateRecord {
  templateType: 'email' | 'push';
  subject?: string | null;
  htmlContent: string;
  textContent: string;
}

export interface RenderedTemplate {
  subject: string;
  htmlContent: string;
  textContent: string;
}

/**
 * Isolates template lookup and rendering from notification sending logic.
 */
export interface TemplateManager {
  getTemplate(templateId: string, type: TemplateRecord['templateType']): Promise<TemplateRecord>;
  render(template: string, data: Record<string, unknown>): string;
}

export function renderSharedTemplate(template: string, data: Record<string, unknown>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_placeholder, key: string) => String(data[key] ?? ''));
}

function resolveTemplate(
  template: TemplateRecord | null,
  type: TemplateRecord['templateType'],
  templateId: string
): TemplateRecord {
  if (!template || template.templateType !== type) {
    throw new Error(`Notification template not found: ${templateId}`);
  }
  return template;
}

/**
 * DB-backed template manager (default production implementation).
 */
export class DbTemplateManager implements TemplateManager {
  constructor(private readonly db: NotificationDb) {}

  async getTemplate(
    templateId: string,
    type: TemplateRecord['templateType']
  ): Promise<TemplateRecord> {
    const template = await this.db.notificationTemplate.findUnique({
      where: { templateKey: templateId },
    });
    return resolveTemplate(template as TemplateRecord | null, type, templateId);
  }

  render(template: string, data: Record<string, unknown>): string {
    return renderSharedTemplate(template, data);
  }
}

/**
 * In-memory template manager intended for tests.
 */
export class InMemoryTemplateManager implements TemplateManager {
  private readonly templates = new Map<string, TemplateRecord>();

  constructor(initial: Record<string, TemplateRecord> = {}) {
    for (const [key, record] of Object.entries(initial)) {
      this.templates.set(key, record);
    }
  }

  setTemplate(templateId: string, record: TemplateRecord): void {
    this.templates.set(templateId, record);
  }

  async getTemplate(
    templateId: string,
    type: TemplateRecord['templateType']
  ): Promise<TemplateRecord> {
    return resolveTemplate(this.templates.get(templateId) ?? null, type, templateId);
  }

  render(template: string, data: Record<string, unknown>): string {
    return renderSharedTemplate(template, data);
  }
}

/**
 * Channel-agnostic notification provider abstraction.
 */
export interface NotificationProvider {
  readonly channel: 'email' | 'push';
  readonly name: string;
  send(recipient: string, payload: ProviderPayload): Promise<string>;
}

export interface ProviderPayload {
  subject?: string;
  title?: string;
  body?: string;
  html?: string;
  text?: string;
  data?: Record<string, unknown>;
}

export interface EmailProviderConfig {
  apiKey: string;
  fromEmail: string;
  replyTo?: string;
}

export interface EmailProviderDeps {
  config: EmailProviderConfig;
  log: NonNullable<NotificationServiceDeps['logger']>;
}

/**
 * Email provider adapter wrapping SendGrid.
 */
export class EmailProvider implements NotificationProvider {
  readonly channel = 'email' as const;
  readonly name = 'sendgrid';
  private readonly apiKey: string;
  private readonly emailConfig: EmailProviderConfig;
  private readonly log: NonNullable<NotificationServiceDeps['logger']>;

  constructor(deps: EmailProviderDeps) {
    this.apiKey = deps.config.apiKey;
    this.emailConfig = deps.config;
    this.log = deps.log;
    if (this.apiKey) {
      sgMail.setApiKey(this.apiKey);
    }
  }

  isConfigured(): boolean {
    return !!this.apiKey;
  }

  async send(recipient: string, payload: ProviderPayload): Promise<string> {
    if (!this.apiKey) {
      this.log.warn('SendGrid API key not configured. Email would be sent to:', recipient);
      return 'no-provider';
    }

    const [response] = await sgMail.send({
      to: recipient,
      from: this.emailConfig.fromEmail,
      subject: payload.subject ?? '',
      html: payload.html ?? '',
      text: payload.text ?? '',
      replyTo: this.emailConfig.replyTo,
    });

    return response.headers['x-message-id'] || 'sent';
  }
}

/**
 * Push provider adapter wrapping the existing PushProvider.
 */
export class PushNotificationProvider implements NotificationProvider {
  readonly channel = 'push' as const;
  readonly name: string;

  constructor(private readonly pushProvider: PushProvider) {
    this.name = pushProvider.name;
  }

  async send(recipient: string, payload: ProviderPayload): Promise<string> {
    return this.pushProvider.send(recipient, {
      title: payload.title ?? '',
      body: payload.body ?? '',
      data: payload.data ?? {},
    });
  }
}

/**
 * Notification Service
 * Handles sending email and push notifications for Stellar-Save
 * Integrates with SendGrid for email and Firebase/OneSignal for push notifications
 *
 * Refactored for dependency injection (Issue #1701):
 * - DB client, config, and logger are now accepted via constructor deps
 * - Consuming code passes production instances; tests pass lightweight mocks
 *
 * Push sending is delegated to a PushProvider (Issue #1872).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- notification and notificationQueue models pending Prisma migration
export type NotificationDb = any;

export interface NotificationServiceDeps {
  db?: NotificationDb;
  config?: {
    sendgrid: { apiKey: string; fromEmail: string; replyTo?: string };
    push: {
      firebase: { projectId?: string; serviceAccount?: string };
      oneSignal?: { appId?: string; apiKey?: string };
    };
  };
  logger?: {
    info: (...args: unknown[]) => void;
    warn: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
    debug: (...args: unknown[]) => void;
  };
  pushProvider?: PushProvider;
  emailProvider?: NotificationProvider;
  pushNotificationProvider?: NotificationProvider;
  templateManager?: TemplateManager;
}

export class NotificationService {
  private readonly emailProvider: NotificationProvider;
  private readonly pushNotificationProvider: NotificationProvider;
  private readonly templateManager: TemplateManager;
  private readonly db: NotificationDb;
  private readonly log: NonNullable<NotificationServiceDeps['logger']>;

  constructor(deps?: NotificationServiceDeps) {
    const resolvedDeps = {
      db: deps?.db ?? (prisma as NotificationDb),
      config: deps?.config ?? config,
      logger: deps?.logger ?? logger,
    };

    this.db = resolvedDeps.db;
    this.log = resolvedDeps.logger;

    this.emailProvider =
      deps?.emailProvider ?? new EmailProvider({ config: resolvedDeps.config.sendgrid, log: this.log });

    const pushConfig = resolvedDeps.config.push;
    const oneSignal = 'onesignal' in pushConfig ? pushConfig.onesignal : pushConfig.oneSignal;
    const pushProvider =
      deps?.pushProvider ??
      createPushProvider(
        {
          firebase: pushConfig.firebase,
          oneSignal,
        },
        this.log
      );
    this.pushNotificationProvider =
      deps?.pushNotificationProvider ?? new PushNotificationProvider(pushProvider);

    this.templateManager = deps?.templateManager ?? new DbTemplateManager(this.db);
  }

  /**
   * Send an email notification
   */
  async sendEmail(
    to: string,
    templateId: string,
    templateData: Record<string, unknown>,
    subject: string
  ): Promise<string> {
    try {
      const resolved = await this.templateManager.getTemplate(templateId, 'email');

      // Render template with data via shared template layer
      const htmlContent = renderSharedTemplate(resolved.htmlContent, templateData);
      const finalSubject = renderSharedTemplate(subject || resolved.subject || '', templateData);

      if (!this.sendgridApiKey) {
        this.log.warn('SendGrid API key not configured; email not sent', { templateId });
        return 'no-provider';
      }

      const messageId = await this.emailProvider.send(to, {
        subject: finalSubject,
        html: htmlContent,
        text: textContent,
      });

      this.log.info('Email sent', { templateId, messageId });

      await this.recordNotification({
        userId: (templateData.userId as string) || 'unknown',
        templateId,
        notificationType: 'email',
        recipient: to,
        subject: finalSubject,
        renderedContent: htmlContent,
        metadata: templateData,
        externalId: messageId,
        status: 'sent',
        sentAt: new Date(),
      });

      return messageId;
    } catch (error) {
      this.log.error('Failed to send email notification', { templateId, error });

      // Record failed notification
      await this.recordNotification({
        userId: (templateData.userId as string) || 'unknown',
        templateId,
        notificationType: 'email',
        recipient: to,
        subject: subject || '',
        renderedContent: '',
        metadata: templateData,
        status: 'failed',
        failureReason: String(error),
      });

      throw error;
    }
  }

  /**
   * Send a push notification
   */
  async sendPushNotification(
    deviceToken: string,
    templateId: string,
    templateData: Record<string, unknown>,
    title: string,
    body: string
  ): Promise<string> {
    try {
      const resolved = await this.templateManager.getTemplate(templateId, 'push');

      const renderedContent = this.templateManager.render(resolved.htmlContent, templateData);
      const finalTitle = this.templateManager.render(title, templateData);
      const finalBody = this.templateManager.render(body, templateData);

      const messageId = await this.pushNotificationProvider.send(deviceToken, {
        title: finalTitle,
        body: finalBody,
        data: { templateId, ...templateData },
      });

      this.log.info('Push notification sent', { templateId, messageId });

      await this.recordNotification({
        userId: (templateData.userId as string) || 'unknown',
        templateId,
        notificationType: 'push',
        recipient: deviceToken,
        renderedContent,
        metadata: templateData,
        externalId: messageId,
        status: 'sent',
        sentAt: new Date(),
      });

      return messageId;
    } catch (error) {
      this.log.error('Failed to send push notification', { templateId, error });

      await this.recordNotification({
        userId: (templateData.userId as string) || 'unknown',
        templateId,
        notificationType: 'push',
        recipient: deviceToken,
        renderedContent: '',
        metadata: templateData,
        status: 'failed',
        failureReason: String(error),
      });

      throw error;
    }
  }

  /**
   * Queue a notification for later sending
   */
  async queueNotification(
    userId: string,
    templateKey: string,
    recipient: string,
    templateData: Record<string, unknown>,
    notificationType: 'email' | 'push',
    priority: number = 0,
    scheduledFor?: Date
  ): Promise<string> {
    const notificationQueue = await this.db.notificationQueue.create({
      data: {
        userId,
        templateKey,
        recipient,
        templateData,
        notificationType,
        priority,
        scheduledFor: scheduledFor || new Date(),
      },
    });

    this.log.info('Notification queued', {
      notificationId: notificationQueue.id,
      userId,
      templateKey,
      notificationType,
    });

    return notificationQueue.id;
  }

  /**
   * Process queued notifications
   */
  async processQueuedNotifications(batchSize: number = 100): Promise<number> {
    try {
      const pendingNotifications = await this.db.notificationQueue.findMany({
        where: {
          status: 'pending',
          scheduledFor: { lte: new Date() },
        },
        orderBy: [{ priority: 'desc' }, { scheduledFor: 'asc' }],
        take: batchSize,
      });

      let processedCount = 0;
      for (const notification of pendingNotifications) {
        try {
          await runInTransaction(this.db, async (tx) => {
            await tx.notificationQueue.update({
              where: { id: notification.id },
              data: { status: 'processing' },
            });

            const templateData = notification.templateData as Record<string, unknown>;
            if (notification.notificationType === 'email') {
              await this.sendEmail(
                notification.recipient,
                notification.templateKey,
                templateData,
                String(templateData.subject ?? '')
              );
            } else if (notification.notificationType === 'push') {
              await this.sendPushNotification(
                notification.recipient,
                notification.templateKey,
                templateData,
                String(templateData.title ?? 'Stellar Save'),
                String(templateData.body ?? '')
              );
            }

            await tx.notificationQueue.update({
              where: { id: notification.id },
              data: { status: 'completed', processedAt: new Date() },
            });
          });
          processedCount += 1;
        } catch (error) {
          this.log.error('Failed to process notification', { notificationId: notification.id, error });
          await this.db.notificationQueue.update({
            where: { id: notification.id },
            data: { status: 'failed' },
          });
        }
      }

      return processedCount;
    } catch (error) {
      this.log.error('Error processing queued notifications', error);
      throw error;
    }
  }

  private async recordNotification(data: {
    userId: string;
    templateId: string;
    notificationType: string;
    recipient: string;
    subject?: string;
    renderedContent: string;
    metadata?: Record<string, unknown>;
    externalId?: string;
    status: string;
    failureReason?: string;
    sentAt?: Date;
  }): Promise<void> {
    await runInTransaction(this.db, async (tx) => {
      await tx.notification.create({
        data: {
          ...data,
          metadata: data.metadata ?? {},
        },
      });
    });
  }

  async getNotificationHistory(userId: string, limit: number = 20): Promise<unknown[]> {
    return this.db.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  async getNotificationStats(): Promise<{
    totalSent: number;
    totalFailed: number;
    totalPending: number;
    byType: Record<string, number>;
  }> {
    const [totalSent, totalFailed, totalPending, queue] = await Promise.all([
      this.db.notification.count({ where: { status: 'sent' } }),
      this.db.notification.count({ where: { status: 'failed' } }),
      this.db.notificationQueue.count({ where: { status: 'pending' } }),
      this.db.notificationQueue.findMany({ select: { notificationType: true } }),
    ]);

    const byType: Record<string, number> = {};
    for (const item of queue) {
      byType[item.notificationType] = (byType[item.notificationType] ?? 0) + 1;
    }

    return { totalSent, totalFailed, totalPending, byType };
  }

  async cleanupOldNotifications(daysToRetain: number = 90): Promise<number> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysToRetain);

    const result = await runInTransaction(this.db, async (tx) => {
      const deleted = await tx.notification.deleteMany({
        where: { createdAt: { lt: cutoffDate } },
      });
      await tx.notificationQueue.deleteMany({
        where: { status: 'completed', processedAt: { lt: cutoffDate } },
      });
      return deleted;
    });

    this.log.info('Cleaned up old notifications', { count: result.count });
    return result.count;
  }
}

export const notificationService = new NotificationService();
