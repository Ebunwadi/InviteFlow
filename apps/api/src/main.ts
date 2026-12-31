import 'reflect-metadata';
import 'dotenv/config';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { json, urlencoded } from 'express';
import type { Request, Response, NextFunction } from 'express';
import { AppModule } from './app.module';
import { validateRuntimeConfig } from './config/runtime-config';
import { requestLogging } from './observability/request-logging';

async function bootstrap(): Promise<void> {
  // Validate before accepting requests or establishing DB connections.
  validateRuntimeConfig();
  const app = await NestFactory.create(AppModule, { rawBody: true, bodyParser: false });
  // Only invitation designs are allowed a larger JSON body. Every other
  // JSON/form request retains the usual 100 KB limit to resist oversized
  // inputs. The Resend webhook needs the EXACT signed raw JSON bytes.
  app.use('/api/v1/events/:eventId/design', json({ limit: '4mb' }));
  app.use('/api/v1/webhooks/resend', json({
    limit: '100kb',
    verify: (req, _res, body) => {
      (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(body);
    },
  }));
  app.use(json({ limit: '100kb' }));
  app.use(urlencoded({ extended: true, limit: '100kb' }));
  app.enableShutdownHooks(); // Allow graceful SIGTERM shutdown in containers.
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.use(cookieParser());
  app.use(requestLogging);
  const frontendUrl = process.env.FRONTEND_URL ?? 'http://localhost:3000';

  // API is proxied by Next.js on the same browser origin. For direct API calls,
  // only the configured frontend origin may make credentialed browser requests.
  app.enableCors({ origin: frontendUrl, credentials: true });
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const origin = req.headers.origin;
      if (origin && origin !== frontendUrl) {
        res.status(403).json({ statusCode: 403, message: 'Origin not allowed' });
        return;
      }
    }
    next();
  });
  app.useGlobalPipes(new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
  }));

  const port = Number(process.env.PORT ?? 8001);
  const host = process.env.API_LOOPBACK_ONLY === 'true' ? '127.0.0.1' : '0.0.0.0';
  await app.listen(port, host);
  console.log(`InviteFlow API listening at http://localhost:${port}/api/v1`);
}

void bootstrap();
