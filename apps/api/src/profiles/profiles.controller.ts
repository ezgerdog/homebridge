import { Body, Controller, Get, HttpCode, HttpStatus, Patch, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  HostProfilePatchSchema,
  StudentProfilePatchSchema,
  type HostProfilePatch,
  type StudentProfilePatch,
} from '@homebridge/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  type AuthContext,
  type AuthedRequest,
  CurrentAuth,
  Roles,
} from '../auth/auth.decorators.js';
import { ProfilesService } from './profiles.service.js';

/** The signed-in user's own profile. Other users' public profiles arrive with listings/applications. */
@ApiTags('profiles')
@Controller('profiles/me')
export class ProfilesController {
  constructor(private readonly profiles: ProfilesService) {}

  @Get()
  get(@CurrentAuth() auth: AuthContext) {
    return this.profiles.get(auth.userId, auth.role);
  }

  @Roles('STUDENT')
  @Patch('student')
  updateStudent(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(StudentProfilePatchSchema)) patch: StudentProfilePatch,
    @Req() req: AuthedRequest,
  ) {
    return this.profiles.updateStudent(auth.userId, patch, req.id ? String(req.id) : undefined);
  }

  @Roles('HOST')
  @Patch('host')
  updateHost(
    @CurrentAuth() auth: AuthContext,
    @Body(new ZodValidationPipe(HostProfilePatchSchema)) patch: HostProfilePatch,
    @Req() req: AuthedRequest,
  ) {
    return this.profiles.updateHost(auth.userId, patch, req.id ? String(req.id) : undefined);
  }

  @Roles('STUDENT', 'HOST')
  @Post('complete-onboarding')
  @HttpCode(HttpStatus.OK)
  complete(@CurrentAuth() auth: AuthContext) {
    return this.profiles.completeOnboarding(auth.userId, auth.role as 'STUDENT' | 'HOST');
  }
}
