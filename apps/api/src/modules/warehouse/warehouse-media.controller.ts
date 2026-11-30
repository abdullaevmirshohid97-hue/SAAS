import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';

import { Public } from '../../common/decorators/public.decorator';
import {
  blobPath,
  MEDIA_FILE_RE,
  MEDIA_MIME,
  mediaMaxAge,
  verifyMediaSignature,
  type ImageExt,
} from './warehouse-media';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Surat fayllari: /api/v1/warehouse-media/<tenant>/<sha256>.<ext>?e=<muddat>&s=<imzo>
 * Token/a'zolik so'ralmaydi — havolani faqat a'zo olgan API javobi beradi (HMAC).
 * Kontent o'zgarmaydi (sha256) → ETag = sha, `immutable` kesh, 304.
 */
@ApiExcludeController()
@Controller({ path: 'warehouse-media', version: '1' })
export class WarehouseMediaController {
  @Public()
  @SkipThrottle()
  @Get(':tenant/:file')
  serve(
    @Param('tenant') tenant: string,
    @Param('file') file: string,
    @Query('e') e: string | undefined,
    @Query('s') s: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ): void {
    const m = MEDIA_FILE_RE.exec(file ?? '');
    if (!m || !UUID_RE.test(tenant ?? '')) throw new NotFoundException('Surat topilmadi');
    if (!verifyMediaSignature(tenant, file, e, s)) {
      throw new ForbiddenException({
        error: 'MEDIA_LINK_INVALID',
        message: 'Surat havolasi eskirgan — sahifani yangilang',
      });
    }
    const sha = m[1]!;
    const ext = m[2] as ImageExt;
    const etag = `"${sha}"`;
    res.setHeader('Cache-Control', `private, max-age=${mediaMaxAge(e!)}, immutable`);
    res.setHeader('ETag', etag);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    if (req.headers['if-none-match'] === etag) {
      res.status(304).end();
      return;
    }
    res.type(MEDIA_MIME[ext]);
    res.sendFile(
      blobPath(tenant, sha, ext),
      { dotfiles: 'deny', etag: false, lastModified: false, cacheControl: false },
      (err) => {
        if (err && !res.headersSent) {
          res.status(404).json({ error: { code: 'MEDIA_NOT_FOUND', message: 'Surat topilmadi' } });
        }
      },
    );
  }
}
