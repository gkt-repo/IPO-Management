import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { NotificationController } from './notification.controller';
import { NotificationService } from './notification.service';
import { PushService } from './push.service';

@Module({
  imports: [AuthModule],
  controllers: [NotificationController],
  providers: [PushService, NotificationService],
  exports: [PushService, NotificationService],
})
export class NotificationsModule {}
