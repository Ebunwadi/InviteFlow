import { IsInt, IsISO8601, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class UpdateSessionDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100)
  title?: string;

  @IsOptional() @IsISO8601({ strict: true })
  startsAt?: string;

  @IsOptional() @IsISO8601({ strict: true })
  endsAt?: string | null;

  @IsOptional() @IsString() @MaxLength(160)
  venueName?: string | null;

  @IsOptional() @IsString() @MaxLength(400)
  venueAddress?: string | null;

  @IsOptional() @IsInt() @Min(1)
  capacity?: number | null;
}
