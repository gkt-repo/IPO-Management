import nodemailer from 'nodemailer';
import { EmailService } from './email.service';

jest.mock('nodemailer', () => ({
  __esModule: true,
  default: {
    createTransport: jest.fn(),
  },
}));

describe('EmailService', () => {
  const originalEnv = { ...process.env };
  let sendMailMock: jest.Mock;

  beforeEach(() => {
    sendMailMock = jest.fn().mockResolvedValue(undefined);
    (nodemailer.createTransport as jest.Mock).mockReturnValue({
      sendMail: sendMailMock,
    });
    process.env.SMTP_HOST = 'smtp.gmail.com';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'other-account@gmail.com';
    process.env.SMTP_PASS = 'app-password';
    delete process.env.SMTP_FROM;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.clearAllMocks();
  });

  it('defaults the sender address to official.ipo.tracker@gmail.com even when SMTP_USER is different', async () => {
    const service = new EmailService();

    await service.sendPasswordResetOtp('user@example.com', '123456', 'User');
    await service.sendAllotmentNotification({
      toEmail: 'user@example.com',
      recipientName: 'User',
      title: 'Allotment Update',
      body: 'Allotted 1 lot',
    });

    expect(sendMailMock).toHaveBeenCalledTimes(2);
    expect(sendMailMock).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        from: 'IPO Allotment Tracker <official.ipo.tracker@gmail.com>',
        to: 'user@example.com',
      }),
    );
    expect(sendMailMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        from: 'IPO Allotment Tracker <official.ipo.tracker@gmail.com>',
        to: 'user@example.com',
      }),
    );
  });

  it('falls back to default sender when SMTP_FROM is whitespace only', async () => {
    process.env.SMTP_FROM = '   ';
    const service = new EmailService();

    await service.sendAllotmentNotification({
      toEmail: 'user@example.com',
      recipientName: 'User',
      title: 'Allotment Update',
      body: 'Allotted 1 lot',
    });

    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'IPO Allotment Tracker <official.ipo.tracker@gmail.com>',
      }),
    );
  });

  it('honors an explicit SMTP_FROM override', async () => {
    process.env.SMTP_FROM = 'Custom Sender <custom@example.com>';
    const service = new EmailService();

    await service.sendAllotmentNotification({
      toEmail: 'user@example.com',
      recipientName: 'User',
      title: 'Allotment Update',
      body: 'Allotted 1 lot',
    });

    expect(sendMailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'Custom Sender <custom@example.com>',
      }),
    );
  });
});
