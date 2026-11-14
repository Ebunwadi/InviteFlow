import { IsEmail, IsEnum, MaxLength } from 'class-validator';
import { EventTeamRole } from '../../../generated/prisma/client';

export class InviteTeamMemberDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsEnum(EventTeamRole)
  role!: EventTeamRole;
}

export class AcceptTeamInviteDto {
  @MaxLength(256)
  token!: string;
}
