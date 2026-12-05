import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AcceptAgreementSchema,
  AgreementNoteSchema,
  AgreementTermsSchema,
  type AgreementTerms,
} from '@homebridge/shared';
import { type AuthContext, CurrentAuth, HostOnly, Roles } from '../auth/auth.decorators.js';
import { ProblemException } from '../common/problem.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AgreementsService } from './agreements.service.js';

const uuid = new ParseUUIDPipe({
  version: '4',
  exceptionFactory: () =>
    new ProblemException(HttpStatus.NOT_FOUND, 'AGREEMENT_NOT_FOUND', 'Agreement not found'),
});

@ApiTags('agreements')
@Controller('agreements')
export class AgreementsController {
  constructor(private readonly agreements: AgreementsService) {}

  @Roles('STUDENT', 'HOST')
  @Get(':id')
  get(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.agreements.get(auth, id);
  }

  @Roles('HOST')
  @Put(':id/draft')
  @HttpCode(HttpStatus.NO_CONTENT)
  async draft(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(AgreementTermsSchema)) terms: AgreementTerms,
  ) {
    await this.agreements.saveDraft(auth, id, terms);
  }

  @Roles('STUDENT', 'HOST')
  @HostOnly()
  @Post(':id/versions')
  propose(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(AgreementTermsSchema)) terms: AgreementTerms,
  ) {
    return this.agreements.propose(auth, id, terms);
  }

  @Roles('STUDENT', 'HOST')
  @HostOnly()
  @Post(':id/accept')
  @HttpCode(HttpStatus.NO_CONTENT)
  async accept(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(AcceptAgreementSchema))
    body: { versionId: string; contentHash: string },
  ) {
    await this.agreements.accept(auth, id, body.versionId, body.contentHash);
  }

  @Roles('STUDENT')
  @Post(':id/request-changes')
  @HttpCode(HttpStatus.NO_CONTENT)
  async requestChanges(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(AgreementNoteSchema)) body: { note: string },
  ) {
    await this.agreements.requestChanges(auth, id, body.note);
  }

  @Roles('STUDENT')
  @Post(':id/decline')
  @HttpCode(HttpStatus.NO_CONTENT)
  async decline(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string) {
    await this.agreements.end(auth, id, 'decline');
  }

  @Roles('HOST')
  @HostOnly()
  @Post(':id/withdraw')
  @HttpCode(HttpStatus.NO_CONTENT)
  async withdraw(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string) {
    await this.agreements.end(auth, id, 'withdraw');
  }

  @Roles('STUDENT', 'HOST')
  @HostOnly()
  @Post(':id/reject-change')
  @HttpCode(HttpStatus.NO_CONTENT)
  async rejectChange(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string) {
    await this.agreements.end(auth, id, 'rejectChange');
  }

  @Roles('STUDENT', 'HOST')
  @HostOnly()
  @Post(':id/withdraw-change')
  @HttpCode(HttpStatus.NO_CONTENT)
  async withdrawChange(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string) {
    await this.agreements.end(auth, id, 'withdrawChange');
  }
}
