import { IsIn, IsInt, IsISO8601, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export const EVENT_TYPES = ['WEDDING', 'BIRTHDAY', 'GRADUATION', 'CORPORATE', 'OTHER'] as const;
export type EventKind = (typeof EVENT_TYPES)[number];

/** String dates must include a timezone offset or Z. Checked in EventsService. */
export class CreateEventDto {
  @IsString() @MinLength(3) @MaxLength(160)
  title!: string;

  @IsOptional() @IsString() @MaxLength(1000)
  description?: string;

  @IsIn(EVENT_TYPES)
  type!: EventKind;

  // Required when the organiser chooses OTHER; enforced in EventsService.
  @IsOptional() @IsString() @MaxLength(100)
  customType?: string | null;

  @IsString() @MinLength(2) @MaxLength(64)
  timezone!: string;

  @IsOptional() @IsISO8601({ strict: true })
  rsvpDeadline?: string | null;

  @IsOptional() @IsInt() @Min(1)
  capacity?: number | null;
}
