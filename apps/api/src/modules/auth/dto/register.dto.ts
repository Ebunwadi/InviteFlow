import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class RegisterDto {
  @IsEmail() @MaxLength(320)
  email!: string;

  @IsString() @MinLength(2) @MaxLength(160)
  displayName!: string;

  // Long passphrases are allowed. No artificial special-character rules.
  @IsString() @MinLength(12) @MaxLength(128)
  password!: string;
}
