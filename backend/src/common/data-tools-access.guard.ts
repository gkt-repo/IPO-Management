import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';

export interface AccessUser {
  email?: string | null;
  role?: string | null;
}

export function getDataToolsAllowedEmails(
  raw: string | undefined = process.env.DATA_TOOLS_ALLOWED_EMAILS,
): Set<string> {
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0),
  );
}

export function canAccessDataTools(
  user?: AccessUser | null,
  rawAllowedEmails: string | undefined = process.env.DATA_TOOLS_ALLOWED_EMAILS,
): boolean {
  if (!user) return false;
  if (user.role === 'ADMIN') return true;
  const email = user.email?.trim().toLowerCase();
  if (!email) return false;
  return getDataToolsAllowedEmails(rawAllowedEmails).has(email);
}

@Injectable()
export class DataToolsAccessGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ user?: AccessUser }>();
    if (!canAccessDataTools(request.user)) {
      throw new ForbiddenException('You do not have permission to access Data Status & Exports.');
    }
    return true;
  }
}
