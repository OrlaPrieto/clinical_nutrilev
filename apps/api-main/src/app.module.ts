import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { CommonModule } from './common/common.module';
import { PatientModule } from './patients/patient.module';
import { AuthModule } from './auth/auth.module';
import { AiModule } from './ai/ai.module';
import { NotificationsModule } from './notifications/notifications.module';
import { AppointmentsModule } from './appointments/appointments.module';
import { DishImagesModule } from './dish-images/dish-images.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '../../.env',
    }),
    CommonModule,
    PatientModule,
    AuthModule,
    AiModule,
    NotificationsModule,
    AppointmentsModule,
    DishImagesModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}

