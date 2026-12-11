import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AssistedHostSchema,
  CheckInAnswerSchema,
  ReportNoteSchema,
  ReportReplySchema,
  ReportSeveritySchema,
  ReportTransitionSchema,
  type AssistedHost,
  type CheckInAnswerInput,
  type ReportNoteInput,
  type ReportSeverity,
  type ReportTransition,
} from '@homebridge/shared';
import { z } from 'zod';
import { AdminRole, type AuthContext, CurrentAuth, Roles } from '../auth/auth.decorators.js';
import { ProblemException } from '../common/problem.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CheckInsService } from './check-ins.service.js';
import { CoordinatorService, type CheckInView, type ReportView } from './coordinator.service.js';
import { ReportsService } from './reports.service.js';

const uuid = (code: string, what: string) =>
  new ParseUUIDPipe({
    version: '4',
    exceptionFactory: () => new ProblemException(HttpStatus.NOT_FOUND, code, `${what} not found`),
  });
const reportId = uuid('REPORT_NOT_FOUND', 'Report');

const ReportViewSchema = z.enum(['open', 'mine', 'closed']).default('open');
const CheckInViewSchema = z
  .enum(['problems', 'overdue', 'upcoming', 'answered'])
  .default('problems');

/** People answering their own check-ins (a trusted contact with EDIT can answer for the host). */
@ApiTags('check-ins')
@Controller('check-ins')
export class CheckInsController {
  constructor(private readonly checkIns: CheckInsService) {}

  @Roles('STUDENT', 'HOST')
  @Get()
  due(@CurrentAuth() auth: AuthContext) {
    return this.checkIns.due(auth);
  }

  @Roles('STUDENT', 'HOST')
  @Post(':id')
  @HttpCode(HttpStatus.OK)
  answer(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('CHECK_IN_NOT_FOUND', 'Check-in')) id: string,
    @Body(new ZodValidationPipe(CheckInAnswerSchema)) input: CheckInAnswerInput,
  ) {
    return this.checkIns.answer(auth, id, input);
  }
}

/** The reporter's view of their own reports. */
@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Roles('STUDENT', 'HOST')
  @Get()
  mine(@CurrentAuth() auth: AuthContext) {
    return this.reports.mine(auth);
  }

  @Roles('STUDENT', 'HOST')
  @Get(':id')
  get(@CurrentAuth() auth: AuthContext, @Param('id', reportId) id: string) {
    return this.reports.get(auth, id);
  }

  @Roles('STUDENT', 'HOST')
  @Post(':id/reply')
  @HttpCode(HttpStatus.NO_CONTENT)
  async reply(
    @CurrentAuth() auth: AuthContext,
    @Param('id', reportId) id: string,
    @Body(new ZodValidationPipe(ReportReplySchema)) input: { body: string },
  ) {
    await this.reports.reply(auth, id, input.body);
  }
}

/** Coordinator console (ADR-0014): ADMIN accounts with the COORDINATOR role only. */
@ApiTags('coordinator')
@Roles('ADMIN')
@AdminRole('COORDINATOR')
@Controller('coordinator')
export class CoordinatorController {
  constructor(private readonly coordinator: CoordinatorService) {}

  @Get('overview')
  overview(@CurrentAuth() auth: AuthContext) {
    return this.coordinator.overview(auth);
  }

  @Get('reports')
  reports(
    @CurrentAuth() auth: AuthContext,
    @Query('view', new ZodValidationPipe(ReportViewSchema)) view: ReportView,
  ) {
    return this.coordinator.reports(auth, view);
  }

  @Get('reports/:id')
  report(@CurrentAuth() auth: AuthContext, @Param('id', reportId) id: string) {
    return this.coordinator.report(auth, id);
  }

  @Post('reports/:id/assign')
  @HttpCode(HttpStatus.NO_CONTENT)
  async assign(@CurrentAuth() auth: AuthContext, @Param('id', reportId) id: string) {
    await this.coordinator.assign(auth, id);
  }

  @Post('reports/:id/transition')
  @HttpCode(HttpStatus.NO_CONTENT)
  async transition(
    @CurrentAuth() auth: AuthContext,
    @Param('id', reportId) id: string,
    @Body(new ZodValidationPipe(ReportTransitionSchema)) input: ReportTransition,
  ) {
    await this.coordinator.transition(auth, id, input);
  }

  @Post('reports/:id/notes')
  @HttpCode(HttpStatus.NO_CONTENT)
  async note(
    @CurrentAuth() auth: AuthContext,
    @Param('id', reportId) id: string,
    @Body(new ZodValidationPipe(ReportNoteSchema)) input: ReportNoteInput,
  ) {
    await this.coordinator.addNote(auth, id, input);
  }

  @Patch('reports/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async severity(
    @CurrentAuth() auth: AuthContext,
    @Param('id', reportId) id: string,
    @Body(new ZodValidationPipe(ReportSeveritySchema)) input: { severity: ReportSeverity },
  ) {
    await this.coordinator.setSeverity(auth, id, input.severity);
  }

  @Get('check-ins')
  checkIns(@Query('view', new ZodValidationPipe(CheckInViewSchema)) view: CheckInView) {
    return this.coordinator.checkIns(view);
  }

  @Get('hosts')
  hosts() {
    return this.coordinator.hosts();
  }

  @Post('hosts')
  createHost(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(AssistedHostSchema)) input: AssistedHost,
  ) {
    return this.coordinator.createHost(auth, input);
  }

  @Post('hosts/:id/resend')
  @HttpCode(HttpStatus.OK)
  resend(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid('HOST_NOT_FOUND', 'Host')) id: string,
  ) {
    return this.coordinator.resend(auth, id);
  }
}
