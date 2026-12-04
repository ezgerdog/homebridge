import { Controller, Get, HttpCode, HttpStatus, Inject } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type pg from 'pg';
import { Public } from '../auth/auth.decorators.js';
import { ProblemException } from '../common/problem.js';
import { DB_POOL } from '../database/database.module.js';

const READY_TIMEOUT_MS = 1_500;

export interface LivenessResponse {
  status: 'ok';
  service: 'homebridge-api';
  uptimeSeconds: number;
}

export interface ReadinessResponse {
  status: 'ok';
  checks: { database: 'ok' };
}

@ApiTags('health')
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(@Inject(DB_POOL) private readonly pool: pg.Pool) {}

  @Get()
  @ApiOperation({ summary: 'Liveness: the process is running. Does not touch dependencies.' })
  @ApiOkResponse({ description: 'The API process is alive.' })
  live(): LivenessResponse {
    return { status: 'ok', service: 'homebridge-api', uptimeSeconds: Math.round(process.uptime()) };
  }

  @Get('ready')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Readiness: the database is reachable and migrated.' })
  @ApiOkResponse({ description: 'Ready to serve traffic.' })
  @ApiServiceUnavailableResponse({
    description: 'A dependency is unavailable (application/problem+json).',
  })
  async ready(): Promise<ReadinessResponse> {
    try {
      const migrated = await withTimeout(
        this.pool.query<{ migrated: boolean }>(
          `SELECT to_regclass('public.app_user') IS NOT NULL AS migrated`,
        ),
        READY_TIMEOUT_MS,
      );
      if (!migrated.rows[0]?.migrated) {
        throw new ProblemException(
          HttpStatus.SERVICE_UNAVAILABLE,
          'DATABASE_NOT_MIGRATED',
          'Database schema is missing',
          'Run the database migrations before starting the API.',
        );
      }
    } catch (error) {
      if (error instanceof ProblemException) throw error;
      throw new ProblemException(
        HttpStatus.SERVICE_UNAVAILABLE,
        'DATABASE_UNAVAILABLE',
        'Database is unavailable',
      );
    }
    return { status: 'ok', checks: { database: 'ok' } };
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out after ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
