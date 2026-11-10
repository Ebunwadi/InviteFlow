import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { DatabaseModule } from '../../database/database.module';
import { PrismaService } from '../../database/prisma.service';
import { DesignsModule } from './designs.module';
import { DesignsController } from './designs.controller';
import { SaveDesignDto } from './dto/save-design.dto';

const payload = {
  templateKey: 'botanical',
  headline: 'Come celebrate with us',
  message: 'Please join us for our celebration.',
  accentColor: '#315c4a',
};

describe('Invitation design request validation and dependency wiring', () => {
  const pipe = new ValidationPipe({
    whitelist: true, forbidNonWhitelisted: true, transform: true,
    transformOptions: { enableImplicitConversion: false },
  });

  it('accepts the four editable fields used for saving a design', async () => {
    await expect(pipe.transform(payload, { type: 'body', metatype: SaveDesignDto }))
      .resolves.toMatchObject(payload);
  });

  it('rejects database metadata such as eventId in a strict SaveDesignDto', async () => {
    await expect(pipe.transform({ ...payload, eventId: 'should-not-be-sent' }, {
      type: 'body', metatype: SaveDesignDto,
    })).rejects.toMatchObject({
      response: { message: expect.arrayContaining(['property eventId should not exist']) },
    });
  });

  it('resolves SessionGuard dependencies in the DesignsModule', async () => {
    // Compilation instantiates controller guards, catching missing module imports.
    const appModule = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }]), DatabaseModule, DesignsModule],
    }).overrideProvider(PrismaService).useValue({}).compile();
    try {
      expect(appModule.get(DesignsController)).toBeDefined();
    } finally {
      await appModule.close();
    }
  });
});
