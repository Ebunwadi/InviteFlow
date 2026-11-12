import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import { SessionGuard } from '../auth/session.guard';
import type { RequestWithUser } from '../auth/session.guard';
import { EmailDeliveryService } from './email-delivery.service';
import { QueueEmailDto } from './dto/queue-email.dto';

@Controller('events/:eventId/email-deliveries')
@UseGuards(SessionGuard)
export class EmailDeliveryController {
  constructor(private readonly deliveries: EmailDeliveryService) {}

  @Get('settings')
  settings(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.deliveries.settings(req.user.id, eventId);
  }

  @Get()
  list(@Req() req: RequestWithUser, @Param('eventId') eventId: string) {
    return this.deliveries.list(req.user.id, eventId);
  }

  @Post('parties/:partyId')
  @HttpCode(HttpStatus.OK)
  queue(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Param('partyId') partyId: string, @Body() dto: QueueEmailDto) {
    return this.deliveries.queue(req.user.id, eventId, partyId, dto);
  }

  @Post(':deliveryId/retry')
  @HttpCode(HttpStatus.OK)
  retry(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Param('deliveryId') deliveryId: string) {
    return this.deliveries.retry(req.user.id, eventId, deliveryId);
  }

  @Post(':deliveryId/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Req() req: RequestWithUser, @Param('eventId') eventId: string,
    @Param('deliveryId') deliveryId: string) {
    return this.deliveries.cancel(req.user.id, eventId, deliveryId);
  }
}
