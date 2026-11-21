import {
  IsBoolean, IsString, Matches, MaxLength,
} from 'class-validator';

export class PhoneTokenDto {
  @IsString()
  @MaxLength(256)
  token!: string;
}

export class PhoneSubscribeDto extends PhoneTokenDto {
  @IsString()
  @Matches(/^\+[1-9]\d{7,14}$/, {
    message: 'Use an international phone number, for example +447700900123',
  })
  phone!: string;

  @IsBoolean()
  sms!: boolean;

  @IsBoolean()
  whatsapp!: boolean;
}

export class PhoneVerifyDto extends PhoneTokenDto {
  @IsString()
  @Matches(/^\d{4,10}$/, { message: 'Enter the SMS verification code' })
  code!: string;
}
