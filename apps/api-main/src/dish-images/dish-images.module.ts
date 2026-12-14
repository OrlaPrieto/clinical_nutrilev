import { Module } from '@nestjs/common';
import { CommonModule } from '../common/common.module';
import { AuthModule } from '../auth/auth.module';
import { DishImagesController } from './dish-images.controller';
import { DishImagesService } from './dish-images.service';

@Module({
  imports: [CommonModule, AuthModule],
  controllers: [DishImagesController],
  providers: [DishImagesService],
  exports: [DishImagesService],
})
export class DishImagesModule {}
