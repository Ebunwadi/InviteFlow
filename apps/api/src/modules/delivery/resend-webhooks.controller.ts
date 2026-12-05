import {
  BadRequestException, Controller, HttpCode, HttpStatus,
  Post, Req, UnauthorizedException, UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { ResendReceiptsService } from './resend-receipts.service';
import { verifyResendWebhook } from './resend-signature';

type SignedRequest = Request & { rawBody?: Buffer };

/**
 * Public machine-to-machine callback. Resend's HMAC signature, not a
 * browser session, authenticates these events. Raw-body parsing MUST be
 * enabled in main.ts; reserialised JSON invalidates the signature.
 */
@Controller('webhooks/resend')
@UseGuards(ThrottlerGuard)
export class ResendWebhooksController {
  constructor(private readonly receipts: ResendReceiptsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  async receive(@Req() req: SignedRequest) {
    const raw = req.rawBody;
    if (!raw || !verifyResendWebhook(raw, {
      id: req.header('svix-id') ?? undefined,
      timestamp: req.header('svix-timestamp') ?? undefined,
      signature: req.header('svix-signature') ?? undefined,
    }, process.env.RESEND_WEBHOOK_SECRET)) {
      throw new UnauthorizedException('Invalid delivery webhook signature');
    }
    let event: unknown;
    try { event = JSON.parse(raw.toString('utf8')); }
    catch { throw new BadRequestException('Invalid JSON'); }
    if (!event || typeof event !== 'object' || Array.isArray(event)) {
      throw new BadRequestException('Invalid webhook event');
    }
    return this.receipts.record(event);
  }
}
