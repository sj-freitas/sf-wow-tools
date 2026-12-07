import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { SESSION_COOKIE } from './auth.guard';
import { AuthService } from './auth.service';
import type { SessionUser } from './auth.types';
import { readCookie } from './cookies';

/** A request to a page anyone can open: `user` is there when the viewer is logged in. */
export type MaybeAuthenticatedRequest = Request & { user?: SessionUser };

/**
 * For what anyone may see without logging in (a character's page): lets every request through,
 * and sets `req.user` when it carries a valid session, so the answer can still differ for the
 * logged-in viewer (their own character). It doesn't re-sync the session with Discord (the
 * `AuthGuard`'s pages do): nothing here depends on the viewer's roles.
 */
@Injectable()
export class OptionalAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<MaybeAuthenticatedRequest>();
    const token = readCookie(req, SESSION_COOKIE);
    const user = token ? await this.authService.findUserBySessionToken(token) : null;
    if (user) req.user = user;
    return true;
  }
}
