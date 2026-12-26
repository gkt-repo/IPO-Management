import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  ServiceUnavailableException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import * as crypto from 'crypto';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { canAccessDataTools } from '../common/data-tools-access.guard';
import { EmailService } from './email.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const GENERIC_OTP_MESSAGE =
  'If an account matches that email, a 6-digit verification code has been sent.';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly emailService: EmailService,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({
      where: { email },
    });

    if (existing) {
      throw new ConflictException('An account with this email address already exists');
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(dto.password, salt);

    const user = await this.prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: dto.fullName?.trim() || null,
        passwordHint: dto.passwordHint?.trim() || null,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        tokenVersion: true,
        createdAt: true,
      },
    });

    const token = this.generateToken(user.id, user.email, user.tokenVersion ?? 0);

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        canAccessDataTools: canAccessDataTools(user),
        createdAt: user.createdAt,
      },
      accessToken: token,
    };
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const isValid = await bcrypt.compare(dto.password, user.passwordHash);
    if (!isValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const token = this.generateToken(user.id, user.email, user.tokenVersion ?? 0);

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        canAccessDataTools: canAccessDataTools(user),
        createdAt: user.createdAt,
      },
      accessToken: token,
    };
  }

  async getCurrentUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        createdAt: true,
        savedPans: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            label: true,
            panMasked: true,
            consentGiven: true,
            createdAt: true,
            updatedAt: true,
          },
        },
      },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    return {
      ...user,
      canAccessDataTools: canAccessDataTools(user),
    };
  }

  async getPasswordHint(rawEmail: string): Promise<{ hint: string | null; message: string }> {
    const email = rawEmail.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: { passwordHint: true },
    });

    if (!user) {
      return {
        hint: null,
        message: 'No account registered with this email address.',
      };
    }

    if (!user.passwordHint || user.passwordHint.trim().length === 0) {
      return {
        hint: null,
        message: 'No password hint was set for this account.',
      };
    }

    return {
      hint: user.passwordHint,
      message: 'Password hint retrieved successfully.',
    };
  }

  async forgotPassword(rawEmail: string): Promise<{ success: boolean; message: string }> {
    if (!this.emailService.isConfigured()) {
      throw new ServiceUnavailableException(
        'Password reset email is currently unavailable. Please use your password hint or contact support.',
      );
    }

    const email = rawEmail.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        fullName: true,
      },
    });

    if (!user) {
      return {
        success: true,
        message: GENERIC_OTP_MESSAGE,
      };
    }

    const now = new Date();
    const recentOtp = await this.prisma.passwordResetOtp.findFirst({
      where: {
        userId: user.id,
        consumedAt: null,
        createdAt: { gt: new Date(now.getTime() - OTP_COOLDOWN_MS) },
      },
      select: { id: true },
    });

    if (recentOtp) {
      return {
        success: true,
        message: GENERIC_OTP_MESSAGE,
      };
    }

    const rawOtp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = await bcrypt.hash(rawOtp, 10);
    const expiresAt = new Date(now.getTime() + OTP_TTL_MS);

    const otpRecord = await this.prisma.passwordResetOtp.create({
      data: {
        userId: user.id,
        otpHash,
        expiresAt,
      },
      select: { id: true },
    });

    try {
      await this.emailService.sendPasswordResetOtp(
        user.email,
        rawOtp,
        user.fullName?.trim() || user.email.split('@')[0],
      );
    } catch {
      await this.prisma.passwordResetOtp
        .delete({ where: { id: otpRecord.id } })
        .catch(() => undefined);
      throw new ServiceUnavailableException(
        'Unable to deliver the password reset email. Please try again later.',
      );
    }

    await this.prisma.passwordResetOtp
      .updateMany({
        where: {
          userId: user.id,
          id: { not: otpRecord.id },
          consumedAt: null,
        },
        data: { consumedAt: now },
      })
      .catch(() => {
        this.logger.warn('Failed to invalidate older password reset OTP records');
      });

    return {
      success: true,
      message: GENERIC_OTP_MESSAGE,
    };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ success: boolean; message: string }> {
    const email = dto.email.trim().toLowerCase();
    const otp = dto.otp.trim();
    const newPassword = dto.newPassword;

    let result: { ok: boolean };
    try {
      result = await this.prisma.$transaction(
        async (tx) => {
          const user = await tx.user.findUnique({
            where: { email },
            select: { id: true },
          });

          if (!user) {
            return { ok: false };
          }

          const now = new Date();
          const activeOtp = await tx.passwordResetOtp.findFirst({
            where: {
              userId: user.id,
              consumedAt: null,
              expiresAt: { gt: now },
              failedAttempts: { lt: MAX_OTP_ATTEMPTS },
            },
            orderBy: { createdAt: 'desc' },
          });

          if (!activeOtp) {
            return { ok: false };
          }

          const isMatch = await bcrypt.compare(otp, activeOtp.otpHash);
          if (!isMatch) {
            const nextAttempts = activeOtp.failedAttempts + 1;
            await tx.passwordResetOtp.update({
              where: { id: activeOtp.id },
              data: {
                failedAttempts: nextAttempts,
                ...(nextAttempts >= MAX_OTP_ATTEMPTS ? { consumedAt: now } : {}),
              },
            });
            return { ok: false };
          }

          const claimed = await tx.passwordResetOtp.updateMany({
            where: {
              id: activeOtp.id,
              consumedAt: null,
              expiresAt: { gt: now },
              failedAttempts: { lt: MAX_OTP_ATTEMPTS },
            },
            data: { consumedAt: now },
          });

          if (claimed.count === 0) {
            return { ok: false };
          }

          await tx.passwordResetOtp.updateMany({
            where: {
              userId: user.id,
              consumedAt: null,
            },
            data: { consumedAt: now },
          });

          const passwordHash = await bcrypt.hash(newPassword, 10);
          await tx.user.update({
            where: { id: user.id },
            data: {
              passwordHash,
              tokenVersion: { increment: 1 },
            },
          });

          return { ok: true };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (err: unknown) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2034') {
        throw new BadRequestException('Invalid or expired verification code');
      }
      throw err;
    }

    if (!result.ok) {
      throw new BadRequestException('Invalid or expired verification code');
    }

    return {
      success: true,
      message: 'Password updated successfully. You can now sign in with your new password.',
    };
  }

  private generateToken(userId: string, email: string, tokenVersion: number): string {
    const payload = { sub: userId, email, tokenVersion };
    return this.jwtService.sign(payload);
  }
}
