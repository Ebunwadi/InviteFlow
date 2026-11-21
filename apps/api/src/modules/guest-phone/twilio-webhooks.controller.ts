import {
  Controller, ForbiddenException, HttpCode, HttpStatus,
  Post, Req, Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { verifyTwilioWebhook, safeTwilioForm } from './twilio-webhook-signature';
import { TwilioPhoneWebhooksService } from './twilio-webhooks.service';

/**
 * Provider-to-server endpoint. A session cookie is neither expected nor
 * sufficient: every Twilio POST must carry a valid signed form payload.
 */
@Controller('webhooks/twilio')
export class TwilioWebhooksController {
  constructor(private readonly hooks: TwilioPhoneWebhooksService) {}

  private authenticatedForm(req: Request, kind: 'status' | 'inbound') {
    const form = safeTwilioForm(req.body);
    if (!req.is('application/x-www-form-urlencoded') || !form ||
        !verifyTwilioWebhook(kind, req.headers['x-twilio-signature'], form)) {
      throw new ForbiddenException('Invalid phone provider webhook');
    }
    return form;
  }

  @Post('status')
  @HttpCode(HttpStatus.NO_CONTENT)
  async status(@Req() req: Request) {
    const form = this.authenticatedForm(req, 'status');
    await this.hooks.status(form);
    // No guest details or invite tokens are ever returned to Twilio.
  }

  @Post('inbound')
  async inbound(@Req() req: Request, @Res() res: Response) {
    const form = this.authenticatedForm(req, 'inbound');
    await this.hooks.inbound(form);
    // Empty TwiML: Twilio owns the STOP/START acknowledgment. We do not send
    // another SMS or reply with a private invitation credential.
    res.setHeader('Content-Type', 'text/xml; charset=utf-8');
    return res.status(HttpStatus.OK).send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
  }
}
