import { Controller, Get, Post, Put, Param, Query, Body, Res, UseGuards } from '@nestjs/common';
import { Response } from 'express';
import { IpoService } from './ipo.service';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { DataToolsAccessGuard } from '../common/data-tools-access.guard';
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

  @UseGuards(DataToolsAccessGuard)
  @Get('catalogue-status')
  getCatalogueStatus() {
    return this.ipoService.getCatalogueStatus();
  }

  @UseGuards(DataToolsAccessGuard)
  @Get('gmp-status')
  getGmpStatus() {
    return this.ipoService.getGmpStatus();
  }

  @UseGuards(DataToolsAccessGuard)
  @Get('dataset/summary')
  getDatasetSummary() {
    return this.ipoService.getDatasetSummary();
  }

  @UseGuards(DataToolsAccessGuard)
  @Get('dataset/export')
  async exportDataset(
    @Res() res: Response,
    @Query('dataset') dataset?: string,
    @Query('format') format?: string,
  ) {
    const exported = await this.ipoService.exportDataset(dataset, format);
    res.setHeader('Content-Type', exported.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.send(exported.body);
  }

  @Get('dashboard')
  async getDashboardSummary(
    @CurrentUser() user: { id: string },
    @Query('panId') panId?: string,
  ) {
    return this.ipoService.getDashboardSummary(user.id, panId);
  }

  @UseGuards(DataToolsAccessGuard)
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

  @UseGuards(DataToolsAccessGuard)
  @Get(':id/history')
  async getIpoHistory(@Param('id') id: string) {
    return this.ipoService.getIpoHistory(id);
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
