import { Global, Module } from '@nestjs/common';
import { DataToolsAccessGuard } from './data-tools-access.guard';
import { EncryptionService } from './encryption.service';
import { JwtAuthGuard } from './jwt-auth.guard';

@Global()
@Module({
  providers: [EncryptionService, JwtAuthGuard, DataToolsAccessGuard],
  exports: [EncryptionService, JwtAuthGuard, DataToolsAccessGuard],
})
export class CommonModule {}
