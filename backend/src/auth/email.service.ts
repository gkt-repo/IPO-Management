import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { Transporter } from 'nodemailer';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly transporter: Transporter | null = null;
  private readonly fromAddress: string;

  constructor() {
    const host = process.env.SMTP_HOST?.trim() || '';
    const port = parseInt(process.env.SMTP_PORT || '587', 10);
    const user = process.env.SMTP_USER?.trim() || '';
    const pass = process.env.SMTP_PASS?.trim() || '';

    this.fromAddress =
      process.env.SMTP_FROM?.trim() ||
      (user ? `IPO Allotment Tracker <${user}>` : 'IPO Allotment Tracker <no-reply@ipo-tracker.local>');

    if (host && user && pass && Number.isFinite(port) && port > 0) {
      this.transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 15_000,
      });
    }
  }

  isConfigured(): boolean {
    return this.transporter !== null;
  }

  private escapeHtml(value: string): string {
    return value.replace(/[&<>"']/g, (c) => {
      switch (c) {
        case '&':
          return '&amp;';
        case '<':
          return '&lt;';
        case '>':
          return '&gt;';
        case '"':
          return '&quot;';
        case "'":
          return '&#39;';
        default:
          return c;
      }
    });
  }

  async sendPasswordResetOtp(toEmail: string, otp: string, recipientName: string): Promise<void> {
    if (!this.transporter) {
      throw new Error('Password reset email service is not configured.');
    }

    const safeName = this.escapeHtml(recipientName);
    const subject = 'Your IPO Allotment Tracker Password Reset OTP';
    const text = `Hello ${recipientName},\n\nYour 6-digit password reset OTP is: ${otp}\n\nThis OTP is valid for 10 minutes. Do not share this code with anyone.\n\nIf you did not request a password reset, you can safely ignore this email.\n\nIPO Allotment Tracker`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
        <h2 style="color: #0f172a; text-align: center; margin-bottom: 8px;">IPO Allotment Tracker</h2>
        <h3 style="color: #334155; text-align: center; margin-top: 0;">Password Reset Request</h3>
        <p style="color: #475569; font-size: 15px;">Hello <strong>${safeName}</strong>,</p>
        <p style="color: #475569; font-size: 15px;">We received a request to reset your account password. Use the verification code below to proceed:</p>
        <div style="text-align: center; margin: 28px 0;">
          <span style="display: inline-block; font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #1d4ed8; background: #f1f5f9; padding: 12px 28px; border-radius: 8px; border: 1px dashed #cbd5e1;">${otp}</span>
        </div>
        <p style="color: #64748b; font-size: 13px;">This OTP will expire in <strong>10 minutes</strong>. If you did not request a password reset, you can safely ignore this email.</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
        <p style="color: #94a3b8; font-size: 12px; text-align: center;">&copy; ${new Date().getFullYear()} IPO Allotment Tracker</p>
      </div>
    `;

    try {
      await this.transporter.sendMail({
        from: this.fromAddress,
        to: toEmail,
        subject,
        text,
        html,
      });
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : 'SMTP_ERROR';
      this.logger.error(`Password reset email delivery failed (${code})`);
      throw new Error('Unable to deliver the password reset email.');
    }
  }

  async sendAllotmentNotification(params: {
    toEmail: string;
    recipientName: string;
    title: string;
    body: string;
    ipoName?: string;
  }): Promise<void> {
    if (!this.transporter) {
      throw new Error('Notification email service is not configured.');
    }

    const safeName = this.escapeHtml(params.recipientName);
    const safeTitle = this.escapeHtml(params.title);
    const safeBody = this.escapeHtml(params.body);
    const safeIpo = params.ipoName ? this.escapeHtml(params.ipoName) : null;
    const subject = params.title;
    const text = `Hello ${params.recipientName},\n\n${params.title}\n${params.body}\n\nOpen the IPO Allotment Tracker app to view full details.\n\nIPO Allotment Tracker`;
    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
        <h2 style="color: #0f172a; margin: 0 0 6px;">IPO Allotment Tracker</h2>
        ${safeIpo ? `<p style="color: #64748b; font-size: 13px; margin: 0 0 18px;">${safeIpo}</p>` : ''}
        <p style="color: #475569; font-size: 15px;">Hello <strong>${safeName}</strong>,</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; margin: 18px 0;">
          <h3 style="color: #0f172a; margin: 0 0 6px; font-size: 16px;">${safeTitle}</h3>
          <p style="color: #334155; margin: 0; font-size: 14px; line-height: 1.5;">${safeBody}</p>
        </div>
        <p style="color: #64748b; font-size: 13px;">Open the IPO Allotment Tracker app to view full details and verify on the official registrar portal.</p>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
        <p style="color: #94a3b8; font-size: 12px; text-align: center;">&copy; ${new Date().getFullYear()} IPO Allotment Tracker</p>
      </div>
    `;

    try {
      await this.transporter.sendMail({
        from: this.fromAddress,
        to: params.toEmail,
        subject,
        text,
        html,
      });
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : 'SMTP_ERROR';
      this.logger.error(`Allotment email delivery failed (${code})`);
      throw new Error('Unable to deliver the allotment notification email.');
    }
  }
}
