export { wireNotifications } from "./composition";
export type { NotificationsWiringDeps, WiredNotifications } from "./composition";
export { NotificationsController } from "./interfaces/notifications.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Notification } from "./domain/notification";
export type { NotificationStatusValue } from "./domain/value-objects/notification-status";
export type { NotificationChannelValue } from "./domain/value-objects/notification-channel";
export type { NotificationRepository } from "./domain/notification-repository";
export { CreateNotification } from "./application/create-notification.use-case";
export type {
  CreateNotificationInput,
  NotificationOutput,
} from "./application/create-notification.use-case";
export {
  PrismaNotificationRepository,
  type PrismaNotificationRepositoryDeps,
} from "./infrastructure/prisma-notification-repository";
export type {
  EmailProviderPort,
  SmsProviderPort,
  PushProviderPort,
  WebhookProviderPort,
  ProcessedProviderCallbackStore,
} from "./application/ports";
/** Canonical integration events Notifications publishes (runtime-verified by `notificationsModule`). */
export { NOTIFICATIONS_PUBLISHED_EVENTS } from "./infrastructure/notifications-event-translator";
