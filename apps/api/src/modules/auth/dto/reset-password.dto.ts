import { IsString, MaxLength, MinLength } from 'class-validator';
import { AccountTokenDto } from './account-token.dto';

export class ResetPasswordDto extends AccountTokenDto {
  @IsString() @MinLength(8) @MaxLength(128)
  newPassword!: string;
}
