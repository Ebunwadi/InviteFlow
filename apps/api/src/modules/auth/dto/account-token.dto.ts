import { IsString, MaxLength, MinLength } from 'class-validator';

export class AccountTokenDto {
  @IsString() @MinLength(100) @MaxLength(256)
  token!: string;
}
