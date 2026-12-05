import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt,
  IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength,
} from 'class-validator';

export class CreateSeatingTableDto {
  @IsUUID('4') sessionId!: string;
  @IsString() @MinLength(1) @MaxLength(80) name!: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(50) capacity!: number;
}
export class UpdateSeatingTableDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(80) name?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) capacity?: number;
}
export class AssignSeatDto {
  @IsUUID('4') attendeeId!: string;
  @IsUUID('4') sessionId!: string;
  // Null explicitly removes a previous table assignment.
  @IsOptional() @IsUUID('4') tableId?: string | null;
}

export class CreateRsvpQuestionDto {
  @IsString() @MinLength(3) @MaxLength(160) label!: string;
  @IsIn(['TEXT', 'CHOICE']) kind!: 'TEXT' | 'CHOICE';
  @IsArray() @ArrayMaxSize(10) @IsString({ each: true })
  @MaxLength(100, { each: true }) options!: string[];
  @IsBoolean() isRequired!: boolean;
}
export class UpdateRsvpQuestionDto {
  @IsOptional() @IsString() @MinLength(3) @MaxLength(160) label?: string;
  @IsOptional() @IsBoolean() isRequired?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}
