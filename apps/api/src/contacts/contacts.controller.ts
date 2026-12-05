import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  ContactInviteSchema,
  ContactPermissionsSchema,
  ContactRegisterSchema,
  TokenSchema,
  type ContactInvite,
  type ContactPermission,
  type ContactRegister,
} from '@homebridge/shared';
import type { Response } from 'express';
import {
  type AuthContext,
  type AuthedRequest,
  ContactPermission as NeedsContactPermission,
  CurrentAuth,
  HostOnly,
  Public,
  Roles,
} from '../auth/auth.decorators.js';
import { AuthRepository } from '../auth/auth.repository.js';
import { serializeSessionCookie } from '../auth/cookies.js';
import { generateToken } from '../auth/crypto.js';
import { ProblemException } from '../common/problem.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { APP_CONFIG, type AppConfig } from '../config/env.js';
import { ContactsService } from './contacts.service.js';

const uuid = new ParseUUIDPipe({
  version: '4',
  exceptionFactory: () =>
    new ProblemException(HttpStatus.NOT_FOUND, 'CONTACT_NOT_FOUND', 'Contact not found'),
});
const tokenPipe = new ZodValidationPipe(TokenSchema);
const STRICT = { default: { limit: 10, ttl: 60_000 } };

@ApiTags('contacts')
@Controller('contacts')
export class ContactsController {
  constructor(
    private readonly contacts: ContactsService,
    private readonly authRepo: AuthRepository,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  // Managing contacts is the host's own business, never a contact's.
  @Roles('HOST')
  @HostOnly()
  @Get()
  list(@CurrentAuth() auth: AuthContext) {
    return this.contacts.list(auth.userId);
  }

  @Roles('HOST')
  @HostOnly()
  @Post()
  invite(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(ContactInviteSchema)) input: ContactInvite,
  ) {
    return this.contacts.invite(auth.userId, input);
  }

  @Roles('HOST')
  @HostOnly()
  @Patch(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async permissions(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(ContactPermissionsSchema))
    body: { permissions: ContactPermission[] },
  ) {
    await this.contacts.setPermissions(auth.userId, id, body.permissions);
  }

  @Roles('HOST')
  @HostOnly()
  @Post(':id/renew')
  renew(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.contacts.renew(auth.userId, id);
  }

  @Roles('HOST')
  @HostOnly()
  @Post(':id/revoke')
  @HttpCode(HttpStatus.NO_CONTENT)
  async revoke(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string) {
    await this.contacts.revoke(auth.userId, id);
  }

  @Public()
  @Throttle(STRICT)
  @Get('invitations/:token')
  invitation(@Param('token', tokenPipe) token: string) {
    return this.contacts.invitation(token);
  }

  @Public()
  @Throttle(STRICT)
  @Post('invitations/:token/register')
  async register(
    @Param('token', tokenPipe) token: string,
    @Body(new ZodValidationPipe(ContactRegisterSchema)) input: ContactRegister,
    @Req() req: AuthedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { userId, signedIn } = await this.contacts.register(token, input);
    if (signedIn) {
      const session = generateToken();
      await this.authRepo.insertSession(
        userId,
        session.hash,
        this.config.sessionTtlDays,
        req.headers['user-agent'],
      );
      res.setHeader(
        'Set-Cookie',
        serializeSessionCookie(this.config, session.token, this.config.sessionTtlDays * 86_400),
      );
    }
    res.status(signedIn ? HttpStatus.CREATED : HttpStatus.ACCEPTED);
    return { status: signedIn ? 'SIGNED_IN' : 'VERIFY_EMAIL' };
  }

  @Roles('CONTACT')
  @NeedsContactPermission('NONE')
  @Post('invitations/:token/accept')
  @HttpCode(HttpStatus.NO_CONTENT)
  async accept(@CurrentAuth() auth: AuthContext, @Param('token', tokenPipe) token: string) {
    await this.contacts.accept(auth, token);
  }
}
