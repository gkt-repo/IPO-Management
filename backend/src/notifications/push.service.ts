import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import { App, cert, getApps, initializeApp, ServiceAccount } from 'firebase-admin/app';
import { getMessaging, Messaging } from 'firebase-admin/messaging';

export const ANDROID_NOTIFICATION_CHANNEL_ID = 'ipo_allotment_alerts';

export interface PushPayload {
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface PushSendResult {
  sentCount: number;
  failedCount: number;
  invalidTokens: string[];
}

const INVALID_TOKEN_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);
  private readonly messaging: Messaging | null = null;

  constructor() {
    this.messaging = this.initMessaging();
  }

  private loadServiceAccount(): ServiceAccount | null {
    const inlineJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
    if (inlineJson) {
      try {
        return JSON.parse(inlineJson) as ServiceAccount;
      } catch {
        this.logger.warn('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON; FCM push disabled.');
        return null;
      }
    }

    const credPath = process.env.FIREBASE_CREDENTIALS_PATH?.trim();
    if (credPath) {
      try {
        if (!fs.existsSync(credPath)) {
          this.logger.warn(`FIREBASE_CREDENTIALS_PATH not found (${credPath}); FCM push disabled.`);
          return null;
        }
        return JSON.parse(fs.readFileSync(credPath, 'utf8')) as ServiceAccount;
      } catch {
        this.logger.warn('Failed to read FIREBASE_CREDENTIALS_PATH; FCM push disabled.');
        return null;
      }
    }

    return null;
  }

  private initMessaging(): Messaging | null {
    const account = this.loadServiceAccount();
    if (!account) {
      this.logger.log('Firebase credentials not configured; push delivery disabled.');
      return null;
    }

    try {
      const existing = getApps().find((app: App) => app.name === 'ipo-tracker-fcm');
      const app =
        existing ??
        initializeApp(
          { credential: cert(account) },
          'ipo-tracker-fcm',
        );
      this.logger.log('Firebase Cloud Messaging initialized.');
      return getMessaging(app);
    } catch (err: any) {
      this.logger.warn(`Firebase initialization failed (${err?.code ?? 'INIT_ERROR'}); push delivery disabled.`);
      return null;
    }
  }

  isConfigured(): boolean {
    return this.messaging !== null;
  }

  async sendToTokens(tokens: string[], payload: PushPayload): Promise<PushSendResult> {
    if (!this.messaging || tokens.length === 0) {
      return { sentCount: 0, failedCount: 0, invalidTokens: [] };
    }

    const uniqueTokens = [...new Set(tokens.filter((t) => typeof t === 'string' && t.trim().length > 0))];
    if (uniqueTokens.length === 0) {
      return { sentCount: 0, failedCount: 0, invalidTokens: [] };
    }

    let sentCount = 0;
    let failedCount = 0;
    const invalidTokens: string[] = [];

    // FCM multicast allows up to 500 tokens per batch.
    for (let i = 0; i < uniqueTokens.length; i += 500) {
      const chunk = uniqueTokens.slice(i, i + 500);
      try {
        const res = await this.messaging.sendEachForMulticast({
          tokens: chunk,
          notification: {
            title: payload.title,
            body: payload.body,
          },
          data: payload.data ?? {},
          android: {
            priority: 'high',
            notification: {
              channelId: ANDROID_NOTIFICATION_CHANNEL_ID,
              priority: 'high',
              defaultSound: true,
              tag: payload.data?.notificationId
                ? `notif_${payload.data.notificationId}`
                : undefined,
            },
          },
        });

        sentCount += res.successCount;
        failedCount += res.failureCount;
        res.responses.forEach((resp, idx) => {
          if (!resp.success) {
            const code = resp.error?.code;
            if (code && INVALID_TOKEN_CODES.has(code)) {
              invalidTokens.push(chunk[idx]);
            } else {
              this.logger.warn(`FCM message failed (${code ?? 'UNKNOWN_ERROR'})`);
            }
          }
        });
      } catch (err: any) {
        failedCount += chunk.length;
        this.logger.warn(`FCM multicast send failed (${err?.code ?? 'FCM_ERROR'})`);
      }
    }

    return { sentCount, failedCount, invalidTokens };
  }
}
