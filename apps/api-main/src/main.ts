import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import helmet from 'helmet';

import { HttpExceptionFilter } from './common/filters/http-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  // Security: Global Exception Filter
  app.useGlobalFilters(new HttpExceptionFilter());

  // Security: Global Validation Pipe
  // whitelist: true silently strips unknown/legacy DB properties (preventing mass-assignment
  // without breaking updates when Supabase rows carry legacy or read-only columns).
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: false,
      transform: true,
    }),
  );

  // Security: Helmet headers
  app.use(helmet());

  // Security: Restricted CORS with strict URL/hostname parsing
  const allowedOrigins = (process.env.ALLOWED_ORIGINS?.split(',') || [])
    .map((o) => o.trim())
    .filter(Boolean);
  const frontendUrl = process.env.FRONTEND_URL?.trim();
  const isDev = process.env.NODE_ENV !== 'production';

  if (frontendUrl) allowedOrigins.push(frontendUrl);

  const allowedNutrilevDomains = [
    'nutrilevnutricion.com',
    'nutrilevespecializada.com',
    'clinicanutrilev.com',
    'clinicalnutrilev.com',
  ];
  const vercelPreviewRegex = /^(clinical-)?nutrilev([a-z0-9-]*)\.vercel\.app$/;

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }

      try {
        const parsed = new URL(origin);
        const host = parsed.hostname.toLowerCase();
        const isHttps = parsed.protocol === 'https:';
        const isNutrilevDomain =
          isHttps &&
          allowedNutrilevDomains.some((d) => host === d || host.endsWith(`.${d}`));
        const isVercelPreview = isHttps && vercelPreviewRegex.test(host);
        const isLocalDev = isDev && (host === 'localhost' || host === '127.0.0.1');

        if (isNutrilevDomain || isVercelPreview || isLocalDev) {
          callback(null, true);
          return;
        }
      } catch {
        // Malformed origin URL -> fall through to block
      }

      console.warn(`CORS blocked for origin: ${origin}`);
      callback(new Error('Not allowed by CORS'));
    },
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    allowedHeaders: 'Content-Type, Accept, Authorization, x-user-email',
    credentials: true,
  });

  const port = process.env.PORT || 3000;
  await app.listen(port);
  
  const logger = new Logger('Bootstrap');
  logger.log(`Application is running on: http://localhost:${port}`);
}
bootstrap().catch((err) => console.error(err));
