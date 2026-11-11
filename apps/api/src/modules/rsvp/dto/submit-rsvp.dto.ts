import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsOptional,
  IsString, IsUUID, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';

export class RsvpAttendeeDto {
  // Present for an invited, named guest. Omit for a plus-one.
  @IsOptional() @IsUUID('4')
  guestId?: string;

  @IsString() @MinLength(2) @MaxLength(160)
  name!: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20)
  @IsUUID('4', { each: true })
  sessionIds!: string[];
}

/** The submission ID is a request-level idempotency key, not a guest identity. */
export class SubmitRsvpDto {
  @IsString() @MinLength(70) @MaxLength(120)
  token!: string;

  @IsUUID('4')
  submissionId!: string;

  @IsInt() @Min(0)
  expectedRevision!: number;

  @IsIn(['ATTENDING', 'DECLINED'])
  status!: 'ATTENDING' | 'DECLINED';

  @IsArray() @ArrayMaxSize(20)
  @ValidateNested({ each: true }) @Type(() => RsvpAttendeeDto)
  attendees!: RsvpAttendeeDto[];
}

export class RsvpTokenDto {
  @IsString() @MinLength(70) @MaxLength(120)
  token!: string;
}
