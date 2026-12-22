import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  AllotmentStatus,
  DevicePlatform,
  NotificationDeliveryStatus,
  NotificationType,
  Prisma,
} from '@prisma/client';
import * as crypto from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../auth/email.service';
import { PushService } from './push.service';
import { RegisterDeviceDto } from './dto/register-device.dto';
import { UpdateNotificationPreferencesDto } from './dto/update-preferences.dto';

export interface AllotmentOutcomeEntry {
  savedPanId: string;
  displayLabel: string; // Holder label or "PAN #N" — never raw or masked PAN
  status: 'ALLOTTED' | 'NOT_ALLOTTED';
  allottedQuantity: number | null;
  isCorrection?: boolean;
}

export interface CreateNotificationInput {
  userId: string;
  ipoId?: string | null;
  ipoName?: string;
  dedupeKey: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, string>;
}

/**
 * Formats privacy-safe allotment notification copy using only holder labels
 * (or generic ordinals such as "PAN #1"). Never includes raw or masked PANs.
 */
export function buildAllotmentNotificationContent(
  ipoName: string,
  entries: AllotmentOutcomeEntry[],
): { type: NotificationType; title: string; body: string } {
  const allotted = entries.filter((e) => e.status === 'ALLOTTED');
  const notAllotted = entries.filter((e) => e.status === 'NOT_ALLOTTED');
  const hasCorrection = allotted.some((e) => e.isCorrection);

  const shareText = (entry: AllotmentOutcomeEntry) => {
    const qty = entry.allottedQuantity;
    if (qty != null && qty > 0) {
      return `${qty} share${qty === 1 ? '' : 's'} allotted`;
    }
    return 'Allotted';
  };

  if (entries.length === 1) {
    const only = entries[0];
    if (only.status === 'ALLOTTED') {
      return {
        type: NotificationType.ALLOTMENT_ALLOTTED,
        title: hasCorrection ? `${ipoName} — Allotment Updated` : `${ipoName} — Allotted`,
        body: hasCorrection
          ? `Good news! ${only.displayLabel}: ${shareText(only)}.`
          : `${only.displayLabel}: ${shareText(only)}.`,
      };
    }
    return {
      type: NotificationType.ALLOTMENT_NOT_ALLOTTED,
      title: `${ipoName} — Not Allotted`,
      body: `${only.displayLabel}: No shares allotted.`,
    };
  }

  if (allotted.length > 0 && notAllotted.length > 0) {
    const parts = entries.map((e) =>
      e.status === 'ALLOTTED'
        ? `${e.displayLabel}: ${e.allottedQuantity && e.allottedQuantity > 0 ? `${e.allottedQuantity} shares` : 'Allotted'}`
        : `${e.displayLabel}: Not allotted`,
    );
    return {
      type: NotificationType.ALLOTMENT_MIXED,
      title: hasCorrection
        ? `${ipoName} — Allotment Updated (${allotted.length}/${entries.length})`
        : `${ipoName} — ${allotted.length} of ${entries.length} PANs Allotted`,
      body: parts.join(' • '),
    };
  }

  if (allotted.length > 0) {
    const parts = allotted.map((e) =>
      `${e.displayLabel}: ${e.allottedQuantity && e.allottedQuantity > 0 ? `${e.allottedQuantity} shares` : 'Allotted'}`,
    );
    return {
      type: NotificationType.ALLOTMENT_ALLOTTED,
      title: hasCorrection
        ? `${ipoName} — Allotment Updated`
        : `${ipoName} — All ${allotted.length} PANs Allotted`,
      body: parts.join(' • '),
    };
  }

  return {
    type: NotificationType.ALLOTMENT_NOT_ALLOTTED,
    title: `${ipoName} — Not Allotted`,
    body: `No shares allotted for ${notAllotted.map((e) => e.displayLabel).join(', ')}.`,
  };
}

export function buildDedupeKey(
  userId: string,
  ipoId: string,
  entries: AllotmentOutcomeEntry[],
): string {
  const sig = entries
    .map((e) => `${e.savedPanId}:${e.status}:${e.allottedQuantity ?? ''}:${e.isCorrection ? 'c' : ''}`)
    .sort()
    .join('|');
  const hash = crypto.createHash('sha256').update(sig).digest('hex').slice(0, 16);
  return `ipo-allot:${userId}:${ipoId}:${hash}`;
}

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly pushService: PushService,
    private readonly emailService: EmailService,
  ) {}

  async registerDevice(userId: string, dto: RegisterDeviceDto) {
    const token = dto.token.trim();
    const now = new Date();
    const device = await this.prisma.deviceToken.upsert({
      where: { token },
      create: {
        userId,
        token,
        platform: dto.platform ?? DevicePlatform.ANDROID,
        deviceLabel: dto.deviceLabel?.trim() || null,
        isActive: true,
        lastSeenAt: now,
      },
      update: {
        userId,
        platform: dto.platform ?? DevicePlatform.ANDROID,
        deviceLabel: dto.deviceLabel?.trim() || undefined,
        isActive: true,
        lastSeenAt: now,
      },
      select: {
        id: true,
        platform: true,
        deviceLabel: true,
        isActive: true,
        lastSeenAt: true,
      },
    });
    return { success: true, device };
  }

  async unregisterDevice(userId: string, rawToken: string) {
    const token = rawToken.trim();
    await this.prisma.deviceToken.updateMany({
      where: { userId, token },
      data: { isActive: false },
    });
    return { success: true };
  }

  async getPreferences(userId: string) {
    const [user, activeDevices] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          pushNotificationsEnabled: true,
          emailNotificationsEnabled: true,
        },
      }),
      this.prisma.deviceToken.count({ where: { userId, isActive: true } }),
    ]);
    if (!user) throw new NotFoundException('User not found');
    return {
      pushNotificationsEnabled: user.pushNotificationsEnabled,
      emailNotificationsEnabled: user.emailNotificationsEnabled,
      pushConfigured: this.pushService.isConfigured(),
      emailConfigured: this.emailService.isConfigured(),
      activeDeviceCount: activeDevices,
    };
  }

  async updatePreferences(userId: string, dto: UpdateNotificationPreferencesDto) {
    const data: Prisma.UserUpdateInput = {};
    if (dto.pushNotificationsEnabled !== undefined) {
      data.pushNotificationsEnabled = dto.pushNotificationsEnabled;
    }
    if (dto.emailNotificationsEnabled !== undefined) {
      data.emailNotificationsEnabled = dto.emailNotificationsEnabled;
    }
    const updated = await this.prisma.user.update({
      where: { id: userId },
      data,
      select: {
        pushNotificationsEnabled: true,
        emailNotificationsEnabled: true,
      },
    });
    return {
      ...updated,
      pushConfigured: this.pushService.isConfigured(),
      emailConfigured: this.emailService.isConfigured(),
    };
  }

  async listNotifications(userId: string, limit = 50) {
    const take = Math.max(1, Math.min(100, limit));
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take,
        select: {
          id: true,
          ipoId: true,
          type: true,
          title: true,
          body: true,
          data: true,
          readAt: true,
          pushStatus: true,
          emailStatus: true,
          createdAt: true,
        },
      }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { items, unreadCount };
  }

  async getUnreadCount(userId: string) {
    const unreadCount = await this.prisma.notification.count({
      where: { userId, readAt: null },
    });
    return { unreadCount };
  }

  async markRead(userId: string, notificationId: string) {
    const existing = await this.prisma.notification.findFirst({
      where: { id: notificationId, userId },
      select: { id: true, readAt: true },
    });
    if (!existing) throw new NotFoundException('Notification not found');
    if (!existing.readAt) {
      await this.prisma.notification.update({
        where: { id: existing.id },
        data: { readAt: new Date() },
      });
    }
    return { success: true };
  }

  async markAllRead(userId: string) {
    await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { success: true };
  }

  /**
   * Persist a Notification row inside an existing transaction (or standalone)
   * using dedupeKey for strict idempotency. Returns the created row or null if
   * it already existed.
   */
  async createRecord(
    input: CreateNotificationInput,
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<{ id: string } | null> {
    try {
      const created = await db.notification.create({
        data: {
          userId: input.userId,
          ipoId: input.ipoId ?? null,
          dedupeKey: input.dedupeKey,
          type: input.type,
          title: input.title,
          body: input.body,
          data: (input.data ?? {}) as Prisma.InputJsonValue,
          pushStatus: NotificationDeliveryStatus.PENDING,
          emailStatus: NotificationDeliveryStatus.PENDING,
        },
        select: { id: true },
      });
      return created;
    } catch (err: any) {
      if (err?.code === 'P2002') {
        return null;
      }
      throw err;
    }
  }

  /**
   * Deliver an already-persisted Notification over FCM push and/or email.
   * Preserves channels already marked SENT so retries never double-send.
   * Call outside DB advisory locks so slow network requests never block users.
   */
  async deliverNotification(
    notificationId: string,
    params: {
      userId: string;
      title: string;
      body: string;
      ipoName?: string;
      data?: Record<string, string>;
    },
    existing?: {
      pushStatus?: NotificationDeliveryStatus;
      emailStatus?: NotificationDeliveryStatus;
    },
  ): Promise<{ pushStatus: NotificationDeliveryStatus; emailStatus: NotificationDeliveryStatus }> {
    const user = await this.prisma.user.findUnique({
      where: { id: params.userId },
      select: {
        email: true,
        fullName: true,
        pushNotificationsEnabled: true,
        emailNotificationsEnabled: true,
      },
    });
    if (!user) {
      return {
        pushStatus: NotificationDeliveryStatus.SKIPPED,
        emailStatus: NotificationDeliveryStatus.SKIPPED,
      };
    }

    let activeDeviceCount: number | null = null;
    let pushSkipReason: string | null = null;
    let pushStatus: NotificationDeliveryStatus =
      existing?.pushStatus === NotificationDeliveryStatus.SENT
        ? NotificationDeliveryStatus.SENT
        : NotificationDeliveryStatus.SKIPPED;
    if (pushStatus !== NotificationDeliveryStatus.SENT) {
      if (!user.pushNotificationsEnabled) {
        pushSkipReason = 'user_disabled';
      } else if (!this.pushService.isConfigured()) {
        pushSkipReason = 'fcm_unconfigured';
      } else {
        const devices = await this.prisma.deviceToken.findMany({
          where: { userId: params.userId, isActive: true },
          select: { token: true },
        });
        activeDeviceCount = devices.length;
        if (devices.length > 0) {
          const res = await this.pushService.sendToTokens(
            devices.map((d) => d.token),
            {
              title: params.title,
              body: params.body,
              data: {
                notificationId,
                ...(params.data ?? {}),
              },
            },
          );
          if (res.invalidTokens.length > 0) {
            await this.prisma.deviceToken.updateMany({
              where: { token: { in: res.invalidTokens } },
              data: { isActive: false },
            });
          }
          pushStatus =
            res.sentCount > 0 ? NotificationDeliveryStatus.SENT : NotificationDeliveryStatus.FAILED;
        } else if (existing?.pushStatus === NotificationDeliveryStatus.FAILED) {
          // Keep FAILED so retries can send once the app re-syncs an active device token.
          pushStatus = NotificationDeliveryStatus.FAILED;
          pushSkipReason = 'no_active_devices';
        } else {
          // Keep PENDING so retries can deliver if a device token registers within the retry window.
          pushStatus = NotificationDeliveryStatus.PENDING;
          pushSkipReason = 'no_active_devices';
        }
      }
    }

    let emailStatus: NotificationDeliveryStatus =
      existing?.emailStatus === NotificationDeliveryStatus.SENT
        ? NotificationDeliveryStatus.SENT
        : NotificationDeliveryStatus.SKIPPED;
    if (
      emailStatus !== NotificationDeliveryStatus.SENT &&
      user.emailNotificationsEnabled &&
      this.emailService.isConfigured()
    ) {
      try {
        await this.emailService.sendAllotmentNotification({
          toEmail: user.email,
          recipientName: user.fullName?.trim() || user.email.split('@')[0],
          title: params.title,
          body: params.body,
          ipoName: params.ipoName,
        });
        emailStatus = NotificationDeliveryStatus.SENT;
      } catch {
        emailStatus = NotificationDeliveryStatus.FAILED;
      }
    }

    await this.prisma.notification.update({
      where: { id: notificationId },
      data: {
        pushStatus,
        emailStatus,
        deliveryAttempts: { increment: 1 },
        lastDeliveryAttemptAt: new Date(),
      },
    });

    this.logger.log(
      `Notification ${notificationId} (${params.ipoName ?? 'general'}): push=${pushStatus}${pushSkipReason ? `(${pushSkipReason})` : ''}${activeDeviceCount !== null ? ` devices=${activeDeviceCount}` : ''}, email=${emailStatus}`,
    );

    return { pushStatus, emailStatus };
  }

  /**
   * Retry recent notifications whose push or email delivery ended PENDING or FAILED
   * (e.g. crash between DB commit and FCM send, missing device token at alert time,
   * or transient FCM/SMTP outage).
   */
  async retryFailedDeliveries(now = new Date()): Promise<void> {
    const windowStart = new Date(now.getTime() - 24 * 3_600_000);
    const retryBefore = new Date(now.getTime() - 5 * 60_000);
    const pending = await this.prisma.notification.findMany({
      where: {
        createdAt: { gte: windowStart },
        deliveryAttempts: { lt: 5 },
        OR: [
          { pushStatus: { in: [NotificationDeliveryStatus.PENDING, NotificationDeliveryStatus.FAILED] } },
          { emailStatus: { in: [NotificationDeliveryStatus.PENDING, NotificationDeliveryStatus.FAILED] } },
        ],
        AND: [
          {
            OR: [
              { lastDeliveryAttemptAt: null },
              { lastDeliveryAttemptAt: { lte: retryBefore } },
            ],
          },
        ],
      },
      include: { ipo: { select: { name: true } } },
      take: 25,
    });

    for (const item of pending) {
      const dataObj =
        item.data && typeof item.data === 'object' && !Array.isArray(item.data)
          ? Object.fromEntries(
              Object.entries(item.data as Record<string, unknown>).map(([k, v]) => [k, String(v)]),
            )
          : undefined;
      await this.deliverNotification(
        item.id,
        {
          userId: item.userId,
          title: item.title,
          body: item.body,
          ipoName: item.ipo?.name,
          data: dataObj,
        },
        {
          pushStatus: item.pushStatus,
          emailStatus: item.emailStatus,
        },
      );
    }
  }

  /**
   * Helper for app-open/manual refresh flows: ensures newly ALLOTTED checks
   * always create an inbox & push notification (never silently dropped by a
   * simultaneous app-open refresh), and marks prior NOT_ALLOTTED notifications
   * as corrections.
   */
  async markManualAllottedNotified(
    userId: string,
    ipoId: string,
    savedPanId: string,
    allottedQuantity: number | null,
    tx: Prisma.TransactionClient,
  ): Promise<{ id: string; title: string; body: string; ipoName: string } | null> {
    const check = await tx.allotmentCheck.findUnique({
      where: { savedPanId_ipoId: { savedPanId, ipoId } },
      select: { notifiedOutcome: true, status: true, hasApplied: true },
    });
    if (!check?.hasApplied || check.status !== AllotmentStatus.ALLOTTED) return null;
    if (check.notifiedOutcome === 'ALLOTTED') return null;

    const wasNotAllotted = check.notifiedOutcome === 'NOT_ALLOTTED';
    await tx.allotmentCheck.update({
      where: { savedPanId_ipoId: { savedPanId, ipoId } },
      data: { notifiedOutcome: 'ALLOTTED', notifiedAt: new Date() },
    });

    const [ipo, pans] = await Promise.all([
      tx.iPO.findUnique({ where: { id: ipoId }, select: { name: true } }),
      tx.savedPan.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        select: { id: true, label: true },
      }),
    ]);
    const idx = pans.findIndex((p) => p.id === savedPanId);
    const label = pans[idx]?.label?.trim() || `PAN #${idx >= 0 ? idx + 1 : 1}`;
    const entry: AllotmentOutcomeEntry = {
      savedPanId,
      displayLabel: label,
      status: 'ALLOTTED',
      allottedQuantity,
      isCorrection: wasNotAllotted,
    };
    const ipoName = ipo?.name ?? 'IPO';
    const content = buildAllotmentNotificationContent(ipoName, [entry]);
    const created = await this.createRecord(
      {
        userId,
        ipoId,
        ipoName,
        dedupeKey: buildDedupeKey(userId, ipoId, [entry]),
        type: content.type,
        title: content.title,
        body: content.body,
        data: { ipoId, route: `/ipo/${ipoId}` },
      },
      tx,
    );
    if (!created) return null;
    return { id: created.id, title: content.title, body: content.body, ipoName };
  }

  /**
   * Helper for app-open/manual refresh flows: when a conclusive zero-share
   * NOT_ALLOTTED record (ZERO_SHARES_ALLOTTED) is discovered, create the inbox
   * & push notification immediately instead of leaving notifiedOutcome null for
   * a later background watcher tick.
   */
  async markManualNotAllottedNotified(
    userId: string,
    ipoId: string,
    savedPanId: string,
    tx: Prisma.TransactionClient,
  ): Promise<{ id: string; title: string; body: string; ipoName: string } | null> {
    const check = await tx.allotmentCheck.findUnique({
      where: { savedPanId_ipoId: { savedPanId, ipoId } },
      select: { notifiedOutcome: true, status: true, errorCode: true, hasApplied: true },
    });
    if (!check?.hasApplied || check.status !== AllotmentStatus.NOT_ALLOTTED) return null;
    if (check.errorCode !== 'ZERO_SHARES_ALLOTTED') return null;
    if (check.notifiedOutcome !== null) return null;

    await tx.allotmentCheck.update({
      where: { savedPanId_ipoId: { savedPanId, ipoId } },
      data: { notifiedOutcome: 'NOT_ALLOTTED', notifiedAt: new Date() },
    });

    const [ipo, pans] = await Promise.all([
      tx.iPO.findUnique({ where: { id: ipoId }, select: { name: true } }),
      tx.savedPan.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        select: { id: true, label: true },
      }),
    ]);
    const idx = pans.findIndex((p) => p.id === savedPanId);
    const label = pans[idx]?.label?.trim() || `PAN #${idx >= 0 ? idx + 1 : 1}`;
    const entry: AllotmentOutcomeEntry = {
      savedPanId,
      displayLabel: label,
      status: 'NOT_ALLOTTED',
      allottedQuantity: 0,
    };
    const ipoName = ipo?.name ?? 'IPO';
    const content = buildAllotmentNotificationContent(ipoName, [entry]);
    const created = await this.createRecord(
      {
        userId,
        ipoId,
        ipoName,
        dedupeKey: buildDedupeKey(userId, ipoId, [entry]),
        type: content.type,
        title: content.title,
        body: content.body,
        data: { ipoId, route: `/ipo/${ipoId}` },
      },
      tx,
    );
    if (!created) return null;
    return { id: created.id, title: content.title, body: content.body, ipoName };
  }
}
