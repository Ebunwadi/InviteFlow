import { IsIn, IsInt, IsISO8601, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { EVENT_TYPES } from './create-event.dto';
import type { EventKind } from './create-event.dto';

export class UpdateEventDto {
  @IsOptional() @IsString() @MinLength(3) @MaxLength(160)
  title?: string;

  @IsOptional() @IsString() @MaxLength(1000)
  description?: string | null;

  @IsOptional() @IsIn(EVENT_TYPES)
  type?: EventKind;

  @IsOptional() @IsString() @MaxLength(100)
  customType?: string | null;

  @IsOptional() @IsString() @MinLength(2) @MaxLength(64)
  timezone?: string;

  @IsOptional() @IsISO8601({ strict: true })
  rsvpDeadline?: string | null;

  @IsOptional() @IsInt() @Min(1)
  capacity?: number | null;
}
