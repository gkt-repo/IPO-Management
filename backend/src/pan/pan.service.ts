import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EncryptionService } from '../common/encryption.service';
import { Prisma } from '@prisma/client';
import { lockUser } from '../common/user-lock';
import { SavePanDto } from './dto/save-pan.dto';
import { UpdatePanDto } from './dto/update-pan.dto';

export interface DecryptedPanRecord {
  id: string;
  label: string | null;
  rawPan: string;
  maskedPan: string;
}

const PAN_PUBLIC_SELECT = {
  id: true,
  label: true,
  panMasked: true,
  consentGiven: true,
  consentTimestamp: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.SavedPanSelect;

@Injectable()
export class PanService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryptionService: EncryptionService,
  ) {}

  private normalizeLabel(label?: string | null): string | null {
    const trimmed = label?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : null;
  }

  /**
   * Add a new encrypted PAN card for the authenticated user.
   * Rejects duplicate PANs for the same user without overwriting existing ones.
   */
  async addPan(userId: string, dto: SavePanDto) {
    if (!dto.consent) {
      throw new BadRequestException(
        'Explicit consent is mandatory to store and process your PAN for IPO allotment verification.',
      );
    }

    const cleanPan = this.encryptionService.sanitizePan(dto.pan);
    const encryptedPan = this.encryptionService.encryptPan(cleanPan);
    const panMasked = this.encryptionService.maskPan(cleanPan);
    const panFingerprint = this.encryptionService.generateHmacFingerprint(cleanPan);
    const label = this.normalizeLabel(dto.label);

    return this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const duplicate = await tx.savedPan.findFirst({
        where: { userId, panFingerprint },
        select: { id: true, panMasked: true },
      });
      if (duplicate) {
        throw new ConflictException({
          message: 'This PAN card is already added to your account.',
          code: 'DUPLICATE_PAN',
          panMasked: duplicate.panMasked,
        });
      }

      const pan = await tx.savedPan.create({
        data: {
          userId,
          label,
          encryptedPan,
          panMasked,
          panFingerprint,
          consentGiven: true,
          consentTimestamp: new Date(),
        },
        select: PAN_PUBLIC_SELECT,
      });

      return { message: 'PAN added securely', pan };
    });
  }

  /**
   * Retrieve all masked PANs for the authenticated user. Decrypted PANs are NEVER returned.
   */
  async getSavedPans(userId: string) {
    const pans = await this.prisma.savedPan.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
      select: {
        ...PAN_PUBLIC_SELECT,
        _count: {
          select: {
            checks: true,
          },
        },
      },
    });

    return {
      hasPan: pans.length > 0,
      count: pans.length,
      pans,
    };
  }

  /**
   * Update the optional display label for a saved PAN belonging to the user.
   */
  async updatePan(userId: string, panId: string, dto: UpdatePanDto) {
    const existing = await this.prisma.savedPan.findFirst({
      where: { id: panId, userId },
      select: { id: true },
    });
    if (!existing) {
      throw new NotFoundException('PAN card not found on your account');
    }

    const pan = await this.prisma.savedPan.update({
      where: { id: existing.id },
      data: { label: this.normalizeLabel(dto.label) },
      select: {
        ...PAN_PUBLIC_SELECT,
        _count: {
          select: {
            checks: true,
          },
        },
      },
    });

    return { message: 'PAN updated successfully', pan };
  }

  private async cancelRefreshes(tx: Prisma.TransactionClient, userId: string) {
    await tx.refreshJob.updateMany({
      where: { userId, status: { in: ['QUEUED', 'IN_PROGRESS'] } },
      data: {
        status: 'FAILED',
        completedAt: new Date(),
        errorSummary: 'Saved PAN list changed. Start a new refresh.',
      },
    });
  }

  /**
   * Delete a saved PAN and its associated allotment records.
   */
  async deleteSavedPan(userId: string, panId: string) {
    await this.prisma.$transaction(async (tx) => {
      await lockUser(tx, userId);
      const saved = await tx.savedPan.findFirst({ where: { id: panId, userId } });
      if (!saved) {
        throw new NotFoundException('PAN card not found on your account');
      }
      await this.cancelRefreshes(tx, userId);
      await tx.savedPan.delete({ where: { id: saved.id } });
    });

    return {
      success: true,
      message: 'PAN and associated allotment history have been deleted permanently',
    };
  }

  /**
   * Internal helper for background allotment checks only:
   * Retrieves decrypted PANs into ephemeral memory. Never exposed in API responses or logs.
   */
  async getDecryptedPansForInternalJob(
    userId: string,
    panIds?: string[],
    db: Prisma.TransactionClient = this.prisma,
  ): Promise<DecryptedPanRecord[]> {
    const records = await db.savedPan.findMany({
      where: {
        userId,
        ...(panIds && panIds.length > 0 ? { id: { in: panIds } } : {}),
      },
      orderBy: { createdAt: 'asc' },
    });

    return records.map((record) => ({
      id: record.id,
      label: record.label,
      rawPan: this.encryptionService.decryptPan(record.encryptedPan),
      maskedPan: record.panMasked,
    }));
  }
}
