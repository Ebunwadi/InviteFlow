import { Matches, IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export const TEMPLATE_KEYS = ['botanical', 'modern', 'evening'] as const;

/** Only structured, validated fields: never accept arbitrary HTML or CSS. */
export class SaveDesignDto {
  @IsIn(TEMPLATE_KEYS)
  templateKey!: (typeof TEMPLATE_KEYS)[number];

  @IsString() @MinLength(3) @MaxLength(160)
  headline!: string;

  @IsString() @MinLength(5) @MaxLength(1200)
  message!: string;

  // Accept exactly six HEX digits to match the database constraint.
  @Matches(/^#[0-9a-fA-F]{6}$/)
  accentColor!: string;
}
