import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import {
  canAccessDataTools,
  DataToolsAccessGuard,
  getDataToolsAllowedEmails,
} from './data-tools-access.guard';

function makeContext(user?: { email?: string | null; role?: string | null }): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('DataToolsAccessGuard', () => {
  const originalEnv = process.env.DATA_TOOLS_ALLOWED_EMAILS;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.DATA_TOOLS_ALLOWED_EMAILS;
    } else {
      process.env.DATA_TOOLS_ALLOWED_EMAILS = originalEnv;
    }
  });

  describe('getDataToolsAllowedEmails', () => {
    it('parses comma-separated emails with trimming and lowercasing', () => {
      const set = getDataToolsAllowedEmails(' GulshanKr0019@Gmail.com , , other@example.com ');
      expect(Array.from(set)).toEqual(['gulshankr0019@gmail.com', 'other@example.com']);
    });

    it('returns an empty set when unset or blank', () => {
      expect(getDataToolsAllowedEmails(undefined).size).toBe(0);
      expect(getDataToolsAllowedEmails('   ').size).toBe(0);
    });
  });

  describe('canAccessDataTools', () => {
    it('fails closed when user is missing or allowlist is unset', () => {
      delete process.env.DATA_TOOLS_ALLOWED_EMAILS;
      expect(canAccessDataTools(undefined)).toBe(false);
      expect(canAccessDataTools(null)).toBe(false);
      expect(canAccessDataTools({ email: 'gulshankr0019@gmail.com', role: 'USER' })).toBe(false);
    });

    it('allows ADMIN role regardless of allowlist', () => {
      delete process.env.DATA_TOOLS_ALLOWED_EMAILS;
      expect(canAccessDataTools({ email: 'admin@example.com', role: 'ADMIN' })).toBe(true);
    });

    it('allows exact case-insensitive email match from DATA_TOOLS_ALLOWED_EMAILS', () => {
      process.env.DATA_TOOLS_ALLOWED_EMAILS = 'gulshankr0019@gmail.com, friend@example.com';
      expect(canAccessDataTools({ email: 'GulshanKr0019@gmail.com', role: 'USER' })).toBe(true);
      expect(canAccessDataTools({ email: 'friend@example.com', role: 'USER' })).toBe(true);
      expect(canAccessDataTools({ email: 'gulshankr0019@gmail.com.evil.com', role: 'USER' })).toBe(false);
      expect(canAccessDataTools({ email: 'other@gmail.com', role: 'USER' })).toBe(false);
    });
  });

  describe('canActivate', () => {
    it('allows authorized users and rejects unauthorized or missing users with ForbiddenException', () => {
      const guard = new DataToolsAccessGuard();
      process.env.DATA_TOOLS_ALLOWED_EMAILS = 'gulshankr0019@gmail.com';

      expect(guard.canActivate(makeContext({ email: 'gulshankr0019@gmail.com', role: 'USER' }))).toBe(true);
      expect(guard.canActivate(makeContext({ email: 'other@example.com', role: 'ADMIN' }))).toBe(true);

      expect(() => guard.canActivate(makeContext({ email: 'other@example.com', role: 'USER' }))).toThrow(
        ForbiddenException,
      );
      expect(() => guard.canActivate(makeContext(undefined))).toThrow(ForbiddenException);
    });
  });
});
