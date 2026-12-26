import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { AuthService } from './auth.service';
import { EmailService } from './email.service';
import { PrismaService } from '../prisma/prisma.service';

describe('AuthService - Password Hint & Email OTP Reset', () => {
  let service: AuthService;
  let prisma: any;
  let jwtService: { sign: jest.Mock };
  let emailService: { isConfigured: jest.Mock; sendPasswordResetOtp: jest.Mock };

  beforeEach(async () => {
    prisma = {
      user: {
        findUnique: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
      },
      passwordResetOtp: {
        findFirst: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
        delete: jest.fn(),
      },
      $transaction: jest.fn(),
    };

    jwtService = {
      sign: jest.fn().mockReturnValue('mock_jwt_token'),
    };

    emailService = {
      isConfigured: jest.fn().mockReturnValue(true),
      sendPasswordResetOtp: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: PrismaService, useValue: prisma },
        { provide: JwtService, useValue: jwtService },
        { provide: EmailService, useValue: emailService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  it('should register a user with passwordHint and include tokenVersion in JWT', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.user.create.mockResolvedValue({
      id: 'u1',
      email: 'investor@example.com',
      fullName: 'Investor One',
      role: 'USER',
      tokenVersion: 0,
      createdAt: new Date(),
    });

    const result = await service.register({
      email: 'investor@example.com',
      password: 'password123',
      fullName: 'Investor One',
      passwordHint: 'My dog Fluffy',
    });

    expect(prisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: 'investor@example.com',
          passwordHint: 'My dog Fluffy',
        }),
      }),
    );
    expect(jwtService.sign).toHaveBeenCalledWith({
      sub: 'u1',
      email: 'investor@example.com',
      tokenVersion: 0,
    });
    expect(result.user).not.toHaveProperty('tokenVersion');
    expect(result.user.canAccessDataTools).toBe(false);
    expect(result.accessToken).toBe('mock_jwt_token');
  });

  it('sets canAccessDataTools from DATA_TOOLS_ALLOWED_EMAILS and ADMIN role in getCurrentUser', async () => {
    const prev = process.env.DATA_TOOLS_ALLOWED_EMAILS;
    process.env.DATA_TOOLS_ALLOWED_EMAILS = 'owner@example.com';
    try {
      prisma.user.findUnique
        .mockResolvedValueOnce({
          id: 'u-owner',
          email: 'owner@example.com',
          fullName: 'Owner',
          role: 'USER',
          createdAt: new Date(),
          savedPans: [],
        })
        .mockResolvedValueOnce({
          id: 'u-admin',
          email: 'someone@example.com',
          fullName: 'Admin',
          role: 'ADMIN',
          createdAt: new Date(),
          savedPans: [],
        })
        .mockResolvedValueOnce({
          id: 'u-guest',
          email: 'guest@example.com',
          fullName: 'Guest',
          role: 'USER',
          createdAt: new Date(),
          savedPans: [],
        });

      expect((await service.getCurrentUser('u-owner')).canAccessDataTools).toBe(true);
      expect((await service.getCurrentUser('u-admin')).canAccessDataTools).toBe(true);
      expect((await service.getCurrentUser('u-guest')).canAccessDataTools).toBe(false);
    } finally {
      if (prev === undefined) delete process.env.DATA_TOOLS_ALLOWED_EMAILS;
      else process.env.DATA_TOOLS_ALLOWED_EMAILS = prev;
    }
  });

  it('should return hint when account has a password hint', async () => {
    prisma.user.findUnique.mockResolvedValue({
      passwordHint: 'First high school teacher',
    });

    const result = await service.getPasswordHint('test@example.com');
    expect(result.hint).toBe('First high school teacher');
    expect(result.message).toContain('successfully');
  });

  it('should return message when account has no password hint', async () => {
    prisma.user.findUnique.mockResolvedValue({
      passwordHint: null,
    });

    const result = await service.getPasswordHint('nohint@example.com');
    expect(result.hint).toBeNull();
    expect(result.message).toContain('No password hint was set');
  });

  it('should return message when account does not exist', async () => {
    prisma.user.findUnique.mockResolvedValue(null);

    const result = await service.getPasswordHint('unknown@example.com');
    expect(result.hint).toBeNull();
    expect(result.message).toContain('No account registered');
  });

  describe('forgotPassword', () => {
    it('throws ServiceUnavailableException before user lookup when SMTP is not configured', async () => {
      emailService.isConfigured.mockReturnValue(false);

      await expect(service.forgotPassword('investor@example.com')).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(prisma.user.findUnique).not.toHaveBeenCalled();
    });

    it('returns generic success message when account does not exist', async () => {
      prisma.user.findUnique.mockResolvedValue(null);

      const res = await service.forgotPassword('missing@example.com');
      expect(res.success).toBe(true);
      expect(res.message).toContain('If an account matches that email');
      expect(emailService.sendPasswordResetOtp).not.toHaveBeenCalled();
    });

    it('suppresses duplicate sends during the 60s cooldown window', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        email: 'investor@example.com',
        fullName: 'Investor',
      });
      prisma.passwordResetOtp.findFirst.mockResolvedValue({ id: 'recent-otp' });

      const res = await service.forgotPassword('INVESTOR@example.com');
      expect(res.success).toBe(true);
      expect(prisma.passwordResetOtp.create).not.toHaveBeenCalled();
      expect(emailService.sendPasswordResetOtp).not.toHaveBeenCalled();
    });

    it('stores a hashed OTP, emails it, and invalidates older unconsumed OTPs', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        email: 'investor@example.com',
        fullName: 'Investor One',
      });
      prisma.passwordResetOtp.findFirst.mockResolvedValue(null);
      prisma.passwordResetOtp.create.mockResolvedValue({ id: 'otp-new' });
      prisma.passwordResetOtp.updateMany.mockResolvedValue({ count: 1 });

      const res = await service.forgotPassword(' Investor@Example.com ');
      expect(res.success).toBe(true);
      expect(res.message).toContain('If an account matches that email');

      const sentOtp = emailService.sendPasswordResetOtp.mock.calls[0][1];
      expect(sentOtp).toMatch(/^\d{6}$/);
      const createData = prisma.passwordResetOtp.create.mock.calls[0][0].data;
      expect(createData.otpHash).not.toBe(sentOtp);
      expect(await bcrypt.compare(sentOtp, createData.otpHash)).toBe(true);
      expect(prisma.passwordResetOtp.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            userId: 'u1',
            id: { not: 'otp-new' },
            consumedAt: null,
          }),
        }),
      );
    });

    it('deletes the new OTP record when SMTP delivery fails', async () => {
      prisma.user.findUnique.mockResolvedValue({
        id: 'u1',
        email: 'investor@example.com',
        fullName: 'Investor',
      });
      prisma.passwordResetOtp.findFirst.mockResolvedValue(null);
      prisma.passwordResetOtp.create.mockResolvedValue({ id: 'otp-fail' });
      prisma.passwordResetOtp.delete.mockResolvedValue({ id: 'otp-fail' });
      emailService.sendPasswordResetOtp.mockRejectedValue(new Error('SMTP down'));

      await expect(service.forgotPassword('investor@example.com')).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );
      expect(prisma.passwordResetOtp.delete).toHaveBeenCalledWith({
        where: { id: 'otp-fail' },
      });
      expect(prisma.passwordResetOtp.updateMany).not.toHaveBeenCalled();
    });
  });

  describe('resetPassword', () => {
    it('increments failedAttempts without rolling back when OTP is incorrect', async () => {
      const otpHash = await bcrypt.hash('123456', 4);
      const tx = {
        user: {
          findUnique: jest.fn().mockResolvedValue({ id: 'u1' }),
          update: jest.fn(),
        },
        passwordResetOtp: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'otp-1',
            otpHash,
            failedAttempts: 1,
          }),
          update: jest.fn().mockResolvedValue({}),
          updateMany: jest.fn(),
        },
      };
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await expect(
        service.resetPassword({
          email: 'investor@example.com',
          otp: '000000',
          newPassword: 'newpassword123',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(tx.passwordResetOtp.update).toHaveBeenCalledWith({
        where: { id: 'otp-1' },
        data: { failedAttempts: 2 },
      });
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('consumes OTP on the 5th failed attempt', async () => {
      const otpHash = await bcrypt.hash('123456', 4);
      const tx = {
        user: {
          findUnique: jest.fn().mockResolvedValue({ id: 'u1' }),
          update: jest.fn(),
        },
        passwordResetOtp: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'otp-1',
            otpHash,
            failedAttempts: 4,
          }),
          update: jest.fn().mockResolvedValue({}),
          updateMany: jest.fn(),
        },
      };
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await expect(
        service.resetPassword({
          email: 'investor@example.com',
          otp: '000000',
          newPassword: 'newpassword123',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      expect(tx.passwordResetOtp.update).toHaveBeenCalledWith({
        where: { id: 'otp-1' },
        data: expect.objectContaining({
          failedAttempts: 5,
          consumedAt: expect.any(Date),
        }),
      });
    });

    it('rejects concurrent consumption when updateMany claims 0 rows', async () => {
      const otpHash = await bcrypt.hash('123456', 4);
      const tx = {
        user: {
          findUnique: jest.fn().mockResolvedValue({ id: 'u1' }),
          update: jest.fn(),
        },
        passwordResetOtp: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'otp-1',
            otpHash,
            failedAttempts: 0,
          }),
          update: jest.fn(),
          updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        },
      };
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      await expect(
        service.resetPassword({
          email: 'investor@example.com',
          otp: '123456',
          newPassword: 'newpassword123',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(tx.user.update).not.toHaveBeenCalled();
    });

    it('resets password, invalidates all OTPs, and increments tokenVersion on valid OTP', async () => {
      const otpHash = await bcrypt.hash('654321', 4);
      const tx = {
        user: {
          findUnique: jest.fn().mockResolvedValue({ id: 'u1' }),
          update: jest.fn().mockResolvedValue({}),
        },
        passwordResetOtp: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'otp-1',
            otpHash,
            failedAttempts: 0,
          }),
          update: jest.fn(),
          updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        },
      };
      prisma.$transaction.mockImplementation(async (cb: any) => cb(tx));

      const res = await service.resetPassword({
        email: 'INVESTOR@example.com',
        otp: '654321',
        newPassword: 'newStrongPassword',
      });

      expect(res.success).toBe(true);
      expect(tx.passwordResetOtp.updateMany).toHaveBeenCalledTimes(2);
      const updateCall = tx.user.update.mock.calls[0][0];
      expect(updateCall.where).toEqual({ id: 'u1' });
      expect(updateCall.data.tokenVersion).toEqual({ increment: 1 });
      expect(await bcrypt.compare('newStrongPassword', updateCall.data.passwordHash)).toBe(true);
    });

    it('maps Prisma P2034 serialization conflict to BadRequestException', async () => {
      prisma.$transaction.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('Write conflict', {
          code: 'P2034',
          clientVersion: '7.10.0',
        }),
      );

      await expect(
        service.resetPassword({
          email: 'investor@example.com',
          otp: '123456',
          newPassword: 'newpassword123',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
