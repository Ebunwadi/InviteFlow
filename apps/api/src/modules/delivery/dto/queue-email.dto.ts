import { IsUUID } from 'class-validator';

/** A stable request UUID ensures repeated clicks/retries do not create duplicate jobs. */
export class QueueEmailDto {
  @IsUUID('4')
  requestId!: string;
}
