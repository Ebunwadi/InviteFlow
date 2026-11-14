import { ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { HealthController } from './health.controller';

describe('separate liveness and readiness checks', () => {
  it('liveness works without contacting the database', () => {
    const db = { $queryRaw: jest.fn() } as unknown as PrismaService;
    const controller = new HealthController(db);
    expect(controller.live()).toEqual({ status: 'ok' });
    expect((db.$queryRaw as jest.Mock)).not.toHaveBeenCalled();
  });

  it('readiness reports database availability and hides failures', async () => {
    const query = jest.fn().mockResolvedValue([{ '?column?': 1 }]);
    const db = { $queryRaw: query } as unknown as PrismaService;
    const controller = new HealthController(db);
    await expect(controller.ready()).resolves.toEqual({
      status: 'ok', database: 'connected',
    });
    query.mockRejectedValueOnce(new Error('db password=PRIVATE'));
    await expect(controller.ready()).rejects.toThrow(ServiceUnavailableException);
    await expect(controller.health()).resolves.toEqual({
      status: 'ok', database: 'connected',
    });
    expect(query).toHaveBeenCalledTimes(3);
  });
});
