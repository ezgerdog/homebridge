import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  EmailOnlySchema,
  LoginSchema,
  PasswordResetConfirmSchema,
  RegisterSchema,
  VerifyEmailSchema,
  type LoginInput,
  type PublicUser,
  type RegisterInput,
} from '@homebridge/shared';
import type { ExecutionContext } from '@nestjs/common';
import type { Response } from 'express';
import type { z } from 'zod';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { APP_CONFIG, type AppConfig } from '../config/env.js';
import {
  type AuthContext,
  type AuthedRequest,
  ContactPermission,
  CurrentAuth,
  Public,
} from './auth.decorators.js';
import { AuthService, type RequestMeta } from './auth.service.js';
import { serializeSessionCookie } from './cookies.js';

/** Per-IP limit for credential endpoints, read from config at request time. */
const authLimit = (ctx: ExecutionContext): number =>
  (ctx.switchToHttp().getRequest<AuthedRequest>().app.locals['hbConfig'] as AppConfig)
    .authRateLimitPerMinute;
const STRICT = { default: { limit: authLimit, ttl: 60_000 } };

const ACCEPTED = { status: 'ACCEPTED' } as const;

function meta(req: AuthedRequest): RequestMeta {
  const ua = req.headers['user-agent'];
  return { ...(req.id ? { requestId: String(req.id) } : {}), ...(ua ? { userAgent: ua } : {}) };
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Always 202 with the same body, whether or not the email is already registered. */
  @Public()
  @Throttle(STRICT)
  @Post('register')
  @HttpCode(HttpStatus.ACCEPTED)
  async register(
    @Body(new ZodValidationPipe(RegisterSchema)) body: RegisterInput,
    @Req() req: AuthedRequest,
  ) {
    await this.auth.register(body, meta(req));
    return ACCEPTED;
  }

  @Public()
  @Throttle(STRICT)
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  async verifyEmail(
    @Body(new ZodValidationPipe(VerifyEmailSchema)) body: z.infer<typeof VerifyEmailSchema>,
    @Req() req: AuthedRequest,
  ) {
    await this.auth.verifyEmail(body.token, meta(req));
    return { status: 'EMAIL_VERIFIED' };
  }

  @Public()
  @Throttle(STRICT)
  @Post('resend-verification')
  @HttpCode(HttpStatus.ACCEPTED)
  async resendVerification(
    @Body(new ZodValidationPipe(EmailOnlySchema)) body: z.infer<typeof EmailOnlySchema>,
  ) {
    await this.auth.resendVerification(body.email);
    return ACCEPTED;
  }

  @Public()
  @Throttle(STRICT)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(LoginSchema)) body: LoginInput,
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ user: PublicUser }> {
    const { token, user } = await this.auth.login(body, meta(req));
    res.setHeader(
      'Set-Cookie',
      serializeSessionCookie(this.config, token, this.config.sessionTtlDays * 86_400),
    );
    res.setHeader('Cache-Control', 'no-store');
    return { user };
  }

  @Post('logout')
  @ContactPermission('NONE')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @CurrentAuth() auth: AuthContext,
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.logout(auth.sessionId, auth.actorId, meta(req));
    res.setHeader('Set-Cookie', serializeSessionCookie(this.config, '', 0));
  }

  @Public()
  @Throttle(STRICT)
  @Post('password-reset/request')
  @HttpCode(HttpStatus.ACCEPTED)
  async requestReset(
    @Body(new ZodValidationPipe(EmailOnlySchema)) body: z.infer<typeof EmailOnlySchema>,
  ) {
    await this.auth.requestPasswordReset(body.email);
    return ACCEPTED;
  }

  @Public()
  @Throttle(STRICT)
  @Post('password-reset/confirm')
  @HttpCode(HttpStatus.OK)
  async confirmReset(
    @Body(new ZodValidationPipe(PasswordResetConfirmSchema))
    body: z.infer<typeof PasswordResetConfirmSchema>,
    @Req() req: AuthedRequest,
  ) {
    await this.auth.confirmPasswordReset(body.token, body.newPassword, meta(req));
    return { status: 'PASSWORD_UPDATED' };
  }

  @Get('me')
  async me(
    @CurrentAuth() auth: AuthContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{
    user: PublicUser;
    actingFor?: { hostName: string; contactName: string; permissions: string[] };
    adminRoles?: string[];
  }> {
    res.setHeader('Cache-Control', 'no-store');
    // The signed-in person, plus whom they act for when they are a trusted contact.
    const user = await this.auth.me(auth.actorId);
    return auth.contact
      ? {
          user,
          actingFor: {
            hostName: auth.contact.hostName,
            contactName: auth.contact.name,
            permissions: auth.contact.permissions,
          },
        }
      : auth.adminRoles
        ? { user, adminRoles: auth.adminRoles }
        : { user };
  }
}
