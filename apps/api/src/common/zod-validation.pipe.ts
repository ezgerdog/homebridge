import { HttpStatus, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';
import { ProblemException } from './problem.js';

/**
 * Validates and parses a request part with a Zod schema. The same schemas will live in
 * a shared package so the web app validates forms with identical rules.
 *
 * @example
 *   @Post() create(@Body(new ZodValidationPipe(CreateListingSchema)) body: CreateListing) {}
 */
export class ZodValidationPipe<S extends z.ZodType> implements PipeTransform<unknown, z.output<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.output<S> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new ProblemException(
      HttpStatus.BAD_REQUEST,
      'VALIDATION_FAILED',
      'The request contains invalid fields',
      undefined,
      result.error.issues.map((issue) => ({
        path: issue.path.map(String).join('.'),
        code: issue.code,
        message: issue.message,
      })),
    );
  }
}
