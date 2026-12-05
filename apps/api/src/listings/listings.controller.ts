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
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ListingCreateSchema,
  ListingPatchSchema,
  ListingSearchSchema,
  type ListingCreate,
  type ListingPatch,
  type ListingSearch,
} from '@homebridge/shared';
import {
  type AuthContext,
  type AuthedRequest,
  CurrentAuth,
  HostOnly,
  Roles,
} from '../auth/auth.decorators.js';
import { ProblemException } from '../common/problem.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { ListingsService } from './listings.service.js';

const uuid = new ParseUUIDPipe({
  version: '4',
  exceptionFactory: () =>
    new ProblemException(HttpStatus.NOT_FOUND, 'LISTING_NOT_FOUND', 'Listing not found'),
});
const rid = (req: AuthedRequest) => (req.id ? String(req.id) : undefined);

@ApiTags('listings')
@Controller('listings')
export class ListingsController {
  constructor(private readonly listings: ListingsService) {}

  /** Students: published listings, filtered, with compatibility and reasons. */
  @Roles('STUDENT')
  @Get('search')
  search(
    @CurrentAuth() auth: AuthContext,
    @Query(new ZodValidationPipe(ListingSearchSchema)) filters: ListingSearch,
  ) {
    return this.listings.search(auth.userId, filters);
  }

  @Roles('HOST')
  @Get('mine')
  mine(@CurrentAuth() auth: AuthContext) {
    return this.listings.mine(auth.userId);
  }

  @Roles('HOST')
  @Post()
  create(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(ListingCreateSchema)) input: ListingCreate,
    @Req() req: AuthedRequest,
  ) {
    return this.listings.create(auth.userId, input, rid(req));
  }

  @Roles('STUDENT', 'HOST')
  @Get(':id')
  get(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.listings.getForViewer(auth, id);
  }

  @Roles('HOST')
  @Patch(':id')
  update(
    @CurrentAuth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @Body(new ZodValidationPipe(ListingPatchSchema)) patch: ListingPatch,
    @Req() req: AuthedRequest,
  ) {
    return this.listings.update(auth.userId, id, patch, rid(req));
  }

  @Roles('HOST')
  @Post(':id/submit')
  @HttpCode(HttpStatus.OK)
  submit(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.listings.submit(auth.userId, id);
  }

  @Roles('HOST')
  @Post(':id/pause')
  @HttpCode(HttpStatus.OK)
  pause(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.listings.transition(auth.userId, id, 'pause');
  }

  @Roles('HOST')
  @Post(':id/resume')
  @HttpCode(HttpStatus.OK)
  resume(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.listings.transition(auth.userId, id, 'resume');
  }

  @Roles('HOST')
  @HostOnly()
  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  archive(@CurrentAuth() auth: AuthContext, @Param('id', uuid) id: string) {
    return this.listings.transition(auth.userId, id, 'archive');
  }
}
