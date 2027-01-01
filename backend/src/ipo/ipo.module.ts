import { Module } from '@nestjs/common';
import { CatalogueService } from './catalogue.service';
import { GmpService } from './gmp.service';
import { IpoArchiveService } from './ipo-archive.service';
import { IpoGuruSubscriptionService } from './ipoguru-subscription.service';
import { IpoService } from './ipo.service';
import { IpoController } from './ipo.controller';
import { MarketPriceService } from './market-price.service';
import { RefreshService } from '../refresh/refresh.service';
import { RefreshController } from '../refresh/refresh.controller';
import { PanModule } from '../pan/pan.module';
import { PeekModule } from '../peek/peek.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { AllotmentWatcherService } from '../notifications/allotment-watcher.service';

@Module({
  imports: [PanModule, PeekModule, NotificationsModule],
  controllers: [IpoController, RefreshController],
  providers: [IpoArchiveService, IpoGuruSubscriptionService, CatalogueService, GmpService, IpoService, MarketPriceService, RefreshService, AllotmentWatcherService],
  exports: [IpoArchiveService, IpoGuruSubscriptionService, IpoService, MarketPriceService, RefreshService, GmpService, AllotmentWatcherService],
})
export class IpoModule {}
