import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsEmail, IsInt, IsOptional,
  IsString, IsUUID, Max, MaxLength, Min, MinLength,
} from 'class-validator';

/** A party is one invitation, with one or more named guests and a seat allowance. */
export class CreateGuestPartyDto {
  @IsString() @MinLength(2) @MaxLength(160)
  label!: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20)
  @IsString({ each: true }) @MaxLength(160, { each: true })
  guestNames!: string[];

  @IsInt() @Min(1) @Max(20)
  allowedSeats!: number;

  @IsOptional() @IsString() @MaxLength(32)
  contactPhone?: string;

  @IsOptional() @IsEmail() @MaxLength(320)
  contactEmail?: string;

  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20)
  @IsUUID('4', { each: true })
  sessionIds!: string[];
}

/** Patch only fields supplied; named guests/eligibility are replaced atomically. */
export class UpdateGuestPartyDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(160)
  label?: string;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20)
  @IsString({ each: true }) @MaxLength(160, { each: true })
  guestNames?: string[];

  @IsOptional() @IsInt() @Min(1) @Max(20)
  allowedSeats?: number;

  @IsOptional() @IsString() @MaxLength(32)
  contactPhone?: string | null;

  @IsOptional() @IsEmail() @MaxLength(320)
  contactEmail?: string | null;

  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20)
  @IsUUID('4', { each: true })
  sessionIds?: string[];
}

export class ImportGuestCsvDto {
  @IsString() @MinLength(15) @MaxLength(65536)
  csv!: string;
}

export class ResolveInvitationDto {
  @IsString() @MinLength(70) @MaxLength(120)
  token!: string;
}
