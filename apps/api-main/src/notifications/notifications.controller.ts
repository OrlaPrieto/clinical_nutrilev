import { Controller, Get, Post, Body, Query, UseGuards, Logger } from '@nestjs/common';
import {
  NotificationsService,
  AudienceStatsResponse,
  BroadcastReport,
  BroadcastLogEntry,
} from './notifications.service';
import { PatientAuthGuard } from '../common/guards/patient-auth.guard';
import { AdminGuard } from '../common/guards/admin.guard';
import { BroadcastPushDto } from './dto/broadcast-push.dto';

@Controller('api/notifications')
export class NotificationsController {
  private readonly logger = new Logger(NotificationsController.name);

  constructor(private readonly notificationsService: NotificationsService) {}

  @Post('subscribe')
  @UseGuards(PatientAuthGuard)
  async subscribe(
    @Body('email') email: string,
    @Body('subscription') subscription: any,
  ): Promise<{ success: boolean }> {
    this.logger.log(`[Notifications] Push subscription registered/updated for: ${email}`);
    const success = await this.notificationsService.saveSubscription(email, subscription);
    return { success };
  }

  @Get('audience-stats')
  @UseGuards(AdminGuard)
  async getAudienceStats(): Promise<AudienceStatsResponse> {
    return this.notificationsService.getAudienceStats();
  }

  @Post('broadcast')
  @UseGuards(AdminGuard)
  async broadcast(@Body() dto: BroadcastPushDto): Promise<BroadcastReport> {
    this.logger.log(
      `[Notifications] Admin broadcast requested (audience=${dto.audience}, title="${dto.title}")`,
    );
    return this.notificationsService.sendBroadcast(dto);
  }

  @Get('history')
  @UseGuards(AdminGuard)
  async getHistory(
    @Query('limit') limit?: string,
  ): Promise<{ available: boolean; logs: BroadcastLogEntry[] }> {
    const parsedLimit = limit ? Math.min(Math.max(Number(limit) || 20, 1), 50) : 20;
    return this.notificationsService.getBroadcastHistory(parsedLimit);
  }
}
