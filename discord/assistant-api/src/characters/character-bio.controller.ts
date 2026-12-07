import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { AuthGuard } from '../auth/auth.guard';
import type { AuthenticatedRequest } from '../auth/auth.types';
import { OptionalAuthGuard, type MaybeAuthenticatedRequest } from '../auth/optional-auth.guard';
import { MAX_IMAGE_BYTES } from '../officer-requests/attachments';
import {
  CharacterBioService,
  MAX_BIO_IMAGES,
  type BioImage,
  type CharacterProfile,
  type OwnCharacters,
  type OwnServer,
} from './character-bio.service';

/**
 * A character's own page (guild-agnostic: the same one address regardless of which guild it is
 * in, or none) and its bio: free text, personal to its own player, shown to others only when they
 * choose (and only at all on a roleplay server: rule set 'RP' or 'RP-PVP'). See `CharacterBioService`.
 * The page itself (and its bio's images) is for anyone with its link, logged in or not; everything
 * else needs a login.
 */
@Controller()
export class CharacterBioController {
  constructor(private readonly bioService: CharacterBioService) {}

  /** All the logged-in user's characters, on every server, by server (`/characters`). */
  @Get('characters/mine')
  @UseGuards(AuthGuard)
  listAllOwn(@Req() req: AuthenticatedRequest): Promise<OwnServer[]> {
    return this.bioService.listAllOwn(req.user.discordId);
  }

  /** The logged-in user's own characters on a server (their characters page). */
  @Get('game/:gameVersion/:region/:realm/characters')
  @UseGuards(AuthGuard)
  async listOwn(
    @Req() req: AuthenticatedRequest,
    @Param('gameVersion') gameVersion: string,
    @Param('region') region: string,
    @Param('realm') realm: string,
  ): Promise<OwnCharacters> {
    const result = await this.bioService.listOwn(gameVersion, region, realm, req.user.discordId);
    if (result === 'not-found') throw new NotFoundException('No such server');
    return result;
  }

  /** Anyone, logged in or not; the bio text and images only if the viewer may see them (a
   * logged-out viewer is never its player). */
  @Get('game/:gameVersion/:region/:realm/characters/:namePath')
  @UseGuards(OptionalAuthGuard)
  async find(
    @Req() req: MaybeAuthenticatedRequest,
    @Param('gameVersion') gameVersion: string,
    @Param('region') region: string,
    @Param('realm') realm: string,
    @Param('namePath') namePath: string,
  ): Promise<CharacterProfile> {
    const result = await this.bioService.findProfile(
      gameVersion,
      region,
      realm,
      namePath,
      req.user && { userId: req.user.id, discordUserId: req.user.discordId },
    );
    if (result === 'not-found') throw new NotFoundException('Character not found');
    return result;
  }

  /** Only the character's own player: not even an Officer may write someone else's bio. */
  @Patch('characters/:id/bio')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async update(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ): Promise<void> {
    const patch: { bio?: string; bioVisible?: boolean } = {};
    if (body.bio !== undefined) {
      if (typeof body.bio !== 'string') throw new BadRequestException('bio must be a string');
      patch.bio = body.bio;
    }
    if (body.bioVisible !== undefined) {
      if (typeof body.bioVisible !== 'boolean') {
        throw new BadRequestException('bioVisible must be a boolean');
      }
      patch.bioVisible = body.bioVisible;
    }

    const result = await this.bioService.updateBio(id, req.user.discordId, patch);
    if (result === 'not-found') throw new NotFoundException('Character not found');
    if (result === 'forbidden') {
      throw new ForbiddenException('Only the character’s own player can write its bio');
    }
    if (result === 'not-supported') {
      throw new BadRequestException('Bios are only for guilds on an RP server');
    }
  }

  /** Only the character's own player; up to `MAX_BIO_IMAGES`. */
  @Post('characters/:id/bio/images')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: MAX_IMAGE_BYTES, files: 1 } }))
  async addImage(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @UploadedFile() file?: { buffer: Buffer },
  ): Promise<BioImage> {
    if (!file) throw new BadRequestException('No image was sent.');
    const result = await this.bioService.addImage(id, req.user.discordId, file.buffer);
    if (result === 'not-found') throw new NotFoundException('Character not found');
    if (result === 'forbidden') {
      throw new ForbiddenException('Only the character’s own player can write its bio');
    }
    if (result === 'not-supported') {
      throw new BadRequestException('Bios are only for guilds on an RP server');
    }
    if (result === 'too-many') {
      throw new BadRequestException(`A bio can have at most ${MAX_BIO_IMAGES} images.`);
    }
    return result;
  }

  /** Only the character's own player. */
  @Delete('characters/:id/bio/images/:imageId')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeImage(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Param('imageId') imageId: string,
  ): Promise<void> {
    const result = await this.bioService.removeImage(id, imageId, req.user.discordId);
    if (result === 'not-found') throw new NotFoundException('Image not found');
    if (result === 'forbidden') {
      throw new ForbiddenException('Only the character’s own player can write its bio');
    }
  }

  /** A bio image's bytes, for display. Anyone: the id is only ever handed out through `find`,
   * which already applies the bio's visibility rule. */
  @Get('characters/bio/images/:imageId')
  async image(@Param('imageId') imageId: string, @Res() res: Response): Promise<void> {
    const image = await this.bioService.getImage(imageId);
    if (!image) {
      res.status(HttpStatus.NOT_FOUND).json({ message: 'No image' });
      return;
    }
    res
      .set({
        'Content-Type': image.contentType,
        'Cache-Control': 'private, max-age=86400',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(image.data);
  }
}
