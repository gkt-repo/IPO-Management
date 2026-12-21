import { Controller, Get, Post, Put, Param, Query, Body, UseGuards } from '@nestjs/common';
import { IpoService } from './ipo.service';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { CurrentUser } from '../common/current-user.decorator';
import { ToggleAppliedDto } from './dto/toggle-applied.dto';

@UseGuards(JwtAuthGuard)
@Controller('api/ipo')
export class IpoController {
  constructor(private readonly ipoService: IpoService) {}

  @Get()
  async listIpos(
    @CurrentUser() user: { id: string },
    @Query('status') status?: string,
    @Query('issueType') issueType?: string,
    @Query('search') search?: string,
    @Query('panId') panId?: string,
  ) {
    return this.ipoService.listIpos(user.id, { status, issueType, search, panId });
  }

  @Get('catalogue-status')
  getCatalogueStatus() {
    return this.ipoService.getCatalogueStatus();
  }

  @Get('gmp-status')
  getGmpStatus() {
    return this.ipoService.getGmpStatus();
  }

  @Get('dashboard')
  async getDashboardSummary(
    @CurrentUser() user: { id: string },
    @Query('panId') panId?: string,
  ) {
    return this.ipoService.getDashboardSummary(user.id, panId);
  }

  @Post('sync-listing-prices')
  async syncListingPrices() {
    return this.ipoService.syncListingPrices();
  }

  @Post(':id/toggle-applied')
  async toggleApplied(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Body() dto?: ToggleAppliedDto,
  ) {
    return this.ipoService.toggleApplied(id, user.id, dto);
  }

  @Put(':id/applied-pans')
  async setAppliedPans(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Body() dto: ToggleAppliedDto,
  ) {
    return this.ipoService.toggleApplied(id, user.id, dto);
  }

  @Get(':id')
  async getIpoDetails(
    @Param('id') id: string,
    @CurrentUser() user: { id: string },
    @Query('panId') panId?: string,
  ) {
    return this.ipoService.getIpoDetails(id, user.id, panId);
  }
}
