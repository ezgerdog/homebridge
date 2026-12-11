import { type DynamicModule, Module, type Type } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { randomUUID } from 'node:crypto';
import { LoggerModule } from 'nestjs-pino';
import { AuditService } from './audit/audit.service.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthRepository } from './auth/auth.repository.js';
import { AuthService } from './auth/auth.service.js';
import { OriginGuard } from './auth/origin.guard.js';
import { SessionGuard } from './auth/session.guard.js';
import { APP_CONFIG, type AppConfig } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import {
  ApplicationsController,
  ConversationsController,
} from './applications/applications.controller.js';
import { ContactAuditInterceptor } from './contacts/contact-audit.interceptor.js';
import { ContactsController } from './contacts/contacts.controller.js';
import { ContactsService } from './contacts/contacts.service.js';
import { CheckInsService } from './coordinator/check-ins.service.js';
import {
  CheckInsController,
  CoordinatorController,
  ReportsController,
} from './coordinator/coordinator.controller.js';
import { CoordinatorService } from './coordinator/coordinator.service.js';
import { ReportsService } from './coordinator/reports.service.js';
import { AgreementsController } from './agreements/agreements.controller.js';
import { AgreementsService } from './agreements/agreements.service.js';
import { ApplicationsService } from './applications/applications.service.js';
import { ConversationsService } from './applications/conversations.service.js';
import { ListingsController } from './listings/listings.controller.js';
import { ListingsRepository } from './listings/listings.repository.js';
import { ListingsService } from './listings/listings.service.js';
import { LogMailer, MAILER, type Mailer } from './mail/mailer.js';
import { PhotoController } from './profiles/photo.controller.js';
import { PhotoService } from './profiles/photo.service.js';
import { ProfilesController } from './profiles/profiles.controller.js';
import { ProfilesRepository } from './profiles/profiles.repository.js';
import { ProfilesService } from './profiles/profiles.service.js';
import { UniversitiesController } from './universities/universities.controller.js';

const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;

export interface AppModuleOptions {
  /** Extra modules mounted on the real application stack (tests). */
  extraImports?: Type[];
  /** Replaces the log mailer (tests capture emails in memory). */
  mailer?: Mailer;
}

@Module({})
export class AppModule {
  static forRoot(config: AppConfig, options: AppModuleOptions = {}): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [
        LoggerModule.forRoot({
          pinoHttp: {
            level: config.logLevel,
            // Reuse a well-formed incoming X-Request-Id, otherwise generate one, and echo it back.
            genReqId: (req, res) => {
              const incoming = req.headers['x-request-id'];
              const id =
                typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID();
              res.setHeader('X-Request-Id', id);
              return id;
            },
            redact: {
              paths: [
                'req.headers.authorization',
                'req.headers.cookie',
                'res.headers["set-cookie"]',
              ],
              censor: '[redacted]',
            },
            autoLogging: { ignore: (req) => req.url?.startsWith('/api/v1/health') ?? false },
          },
        }),
        ThrottlerModule.forRoot({
          throttlers: [{ name: 'default', ttl: 60_000, limit: config.rateLimitPerMinute }],
        }),
        DatabaseModule,
        ...(options.extraImports ?? []),
      ],
      controllers: [
        HealthController,
        AuthController,
        ProfilesController,
        PhotoController,
        ListingsController,
        ApplicationsController,
        ConversationsController,
        AgreementsController,
        ContactsController,
        CheckInsController,
        ReportsController,
        CoordinatorController,
        UniversitiesController,
      ],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        options.mailer
          ? { provide: MAILER, useValue: options.mailer }
          : { provide: MAILER, useClass: LogMailer },
        AuditService,
        AuthRepository,
        AuthService,
        ProfilesRepository,
        ProfilesService,
        PhotoService,
        ListingsRepository,
        ListingsService,
        ApplicationsService,
        ConversationsService,
        AgreementsService,
        ContactsService,
        CheckInsService,
        ReportsService,
        CoordinatorService,
        // Guards run in this order: reject foreign origins, then rate-limit, then authenticate.
        { provide: APP_GUARD, useClass: OriginGuard },
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: SessionGuard },
        { provide: APP_INTERCEPTOR, useClass: ContactAuditInterceptor },
      ],
      exports: [APP_CONFIG],
    };
  }
}
