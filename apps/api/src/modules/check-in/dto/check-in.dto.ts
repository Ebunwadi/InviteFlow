import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class GuestPassRequestDto {
  @IsString() @MinLength(20) @MaxLength(256)
  token!: string;
}

export class LookUpCheckInDto {
  @IsUUID('4')
  sessionId!: string;

  @IsString() @MinLength(10) @MaxLength(80)
  credential!: string;
}

export class AdmitCheckInDto extends LookUpCheckInDto {
  @IsUUID('4')
  attendeeId!: string;
}

export class ReverseCheckInDto extends AdmitCheckInDto {
  @IsString() @MinLength(5) @MaxLength(250)
  reason!: string;
}
