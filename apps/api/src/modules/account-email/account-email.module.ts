import { Module } from '@nestjs/common';
import { EmailProvider } from '../delivery/email-provider';
import { AccountEmailService } from './account-email.service';
import { AccountEmailWorker } from './account-email.worker';

@Module({
  providers: [AccountEmailService, AccountEmailWorker, EmailProvider],
  exports: [AccountEmailService],
})
export class AccountEmailModule {}
