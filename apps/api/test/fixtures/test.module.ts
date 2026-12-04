import { Body, Controller, Get, HttpStatus, Module, Post } from '@nestjs/common';
import { z } from 'zod';
import { Public } from '../../src/auth/auth.decorators.js';
import { ProblemException } from '../../src/common/problem.js';
import { ZodValidationPipe } from '../../src/common/zod-validation.pipe.js';

export const EchoSchema = z.object({
  displayName: z.string().trim().min(1).max(60),
  budget: z.object({ max: z.number().int().min(0), mandatory: z.boolean() }),
  assistanceHours: z.number().int().min(0).max(6),
});

/** Test-only routes used to exercise validation, error mapping and rate limiting. */
@Public()
@Controller('test')
class PublicTestController {
  @Post('echo')
  echo(@Body(new ZodValidationPipe(EchoSchema)) body: z.infer<typeof EchoSchema>) {
    return body;
  }

  @Get('boom')
  boom(): never {
    throw new Error('database password is hunter2'); // must never reach the client
  }

  @Get('conflict')
  conflict(): never {
    throw new ProblemException(
      HttpStatus.CONFLICT,
      'LISTING_ALREADY_RESERVED',
      'This room is already reserved',
    );
  }

  @Get('ping')
  ping() {
    return { pong: true };
  }
}

/** No @Public(): proves that routes are protected by default. */
@Controller('test-private')
class PrivateTestController {
  @Get()
  secret() {
    return { secret: true };
  }
}

@Module({ controllers: [PublicTestController, PrivateTestController] })
export class TestModule {}
