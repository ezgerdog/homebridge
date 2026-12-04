import { Controller, Get, Inject } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type pg from 'pg';
import { Public } from '../auth/auth.decorators.js';
import { DB_POOL } from '../database/database.module.js';

export interface UniversityView {
  id: string;
  nameEn: string;
  nameTr: string;
  city: string;
  isDemo: boolean;
}

/** Reference data for onboarding (university picker). */
@ApiTags('universities')
@Public()
@Controller('universities')
export class UniversitiesController {
  constructor(@Inject(DB_POOL) private readonly pool: pg.Pool) {}

  @Get()
  async list(): Promise<UniversityView[]> {
    const { rows } = await this.pool.query<UniversityView>(
      `SELECT id, name_en AS "nameEn", name_tr AS "nameTr", city, is_demo AS "isDemo"
       FROM university ORDER BY city, name_en`,
    );
    return rows;
  }
}
