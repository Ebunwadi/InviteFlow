import { Type } from 'class-transformer';
import {
  ArrayMaxSize, IsArray, IsIn, IsNumber, IsOptional, IsString,
  IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';

export const TEMPLATE_KEYS = ['botanical', 'modern', 'evening'] as const;

/**
 * Freely positioned design blocks, with constrained types and styles.
 * Browser markup, external URLs, JS and executable CSS are NEVER accepted.
 */
export class FreeformBlockDto {
  @IsUUID('4') id!: string;

  @IsIn(['HEADING', 'TEXT', 'DATE', 'VENUE', 'IMAGE', 'ORNAMENT'])
  type!: 'HEADING' | 'TEXT' | 'DATE' | 'VENUE' | 'IMAGE' | 'ORNAMENT';

  @IsString() @MaxLength(160_000)
  content!: string;

  @IsNumber() @Min(0) @Max(100) x!: number;
  @IsNumber() @Min(0) @Max(100) y!: number;
  @IsNumber() @Min(1) @Max(100) w!: number;
  @IsNumber() @Min(1) @Max(100) h!: number;

  @IsNumber() @Min(8) @Max(100) fontSize!: number;
  @IsIn(['serif', 'sans']) font!: 'serif' | 'sans';
  @IsIn(['left', 'center', 'right']) align!: 'left' | 'center' | 'right';
  @Matches(/^#[0-9a-fA-F]{6}$/) color!: string;
  @IsNumber() @Min(-180) @Max(180) rotation!: number;
}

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

  @IsOptional() @IsArray() @ArrayMaxSize(32)
  @ValidateNested({ each: true }) @Type(() => FreeformBlockDto)
  layout?: FreeformBlockDto[];
}
