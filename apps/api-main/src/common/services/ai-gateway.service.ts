import { Injectable, HttpException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';

@Injectable()
export class AiGatewayService {
  private readonly logger = new Logger(AiGatewayService.name);

  constructor(
    private configService: ConfigService,
    private httpService: HttpService,
  ) {}

  async getShoppingList(
    menuUrl: string,
    clientIp?: string,
    parsedMenu?: any,
  ): Promise<any> {
    const flaskApiUrl = this.configService.get<string>('FLASK_API_URL');
    if (!flaskApiUrl) {
      throw new Error('FLASK_API_URL is not defined in environment variables');
    }

    const headers: Record<string, string> = {
      'x-internal-key': this.configService.get<string>('INTERNAL_API_KEY') || '',
    };

    if (clientIp) {
      headers['x-forwarded-for'] = clientIp;
    }

    try {
      const payload: Record<string, any> = {
        menu_url: menuUrl,
      };
      if (parsedMenu && parsedMenu.secciones) {
        payload.parsed_menu = parsedMenu;
      }

      const response = await firstValueFrom(
        this.httpService.post(
          `${flaskApiUrl.replace(/\/$/, '')}/api/shopping-list`,
          payload,
          {
            headers,
            timeout: 240000,
          },
        ),
      );
      return response.data;
    } catch (error: any) {
      this.handleError(error, 'Error al llamar al servicio de lista de compras');
    }
  }

  async getParsedMenu(menuUrl: string, clientIp?: string): Promise<any> {
    const flaskApiUrl = this.configService.get<string>('FLASK_API_URL');
    if (!flaskApiUrl) {
      throw new Error('FLASK_API_URL is not defined in environment variables');
    }

    const headers: Record<string, string> = {
      'x-internal-key': this.configService.get<string>('INTERNAL_API_KEY') || '',
    };

    if (clientIp) {
      headers['x-forwarded-for'] = clientIp;
    }

    try {
      const response = await firstValueFrom(
        this.httpService.post(
          `${flaskApiUrl.replace(/\/$/, '')}/api/parsed-menu`,
          {
            menu_url: menuUrl,
          },
          {
            headers,
            timeout: 240000, // 4-minute timeout for rate-limit resilience
          },
        ),
      );
      return response.data;
    } catch (error: any) {
      this.handleError(error, 'Error al analizar el menú clínico');
    }
  }

  async suggestMenuCopilot(payload: any): Promise<any> {
    const flaskApiUrl = this.configService.get<string>('FLASK_API_URL');
    if (!flaskApiUrl) {
      throw new Error('FLASK_API_URL is not defined in environment variables');
    }

    const headers: Record<string, string> = {
      'x-internal-key': this.configService.get<string>('INTERNAL_API_KEY') || '',
      'Content-Type': 'application/json',
    };

    try {
      const response = await firstValueFrom(
        this.httpService.post(
          `${flaskApiUrl.replace(/\/$/, '')}/api/suggest-menu-copilot`,
          payload,
          {
            headers,
            timeout: 120000,
          },
        ),
      );
      return response.data;
    } catch (error: any) {
      this.handleError(error, 'Error al generar sugerencia de menú con IA');
    }
  }

  async generateCopilotDocx(payload: any): Promise<Buffer> {
    const flaskApiUrl = this.configService.get<string>('FLASK_API_URL');
    if (!flaskApiUrl) {
      throw new Error('FLASK_API_URL is not defined in environment variables');
    }

    const headers: Record<string, string> = {
      'x-internal-key': this.configService.get<string>('INTERNAL_API_KEY') || '',
      'Content-Type': 'application/json',
    };

    try {
      const response = await firstValueFrom(
        this.httpService.post(
          `${flaskApiUrl.replace(/\/$/, '')}/api/generate-copilot-docx`,
          payload,
          {
            headers,
            responseType: 'arraybuffer',
            timeout: 60000,
          },
        ),
      );
      return Buffer.from(response.data);
    } catch (error: any) {
      this.handleError(error, 'Error al generar documento Word del menú copiloto');
    }
  }

  private handleError(error: any, defaultMsg: string): never {
    const upstreamUrl = error?.config?.url || 'unknown-url';
    const method = (error?.config?.method || 'POST').toUpperCase();
    if (error && error.response) {
      const status = error.response.status;
      const data = error.response.data;
      const snippet =
        typeof data === 'string'
          ? data.slice(0, 200).replace(/\s+/g, ' ')
          : JSON.stringify(data || {}).slice(0, 200);
      this.logger.error(
        `Upstream ${method} ${upstreamUrl} failed with HTTP ${status}: ${snippet}`,
      );
      throw new HttpException(
        data?.error || data?.message || defaultMsg,
        status || 502,
      );
    }
    this.logger.error(
      `Upstream ${method} ${upstreamUrl} network/timeout error: ${error instanceof Error ? error.message : String(error)}`,
    );
    throw new HttpException(
      error instanceof Error ? error.message : defaultMsg,
      502,
    );
  }
}
