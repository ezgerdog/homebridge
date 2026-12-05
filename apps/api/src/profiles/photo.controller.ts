import {
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import {
  type AuthContext,
  type AuthedRequest,
  CurrentAuth,
  HostOnly,
  Roles,
} from '../auth/auth.decorators.js';
import { ProblemException } from '../common/problem.js';
import { PHOTO_UPLOAD_TYPES, PhotoService } from './photo.service.js';

/** The signed-in user's own profile photo. Uploads are raw image bodies, not multipart. */
@ApiTags('profiles')
@Controller('profiles/me/photo')
export class PhotoController {
  constructor(private readonly photos: PhotoService) {}

  @Roles('STUDENT', 'HOST')
  @HostOnly()
  @Put()
  @HttpCode(HttpStatus.NO_CONTENT)
  async upload(
    @CurrentAuth() auth: AuthContext,
    @Headers('content-type') contentType: string | undefined,
    @Req() req: AuthedRequest,
  ): Promise<void> {
    const type = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    if (!PHOTO_UPLOAD_TYPES.includes(type)) {
      throw new ProblemException(
        HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        'UNSUPPORTED_MEDIA_TYPE',
        'Send the photo as image/jpeg, image/png or image/webp',
      );
    }
    await this.photos.save(
      auth.userId,
      auth.role as 'STUDENT' | 'HOST',
      req.body as Buffer,
      req.id ? String(req.id) : undefined,
    );
  }

  @Roles('STUDENT', 'HOST')
  @Get()
  async get(@CurrentAuth() auth: AuthContext, @Res() res: Response): Promise<void> {
    const photo = await this.photos.get(auth.userId);
    if (!photo) {
      throw new ProblemException(HttpStatus.NOT_FOUND, 'PHOTO_NOT_FOUND', 'No profile photo');
    }
    res
      .status(200)
      .set({
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'private, max-age=300',
        ETag: `"${photo.sha256}"`,
        'Content-Disposition': 'inline',
      })
      .send(photo.content);
  }

  @Roles('STUDENT', 'HOST')
  @HostOnly()
  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentAuth() auth: AuthContext, @Req() req: AuthedRequest): Promise<void> {
    await this.photos.remove(
      auth.userId,
      auth.role as 'STUDENT' | 'HOST',
      req.id ? String(req.id) : undefined,
    );
  }
}
