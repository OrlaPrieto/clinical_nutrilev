import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AdminGuard } from '../common/guards/admin.guard';
import { DishImagesService } from './dish-images.service';
import type { UploadedImageFile } from './dish-images.service';

@Controller('api/dish-images')
export class DishImagesController {
  constructor(private readonly dishImagesService: DishImagesService) {}

  /**
   * Public catalog manifest endpoint consumed by the patient portal & admin UI.
   */
  @Get()
  async getCatalog(@Query('refresh') refresh?: string) {
    return this.dishImagesService.getManifest(refresh === 'true');
  }

  /**
   * Scans recent cached AI menus to surface dishes without a matching image.
   */
  @Get('missing')
  @UseGuards(AdminGuard)
  async getMissingDishes() {
    return this.dishImagesService.getMissingDishesFromRecentMenus();
  }

  /**
   * Creates a new dish image or replaces an existing one in Cloudflare R2 and updates manifest.json.
   */
  @Post()
  @UseGuards(AdminGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  async upsertDishImage(
    @UploadedFile() file: UploadedImageFile,
    @Body('name') name: string,
    @Body('slug') slug?: string,
    @Body('previousSlug') previousSlug?: string,
  ) {
    return this.dishImagesService.upsertDishImage(name, file, slug, previousSlug);
  }

  /**
   * Links a dish name/variant as an alias to an existing catalog image in R2 manifest.json.
   */
  @Post('aliases')
  @UseGuards(AdminGuard)
  async linkDishAlias(
    @Body('dishName') dishName: string,
    @Body('targetSlug') targetSlug: string,
  ) {
    return this.dishImagesService.linkDishAlias(dishName, targetSlug);
  }

  /**
   * Removes an alias from R2 manifest.json.
   */
  @Delete('aliases/:aliasSlug')
  @UseGuards(AdminGuard)
  async unlinkDishAlias(@Param('aliasSlug') aliasSlug: string) {
    return this.dishImagesService.unlinkDishAlias(aliasSlug);
  }

  /**
   * Renames an existing dish image in Cloudflare R2 and updates manifest.json.
   */
  @Patch(':slug')
  @UseGuards(AdminGuard)
  async renameDishImage(@Param('slug') slug: string, @Body('name') name: string) {
    return this.dishImagesService.renameDishImage(slug, name);
  }

  /**
   * Removes a dish image from Cloudflare R2 and updates manifest.json.
   */
  @Delete(':slug')
  @UseGuards(AdminGuard)
  async deleteDishImage(@Param('slug') slug: string) {
    return this.dishImagesService.deleteDishImage(slug);
  }
}
