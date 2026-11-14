import { IsEnum, IsString, MaxLength, MinLength } from 'class-validator';
import { EmailTemplatePurpose } from '../../../generated/prisma/client';
import { SaveEmailTemplateDto } from './save-email-template.dto';

/** Creating a saved variant clones the current editor fields into a new row. */
export class CreateEmailTemplateDto extends SaveEmailTemplateDto {
  @IsEnum(EmailTemplatePurpose)
  purpose!: EmailTemplatePurpose;

  @IsString() @MinLength(2) @MaxLength(120)
  name!: string;
}

/** Update a named saved variant with an optimistic version check. */
export class UpdateEmailTemplateDto extends SaveEmailTemplateDto {
  @IsString() @MinLength(2) @MaxLength(120)
  name!: string;
}
