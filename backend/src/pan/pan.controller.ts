import { Controller, Post, Get, Patch, Delete, Body, Param, UseGuards } from '@nestjs/common';
import { PanService } from './pan.service';
import { SavePanDto } from './dto/save-pan.dto';
import { UpdatePanDto } from './dto/update-pan.dto';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { CurrentUser } from '../common/current-user.decorator';

@UseGuards(JwtAuthGuard)
@Controller('api/pan')
export class PanController {
  constructor(private readonly panService: PanService) {}

  @Post()
  async addPan(@CurrentUser() user: { id: string }, @Body() dto: SavePanDto) {
    return this.panService.addPan(user.id, dto);
  }

  @Get()
  async getSavedPans(@CurrentUser() user: { id: string }) {
    return this.panService.getSavedPans(user.id);
  }

  @Patch(':id')
  async updatePan(
    @CurrentUser() user: { id: string },
    @Param('id') id: string,
    @Body() dto: UpdatePanDto,
  ) {
    return this.panService.updatePan(user.id, id, dto);
  }

  @Delete(':id')
  async deleteSavedPan(
    @CurrentUser() user: { id: string },
    @Param('id') id: string,
  ) {
    return this.panService.deleteSavedPan(user.id, id);
  }
}
