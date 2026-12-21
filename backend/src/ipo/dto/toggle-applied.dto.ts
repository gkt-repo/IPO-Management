import { IsArray, IsBoolean, IsOptional, IsString } from 'class-validator';

export class ToggleAppliedDto {
  @IsOptional()
  @IsString()
  panId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  selectedPanIds?: string[];

  @IsOptional()
  @IsBoolean()
  applied?: boolean;
}
