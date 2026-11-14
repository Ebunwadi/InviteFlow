import {
  Controller, Get, Header, ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

/**
 * Liveness must not depend on the database, so orchestration won't
 * restart healthy application processes because of a temporary DB outage.
 * Readiness checks whether the API can currently use PostgreSQL.
 */
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('live')
  @Header('Cache-Control', 'no-store')
  live() {
    return { status: 'ok' };
  }

  @Get('ready')
  @Header('Cache-Control', 'no-store')
  async ready() {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', database: 'connected' };
    } catch {
      // Do not leak DB connection strings, hostnames or internal errors.
      throw new ServiceUnavailableException('Database not ready');
    }
  }

  /** Preserve the existing endpoint for older local scripts and checks. */
  @Get()
  @Header('Cache-Control', 'no-store')
  health() {
    return this.ready();
  }
}
