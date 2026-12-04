import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import pg from 'pg';
import { APP_CONFIG, type AppConfig } from '../config/env.js';

export const DB_POOL = Symbol('DB_POOL');

// Return SQL `date` values as 'YYYY-MM-DD' strings instead of JS Dates in the server's
// local time zone, which would shift calendar dates (move-in, stay dates) across zones.
const PG_DATE_OID = 1082;
pg.types.setTypeParser(PG_DATE_OID, (value) => value);

/**
 * Temporary data-access layer: a plain `pg` pool. The Prisma client replaces it once
 * models are generated (ADR-0004); modules should depend on DB_POOL only through
 * repositories, never in controllers.
 */
@Injectable()
class PoolLifecycle implements OnApplicationShutdown {
  constructor(@Inject(DB_POOL) private readonly pool: pg.Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}

@Global()
@Module({
  providers: [
    {
      provide: DB_POOL,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new pg.Pool({
          connectionString: config.databaseUrl,
          max: 10,
          connectionTimeoutMillis: 2_000,
          idleTimeoutMillis: 30_000,
          application_name: 'homebridge-api',
        }),
    },
    PoolLifecycle,
  ],
  exports: [DB_POOL],
})
export class DatabaseModule {}
