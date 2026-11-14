import {
  IsEnum, IsInt, IsString, Matches, Max, MaxLength, Min, MinLength,
} from 'class-validator';
import { EmailTemplateLayout } from '../../../generated/prisma/client';

/** Structured, email-safe fields only. Arbitrary HTML and CSS are forbidden. */
export class SaveEmailTemplateDto {
  @IsInt() @Min(0) @Max(1000000)
  expectedVersion!: number;

  @IsString() @MinLength(3) @MaxLength(200)
  subject!: string;

  @IsString() @MinLength(3) @MaxLength(200)
  preheader!: string;

  @IsString() @MinLength(3) @MaxLength(160)
  headline!: string;

  @IsString() @MinLength(5) @MaxLength(2500)
  message!: string;

  @IsString() @MinLength(2) @MaxLength(80)
  buttonText!: string;

  @IsString() @MinLength(5) @MaxLength(500)
  footerText!: string;

  @IsEnum(EmailTemplateLayout)
  layout!: EmailTemplateLayout;

  @Matches(/^#[0-9a-fA-F]{6}$/)
  accentColor!: string;

  @Matches(/^#[0-9a-fA-F]{6}$/)
  backgroundColor!: string;
}
