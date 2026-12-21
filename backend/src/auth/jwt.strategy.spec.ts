import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy - tokenVersion validation', () => {
  it('accepts a token with matching tokenVersion', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'u1',
          email: 'investor@example.com',
          fullName: 'Investor',
          role: 'USER',
          tokenVersion: 2,
          createdAt: new Date(),
        }),
      },
    };
    const strategy = new JwtStrategy(prisma as any);

    const user = await strategy.validate({
      sub: 'u1',
      email: 'investor@example.com',
      tokenVersion: 2,
    });
    expect(user.id).toBe('u1');
    expect(user).not.toHaveProperty('tokenVersion');
  });

  it('accepts a legacy token without tokenVersion when DB tokenVersion is 0', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'u1',
          email: 'investor@example.com',
          fullName: 'Investor',
          role: 'USER',
          tokenVersion: 0,
          createdAt: new Date(),
        }),
      },
    };
    const strategy = new JwtStrategy(prisma as any);

    const user = await strategy.validate({
      sub: 'u1',
      email: 'investor@example.com',
    });
    expect(user.id).toBe('u1');
  });

  it('rejects tokens whose tokenVersion does not match after password reset', async () => {
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'u1',
          email: 'investor@example.com',
          fullName: 'Investor',
          role: 'USER',
          tokenVersion: 1,
          createdAt: new Date(),
        }),
      },
    };
    const strategy = new JwtStrategy(prisma as any);

    await expect(
      strategy.validate({
        sub: 'u1',
        email: 'investor@example.com',
        tokenVersion: 0,
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      strategy.validate({
        sub: 'u1',
        email: 'investor@example.com',
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
