import { Component, ChangeDetectionStrategy, input, computed } from '@angular/core';
import { CommonModule } from '@angular/common';

export type NutriAvatarId =
  | 'avocado'
  | 'strawberry'
  | 'apple'
  | 'carrot'
  | 'pineapple'
  | 'orange'
  | 'watermelon'
  | 'broccoli'
  | 'initial';

export interface NutriAvatarOption {
  id: NutriAvatarId;
  label: string;
  bgStyle: string;
}

export const NUTRI_AVATAR_CATALOG: readonly NutriAvatarOption[] = [
  {
    id: 'avocado',
    label: 'Aguacate',
    bgStyle: 'linear-gradient(135deg, #E8F5E9 0%, #C8E6C9 100%)',
  },
  {
    id: 'strawberry',
    label: 'Fresa',
    bgStyle: 'linear-gradient(135deg, #FCE4EC 0%, #F8BBD0 100%)',
  },
  {
    id: 'apple',
    label: 'Manzana',
    bgStyle: 'linear-gradient(135deg, #FFEBEE 0%, #FFCCBC 100%)',
  },
  {
    id: 'carrot',
    label: 'Zanahoria',
    bgStyle: 'linear-gradient(135deg, #FFF3E0 0%, #FFE0B2 100%)',
  },
  {
    id: 'pineapple',
    label: 'Piña',
    bgStyle: 'linear-gradient(135deg, #FFFDE7 0%, #FFF59D 100%)',
  },
  {
    id: 'orange',
    label: 'Naranja',
    bgStyle: 'linear-gradient(135deg, #FFF8E1 0%, #FFE082 100%)',
  },
  {
    id: 'watermelon',
    label: 'Sandía',
    bgStyle: 'linear-gradient(135deg, #E0F2F1 0%, #FFCDD2 100%)',
  },
  {
    id: 'broccoli',
    label: 'Brócoli',
    bgStyle: 'linear-gradient(135deg, #E8F5E9 0%, #B9F6CA 100%)',
  },
  {
    id: 'initial',
    label: 'Inicial',
    bgStyle: 'linear-gradient(135deg, #D81B60 0%, #FF7043 100%)',
  },
] as const;

export const VALID_NUTRI_AVATAR_IDS: ReadonlySet<string> = new Set(
  NUTRI_AVATAR_CATALOG.map((item) => item.id)
);

@Component({
  selector: 'app-a-nutri-avatar',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './nutri-avatar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NutriAvatarComponent {
  avatar = input<NutriAvatarId>('avocado');
  initial = input<string>('P');
  size = input<'sm' | 'md' | 'lg'>('sm');

  backgroundStyle = computed<string>(() => {
    const found = NUTRI_AVATAR_CATALOG.find((item) => item.id === this.avatar());
    return found ? found.bgStyle : NUTRI_AVATAR_CATALOG[0].bgStyle;
  });

  containerClasses = computed<string>(() => {
    const sizeMap: Record<'sm' | 'md' | 'lg', string> = {
      sm: 'w-9 h-9',
      md: 'w-11 h-11',
      lg: 'w-12 h-12',
    };
    const fruitDarkClass = this.avatar() !== 'initial' ? 'nutri-avatar-fruit' : '';
    return `rounded-full flex items-center justify-center shrink-0 overflow-hidden shadow-sm ring-1 ring-black/[0.06] dark:ring-white/10 select-none ${sizeMap[this.size()]} ${fruitDarkClass}`;
  });

  svgClasses = computed<string>(() => {
    const sizeMap: Record<'sm' | 'md' | 'lg', string> = {
      sm: 'w-[26px] h-[26px]',
      md: 'w-[30px] h-[30px]',
      lg: 'w-[34px] h-[34px]',
    };
    return sizeMap[this.size()];
  });

  initialClasses = computed<string>(() => {
    const sizeMap: Record<'sm' | 'md' | 'lg', string> = {
      sm: 'text-sm',
      md: 'text-base',
      lg: 'text-lg',
    };
    return `text-white font-bold leading-none uppercase tracking-tight ${sizeMap[this.size()]}`;
  });
}
