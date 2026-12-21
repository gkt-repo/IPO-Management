import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { PanService } from './pan.service';
import { PrismaService } from '../prisma/prisma.service';
import { EncryptionService } from '../common/encryption.service';

describe('PanService (Multi-PAN)', () => {
  let service: PanService;
  let mockPrisma: any;

  beforeEach(async () => {
    mockPrisma = {
      $queryRaw: jest.fn(),
      refreshJob: { updateMany: jest.fn() },
      savedPan: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      $transaction: jest.fn((callback) => callback(mockPrisma)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PanService,
        EncryptionService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<PanService>(PanService);
  });

  it('should throw BadRequestException if explicit consent is false', async () => {
    await expect(
      service.addPan('user-1', { pan: 'ABCDE1234F', consent: false }),
    ).rejects.toThrow(BadRequestException);
  });

  it('should add multiple distinct PAN cards for the same user with optional labels', async () => {
    mockPrisma.savedPan.findFirst.mockResolvedValue(null);
    mockPrisma.savedPan.create
      .mockResolvedValueOnce({
        id: 'pan-1',
        label: 'Self',
        panMasked: 'ABCDE****F',
        consentGiven: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .mockResolvedValueOnce({
        id: 'pan-2',
        label: 'Mom',
        panMasked: 'XYZPA****Q',
        consentGiven: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

    const first = await service.addPan('user-1', {
      pan: 'ABCDE1234F',
      consent: true,
      label: '  Self  ',
    });
    const second = await service.addPan('user-1', {
      pan: 'XYZPA5678Q',
      consent: true,
      label: 'Mom',
    });

    expect(first.message).toBe('PAN added securely');
    expect(first.pan.panMasked).toBe('ABCDE****F');
    expect(first.pan.label).toBe('Self');
    expect(second.pan.panMasked).toBe('XYZPA****Q');
    expect(second.pan.label).toBe('Mom');
    expect(mockPrisma.savedPan.delete).not.toHaveBeenCalled();
  });

  it('should throw ConflictException when adding the same PAN twice for a user', async () => {
    mockPrisma.savedPan.findFirst.mockResolvedValue({
      id: 'pan-1',
      panMasked: 'ABCDE****F',
    });

    await expect(
      service.addPan('user-1', { pan: 'ABCDE1234F', consent: true }),
    ).rejects.toThrow(ConflictException);
  });

  it('should list all saved PANs for a user', async () => {
    mockPrisma.savedPan.findMany.mockResolvedValue([
      { id: 'pan-1', label: 'Self', panMasked: 'ABCDE****F', consentGiven: true },
      { id: 'pan-2', label: null, panMasked: 'XYZPA****Q', consentGiven: true },
    ]);

    const res = await service.getSavedPans('user-1');
    expect(res.hasPan).toBe(true);
    expect(res.count).toBe(2);
    expect(res.pans).toHaveLength(2);
  });

  it('should update label on an owned PAN and reject missing PANs', async () => {
    mockPrisma.savedPan.findFirst.mockResolvedValueOnce({ id: 'pan-1' });
    mockPrisma.savedPan.update.mockResolvedValue({
      id: 'pan-1',
      label: 'Family HUF',
      panMasked: 'ABCDE****F',
    });

    const updated = await service.updatePan('user-1', 'pan-1', { label: ' Family HUF ' });
    expect(updated.pan.label).toBe('Family HUF');
    expect(mockPrisma.savedPan.update).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({
        _count: { select: { checks: true } },
      }),
    }));

    mockPrisma.savedPan.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.updatePan('user-1', 'missing', { label: 'Other' }),
    ).rejects.toThrow(NotFoundException);
  });

  it('should delete only the specified saved PAN and cancel active refreshes', async () => {
    mockPrisma.savedPan.findFirst.mockResolvedValue({ id: 'pan-2', userId: 'user-1' });
    mockPrisma.savedPan.delete.mockResolvedValue({ id: 'pan-2' });

    const result = await service.deleteSavedPan('user-1', 'pan-2');
    expect(result.success).toBe(true);
    expect(mockPrisma.savedPan.delete).toHaveBeenCalledWith({ where: { id: 'pan-2' } });
    expect(mockPrisma.refreshJob.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'FAILED' }),
    }));
  });

  it('should throw NotFoundException when deleting a PAN that does not exist or belongs to someone else', async () => {
    mockPrisma.savedPan.findFirst.mockResolvedValue(null);
    await expect(service.deleteSavedPan('user-1', 'pan-other')).rejects.toThrow(NotFoundException);
  });
});
