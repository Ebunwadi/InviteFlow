import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Request } from 'express';
import { AuthService } from './auth.service';
import { PublicUser } from './types';
import { sessionCookieName } from './auth.utils';

export interface RequestWithUser extends Request { user: PublicUser; }

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithUser>();
    const token: string | undefined = request.cookies?.[sessionCookieName()];
    const user = await this.auth.getUserByToken(token);
    if (!user) throw new UnauthorizedException('Please sign in');
    request.user = user;
    return true;
  }
}
