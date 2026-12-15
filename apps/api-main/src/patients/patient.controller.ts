import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  UseGuards,
  Req,
  UseInterceptors,
  UploadedFile,
  Logger,
  Query,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { PatientService } from './patient.service';
import { Patient, PatientProgress } from '@shared/index';
import { UpdatePatientDto } from './dto/update-patient.dto';
import { CreateProgressDto } from './dto/create-progress.dto';
import { UpdateProgressDto } from './dto/update-progress.dto';
import { AdminGuard } from '../common/guards/admin.guard';

import { PatientAuthGuard } from '../common/guards/patient-auth.guard';

@Controller('api/patients')
export class PatientController {
  private readonly logger = new Logger(PatientController.name);

  constructor(private readonly patientService: PatientService) {}

  @Get()
  @UseGuards(AdminGuard)
  async findAll(): Promise<Patient[]> {
    return this.patientService.findAll();
  }

  @Get('analytics/overview')
  @UseGuards(AdminGuard)
  async getAnalyticsOverview(): Promise<any> {
    return this.patientService.getClinicalAnalyticsOverview();
  }

  @Get(':email')
  @UseGuards(PatientAuthGuard)
  async findOne(@Param('email') email: string): Promise<Patient> {
    return this.patientService.findByEmail(email);
  }

  @Put(':id')
  @UseGuards(AdminGuard)
  async update(
    @Param('id') id: string,
    @Body() updateData: UpdatePatientDto,
  ): Promise<Patient> {
    return this.patientService.update(id, updateData);
  }

  @Get(':email/progress')
  @UseGuards(PatientAuthGuard)
  async getProgress(@Param('email') email: string): Promise<PatientProgress[]> {
    return this.patientService.getProgress(email);
  }

  @Get(':email/copilot-suggestion')
  @UseGuards(AdminGuard)
  async getCopilotSuggestion(@Param('email') email: string): Promise<any> {
    return this.patientService.getCopilotSuggestion(email);
  }

  @Post('progress')
  @UseGuards(AdminGuard)
  async addProgress(
    @Body() progressData: CreateProgressDto,
  ): Promise<PatientProgress> {
    this.logger.log(`[PatientProgress] Adding new measurements for patient ID: ${progressData.patient_id}`);
    return this.patientService.addProgress(progressData);
  }

  @Put('progress/:id')
  @UseGuards(AdminGuard)
  async updateProgress(
    @Param('id') id: string,
    @Body() progressData: UpdateProgressDto,
  ): Promise<PatientProgress> {
    this.logger.log(`[PatientProgress] Updating measurements ID: ${id}`);
    return this.patientService.updateProgress(id, progressData);
  }

  @Delete('progress/:id')
  @UseGuards(AdminGuard)
  async removeProgress(
    @Param('id') id: string,
  ): Promise<{ success: boolean }> {
    this.logger.log(`[PatientProgress] Removing measurements ID: ${id}`);
    return this.patientService.removeProgress(id);
  }

  @Get(':email/glucose')
  @UseGuards(PatientAuthGuard)
  async getGlucoseLogs(@Param('email') email: string): Promise<any[]> {
    return this.patientService.getGlucoseLogs(email);
  }

  @Post('glucose')
  @UseGuards(PatientAuthGuard)
  async addGlucoseLog(@Body() body: any, @Req() req: any): Promise<any> {
    const authUser = req?.authUser;
    const safeBody =
      authUser && authUser.role !== 'admin'
        ? { ...body, patient_email: authUser.email, email: authUser.email }
        : body;
    return this.patientService.addGlucoseLog(safeBody);
  }

  @Delete('glucose/:id')
  @UseGuards(PatientAuthGuard)
  async deleteGlucoseLog(
    @Param('id') id: string,
    @Query('email') email: string,
    @Req() req: any,
  ): Promise<{ success: boolean }> {
    const authUser = req?.authUser;
    const targetEmail = authUser && authUser.role !== 'admin' ? authUser.email : (email || '');
    const success = await this.patientService.deleteGlucoseLog(id, targetEmail);
    return { success };
  }

  @Delete(':identifier')
  @UseGuards(AdminGuard)
  async remove(
    @Param('identifier') identifier: string,
  ): Promise<{ success: boolean }> {
    return this.patientService.remove(identifier);
  }

  private assertSafeMenuUrl(menuUrl: string): void {
    if (!menuUrl || typeof menuUrl !== 'string') {
      throw new HttpException('Valid menu_url is required', HttpStatus.BAD_REQUEST);
    }
    try {
      const parsed = new URL(menuUrl);
      const host = parsed.hostname.toLowerCase();
      const r2Host = process.env.CLOUDFLARE_R2_PUBLIC_URL
        ? new URL(process.env.CLOUDFLARE_R2_PUBLIC_URL).hostname.toLowerCase()
        : '';
      const supabaseHost = process.env.VITE_SUPABASE_URL
        ? new URL(process.env.VITE_SUPABASE_URL).hostname.toLowerCase()
        : '';

      const isAllowedHost =
        (r2Host && host === r2Host) ||
        (supabaseHost && host === supabaseHost) ||
        host.endsWith('.r2.dev') ||
        host.endsWith('.supabase.co');

      if (parsed.protocol !== 'https:' || !isAllowedHost) {
        throw new HttpException('Invalid or restricted menu_url host', HttpStatus.BAD_REQUEST);
      }
    } catch (err) {
      if (err instanceof HttpException) throw err;
      throw new HttpException('Malformed menu_url', HttpStatus.BAD_REQUEST);
    }
  }

  @Post('shopping-list')
  @UseGuards(PatientAuthGuard)
  async getShoppingList(
    @Body('menu_url') menuUrl: string,
    @Body('forceRefresh') forceRefresh: boolean,
    @Req() req: any,
  ): Promise<any> {
    this.assertSafeMenuUrl(menuUrl);
    const allowForce = Boolean(forceRefresh) && req?.authUser?.role === 'admin';
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
    return this.patientService.getShoppingList(menuUrl, clientIp, allowForce);
  }

  @Post('parsed-menu')
  @UseGuards(PatientAuthGuard)
  async getParsedMenu(
    @Body('menu_url') menuUrl: string,
    @Body('forceRefresh') forceRefresh: boolean,
    @Req() req: any,
  ): Promise<any> {
    this.assertSafeMenuUrl(menuUrl);
    const allowForce = Boolean(forceRefresh) && req?.authUser?.role === 'admin';
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
    return this.patientService.getParsedMenu(menuUrl, clientIp, allowForce);
  }

  @Post('menu-cache-status')
  @UseGuards(AdminGuard)
  async getMenuCacheStatus(
    @Body('menu_url') menuUrl: string,
  ): Promise<{ hasParsedMenu: boolean; hasShoppingList: boolean }> {
    return this.patientService.getMenuCacheStatus(menuUrl);
  }

  @Post('upload-menu')
  @UseGuards(AdminGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: 15 * 1024 * 1024 },
    }),
  )
  async uploadMenu(
    @UploadedFile() file: any,
    @Body('email') email: string,
    @Body('fileName') fileName: string,
  ): Promise<{ url: string }> {
    return this.patientService.uploadMenuPdf(file, email, fileName);
  }
}
