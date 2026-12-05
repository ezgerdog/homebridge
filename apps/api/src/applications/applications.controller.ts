import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ApplicationCreateSchema,
  ApplicationRejectSchema,
  MeetingHeldSchema,
  MeetingProposalSchema,
  MessageCreateSchema,
  ReportCreateSchema,
  type ApplicationCreate,
  type MeetingProposal,
  type ReportCreate,
} from '@homebridge/shared';
import type { Response } from 'express';
import { z } from 'zod';
import {
  type AuthContext,
  ContactPermission,
  CurrentAuth,
  HostOnly,
  Roles,
} from '../auth/auth.decorators.js';
import { ProblemException } from '../common/problem.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { PhotoService } from '../profiles/photo.service.js';
import { ApplicationsService } from './applications.service.js';
import { ConversationsService } from './conversations.service.js';

const uuid = (code: string) =>
  new ParseUUIDPipe({
    version: '4',
    exceptionFactory: () => new ProblemException(HttpStatus.NOT_FOUND, code, 'Not found'),
  });
const AfterSchema = z.object({ after: z.iso.datetime({ offset: true }).optional() }).strict();

@ApiTags('applications')
@Controller()
export class ApplicationsController {
  constructor(
    private readonly applications: ApplicationsService,
    private readonly photos: PhotoService,
  ) {}

  @Roles('STUDENT')
  @Post('listings/:id/applications')
  apply(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('LISTING_NOT_FOUND')) listingId: string,
    @Body(new ZodValidationPipe(ApplicationCreateSchema)) input: ApplicationCreate,
  ) {
    return this.applications.apply(auth.userId, listingId, input);
  }

  @Roles('STUDENT', 'HOST')
  @Get('applications')
  list(@CurrentAuth() auth: AuthContext) {
    return auth.role === 'HOST'
      ? this.applications.listForHost(auth.userId, auth.actorId)
      : this.applications.listForStudent(auth.userId);
  }

  @Roles('STUDENT', 'HOST')
  @Get('applications/:id')
  get(@CurrentAuth() auth: AuthContext, @Param('id', uuid('APPLICATION_NOT_FOUND')) id: string) {
    return this.applications.get(auth, id);
  }

  @Roles('STUDENT')
  @Post('applications/:id/withdraw')
  @HttpCode(HttpStatus.NO_CONTENT)
  async withdraw(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('APPLICATION_NOT_FOUND')) id: string,
  ) {
    await this.applications.withdraw(auth.userId, id);
  }

  @Roles('HOST')
  @HostOnly()
  @Post('applications/:id/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  async reject(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('APPLICATION_NOT_FOUND')) id: string,
    @Body(new ZodValidationPipe(ApplicationRejectSchema)) body: { note?: string },
  ) {
    await this.applications.reject(auth.userId, id, body.note);
  }

  @Roles('HOST')
  @HostOnly()
  @Post('applications/:id/offer')
  @HttpCode(HttpStatus.OK)
  offer(@CurrentAuth() auth: AuthContext, @Param('id', uuid('APPLICATION_NOT_FOUND')) id: string) {
    return this.applications.offer(auth.userId, id);
  }

  @Roles('STUDENT', 'HOST')
  @Post('applications/:id/meetings')
  propose(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('APPLICATION_NOT_FOUND')) id: string,
    @Body(new ZodValidationPipe(MeetingProposalSchema)) input: MeetingProposal,
  ) {
    return this.applications.proposeMeeting(auth, id, input);
  }

  @Roles('STUDENT', 'HOST')
  @Post('meetings/:id/confirm')
  @HttpCode(HttpStatus.NO_CONTENT)
  async confirm(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('MEETING_NOT_FOUND')) id: string,
  ) {
    await this.applications.respondMeeting(auth, id, 'confirm');
  }

  @Roles('STUDENT', 'HOST')
  @Post('meetings/:id/decline')
  @HttpCode(HttpStatus.NO_CONTENT)
  async decline(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('MEETING_NOT_FOUND')) id: string,
  ) {
    await this.applications.respondMeeting(auth, id, 'decline');
  }

  @Roles('STUDENT', 'HOST')
  @Post('meetings/:id/cancel')
  @HttpCode(HttpStatus.NO_CONTENT)
  async cancel(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('MEETING_NOT_FOUND')) id: string,
  ) {
    await this.applications.respondMeeting(auth, id, 'cancel');
  }

  @Roles('STUDENT', 'HOST')
  @Post('meetings/:id/held')
  @HttpCode(HttpStatus.NO_CONTENT)
  async held(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('MEETING_NOT_FOUND')) id: string,
    @Body(new ZodValidationPipe(MeetingHeldSchema)) body: { held: boolean },
  ) {
    await this.applications.confirmHeld(auth, id, body.held);
  }

  /** The other party's profile photo, only within an application they share. */
  @Roles('STUDENT', 'HOST')
  @Get('applications/:id/photo')
  async photo(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('APPLICATION_NOT_FOUND')) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const owner = await this.applications.photoOwner(auth, id);
    const photo = await this.photos.get(owner);
    if (!photo)
      throw new ProblemException(HttpStatus.NOT_FOUND, 'PHOTO_NOT_FOUND', 'No profile photo');
    res
      .status(200)
      .set({
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'private, max-age=300',
        'Content-Disposition': 'inline',
      })
      .send(photo.content);
  }

  @Roles('STUDENT', 'HOST')
  @Get('me/activity')
  activity(@CurrentAuth() auth: AuthContext) {
    return this.applications.activity(auth);
  }
}

@ApiTags('messages')
@ContactPermission('MESSAGE')
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Roles('STUDENT', 'HOST')
  @Get()
  inbox(@CurrentAuth() auth: AuthContext) {
    return this.conversations.inbox(auth);
  }

  @Roles('STUDENT', 'HOST')
  @Get(':id')
  get(@CurrentAuth() auth: AuthContext, @Param('id', uuid('CONVERSATION_NOT_FOUND')) id: string) {
    return this.conversations.get(auth, id);
  }

  @Roles('STUDENT', 'HOST')
  @Get(':id/messages')
  messages(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('CONVERSATION_NOT_FOUND')) id: string,
    @Query(new ZodValidationPipe(AfterSchema)) query: { after?: string },
  ) {
    return this.conversations.messages(auth, id, query.after);
  }

  @Roles('STUDENT', 'HOST')
  @Post(':id/messages')
  send(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('CONVERSATION_NOT_FOUND')) id: string,
    @Body(new ZodValidationPipe(MessageCreateSchema)) body: { body: string },
  ) {
    return this.conversations.send(auth, id, body.body);
  }

  @Roles('STUDENT', 'HOST')
  @Post(':id/reports')
  report(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('CONVERSATION_NOT_FOUND')) id: string,
    @Body(new ZodValidationPipe(ReportCreateSchema)) input: ReportCreate,
  ) {
    return this.conversations.report(auth, id, input);
  }
}
