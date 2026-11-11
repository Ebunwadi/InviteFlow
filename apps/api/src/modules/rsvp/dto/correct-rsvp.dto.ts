import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsIn, IsInt, IsString, IsUUID,
  MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { RsvpAttendeeDto } from './submit-rsvp.dto';

/**
 * Correction is an authenticated organiser action, not a guest-token request.
 * A unique requestId makes safe retries possible after a slow connection.
 */
export class CorrectRsvpDto {
  @IsUUID('4')
  requestId!: string;

  @IsInt() @Min(0)
  expectedRevision!: number;

  @IsIn(['ATTENDING', 'DECLINED'])
  status!: 'ATTENDING' | 'DECLINED';

  @IsArray() @ArrayMaxSize(20)
  @ValidateNested({ each: true }) @Type(() => RsvpAttendeeDto)
  attendees!: RsvpAttendeeDto[];

  @IsString() @MinLength(10) @MaxLength(500)
  reason!: string;
}
