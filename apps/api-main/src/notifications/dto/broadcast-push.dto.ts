import {
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export type BroadcastAudience = 'active' | 'with_valid_menu' | 'all' | 'selected';

export class BroadcastPushDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  title!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  body!: string;

  @IsString()
  @IsOptional()
  @MaxLength(200)
  targetUrl?: string;

  @IsIn(['active', 'with_valid_menu', 'all', 'selected'])
  audience!: BroadcastAudience;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  selectedEmails?: string[];
}
