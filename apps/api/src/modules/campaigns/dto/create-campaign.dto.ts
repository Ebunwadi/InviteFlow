import { IsIn, IsISO8601, IsOptional, IsString, IsUUID, Length } from 'class-validator';

/** Only published sessions and supported opt-in categories can be mailed. */
export class CreateGuestCampaignDto {
  @IsUUID()
  sessionId!: string;

  @IsIn(['REMINDER', 'EVENT_UPDATE'])
  kind!: 'REMINDER' | 'EVENT_UPDATE';

  @IsString()
  @Length(3, 120)
  title!: string;

  // Omit to send on the next worker tick. Always an offset-aware ISO time.
  @IsOptional()
  @IsISO8601({ strict: true })
  sendAt?: string;
}
