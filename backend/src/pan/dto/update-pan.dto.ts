import { IsOptional, IsString, MaxLength } from 'class-validator';

export class UpdatePanDto {
  @IsOptional()
  @IsString()
  @MaxLength(40, { message: 'PAN label must be at most 40 characters' })
  label?: string;
}
