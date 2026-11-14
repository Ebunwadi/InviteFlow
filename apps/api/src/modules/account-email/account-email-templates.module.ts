import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { AccountEmailTemplatesController } from './account-email-templates.controller';
import { AccountEmailTemplatesService } from './account-email-templates.service';

@Module({
  imports: [AuthModule],
  controllers: [AccountEmailTemplatesController],
  providers: [AccountEmailTemplatesService],
})
export class AccountEmailTemplatesModule {}
