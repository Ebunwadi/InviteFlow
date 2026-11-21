import {
  IsEmail, IsEnum, IsString, MaxLength, MinLength,
} from 'class-validator';
import { EventTeamRole } from '../../../generated/prisma/client';

export class InviteTeamMemberDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsEnum(EventTeamRole)
  role!: EventTeamRole;
}

export class AcceptTeamInviteDto {
  @IsString()
  @MaxLength(256)
  token!: string;
}

export class CompleteTeamSetupDto extends AcceptTeamInviteDto {
  @IsString() @MinLength(2) @MaxLength(160)
  displayName!: string;

  // Same minimum password strength as normal organiser registration.
  @IsString() @MinLength(8) @MaxLength(128)
  password!: string;
}
