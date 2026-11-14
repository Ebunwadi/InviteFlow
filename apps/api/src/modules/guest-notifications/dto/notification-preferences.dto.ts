import { IsBoolean, IsEmail, IsString, MaxLength } from 'class-validator';

/** Use the private invitation bearer credential, never a public party ID. */
export class GuestNotificationTokenDto {
  @IsString()
  @MaxLength(256)
  token!: string;
}

export class SubscribeGuestNotificationsDto extends GuestNotificationTokenDto {
  @IsEmail()
  @MaxLength(320)
  email!: string;

  @IsBoolean()
  reminders!: boolean;

  @IsBoolean()
  updates!: boolean;
}
