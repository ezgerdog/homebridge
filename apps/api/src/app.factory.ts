import 'reflect-metadata';
import { VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule, type AppModuleOptions } from './app.module.js';
import { ProblemDetailsFilter } from './common/problem-details.filter.js';
import { PHOTO_MAX_UPLOAD_BYTES, PHOTO_UPLOAD_TYPES } from './profiles/photo.service.js';
import type { AppConfig } from './config/env.js';

export const API_PREFIX = 'api';
export const DOCS_PATH = 'api/docs';

/**
 * Builds the fully configured application. Used by main.ts and by the e2e tests, so
 * tests exercise the same middleware, filters, guards and routing as production.
 */
export async function createApp(
  config: AppConfig,
  options: AppModuleOptions = {},
): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config, options), {
    bufferLogs: true,
    bodyParser: false,
  });
  app.useLogger(app.get(Logger));

  // Read by request-time resolvers (e.g. the stricter auth rate limit).
  (app.getHttpAdapter().getInstance() as { locals: Record<string, unknown> }).locals['hbConfig'] =
    config;
  // Lets rate limiting and audit logs see the real client IP behind the web app's proxy.
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.use(helmet());
  app.useBodyParser('json', { limit: '100kb' });
  // Profile photo uploads arrive as raw image bytes (re-encoded by PhotoService).
  app.useBodyParser('raw', { type: PHOTO_UPLOAD_TYPES, limit: PHOTO_MAX_UPLOAD_BYTES });
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    exposedHeaders: ['X-Request-Id'],
  });

  app.setGlobalPrefix(API_PREFIX);
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();

  if (config.apiDocsEnabled) {
    const document = SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('Porchlight API')
        .setDescription(
          'REST API for Porchlight (portfolio prototype). Errors use RFC 9457 application/problem+json with a stable `code`.',
        )
        .setVersion('0.1.0')
        .build(),
    );
    SwaggerModule.setup(DOCS_PATH, app, document, { jsonDocumentUrl: `${DOCS_PATH}-json` });
  }

  return app;
}
