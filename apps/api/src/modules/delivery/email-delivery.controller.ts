import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import { EventAccessGuard, EventPermission } from '../team/event-access.guard';
import type { RequestWithEventAccess } from '../team/event-access.guard';
import { EmailDeliveryService } from './email-delivery.service';
import { QueueEmailDto } from './dto/queue-email.dto';

@Controller('events/:eventId/email-deliveries')
@UseGuards(SessionGuard, EventAccessGuard)
@EventPermission('MANAGE')
export class EmailDeliveryController {
  constructor(private readonly deliveries: EmailDeliveryService) {}

  @Get('settings')
  settings(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.deliveries.settings((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Get('history')
  history(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.deliveries.history((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Get()
  list(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string) {
    return this.deliveries.list((req.ownerForEvent ?? req.user.id), eventId);
  }

  @Post('parties/:partyId')
  @HttpCode(HttpStatus.OK)
  queue(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('partyId') partyId: string, @Body() dto: QueueEmailDto) {
    return this.deliveries.queue((req.ownerForEvent ?? req.user.id), eventId, partyId, dto);
  }

  @Post(':deliveryId/retry')
  @HttpCode(HttpStatus.OK)
  retry(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('deliveryId') deliveryId: string) {
    return this.deliveries.retry((req.ownerForEvent ?? req.user.id), eventId, deliveryId);
  }

  @Post(':deliveryId/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Req() req: RequestWithEventAccess, @Param('eventId') eventId: string,
    @Param('deliveryId') deliveryId: string) {
    return this.deliveries.cancel((req.ownerForEvent ?? req.user.id), eventId, deliveryId);
  }
}
