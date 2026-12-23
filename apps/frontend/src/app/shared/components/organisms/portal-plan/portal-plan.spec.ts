import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { PortalPlanOrganism } from './portal-plan';
import { ToastService } from '../../../services/toast.service';
import { DishImageService } from '../../../services/dish-image.service';
import { PatientService } from '../../../../services/patient';
import { signal } from '@angular/core';

describe('PortalPlanOrganism - Equivalents Modal Redesign', () => {
  let component: PortalPlanOrganism;
  let fixture: ComponentFixture<PortalPlanOrganism>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PortalPlanOrganism, NoopAnimationsModule, HttpClientTestingModule],
      providers: [
        { provide: PatientService, useValue: { getParsedMenu: jest.fn() } },
        { provide: ToastService, useValue: { show: jest.fn() } },
        {
          provide: DishImageService,
          useValue: {
            resolveImage: jest.fn().mockReturnValue(null),
            manifestLoaded: signal(true),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PortalPlanOrganism);
    fixture.componentRef.setInput('patient', {
      id: 'p1',
      nombre: 'Orlando',
      email: 'orlando@test.com',
    });
    component = fixture.componentInstance;
  });

  it('parses replacement strings into emoji, food name, and structured typographic quantity parts', () => {
    expect(component.parseReplacementOption('🫒 Aceite: 1 1/3 cucharadas')).toEqual({
      emoji: '🫒',
      name: 'Aceite',
      amount: '1 1/3 cucharadas',
      whole: '1',
      fraction: '⅓',
      unit: 'cucharadas',
      note: '',
    });

    expect(component.parseReplacementOption('🍚 Arroz blanco o integral cocido: 0.1 tza (25g)')).toEqual({
      emoji: '🍚',
      name: 'Arroz blanco o integral cocido',
      amount: '0.1 tza (25g)',
      whole: '0.1',
      fraction: '',
      unit: 'tza',
      note: '25g',
    });

    expect(component.parseReplacementOption('Papa cocida: 1/4 pieza')).toEqual({
      emoji: '',
      name: 'Papa cocida',
      amount: '1/4 pieza',
      whole: '',
      fraction: '¼',
      unit: 'pieza',
      note: '',
    });

    expect(component.parseReplacementOption('Verdura libre al gusto')).toEqual({
      emoji: '',
      name: 'Verdura libre al gusto',
      amount: '',
      whole: '',
      fraction: '',
      unit: '',
      note: '',
    });
  });

  it('renders Nutrilev-styled equivalents modal with modern typographic whole + fraction quantities', () => {
    component.selectedIngredientForReplacement.set({
      nombre: 'Arroz o pasta cocida',
      cantidad: '1 taza (140 g)',
      grupo: 'Cereales',
      reemplazos: [
        '🫒 Aceite vegetal: 1 1/3 cucharadas',
        '🍚 Arroz blanco o integral cocido: 0.1 tza (25g)',
        '🥔 Papa cocida o al horno: 1/4 pieza',
      ],
    });

    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const baseAmount = el.querySelector('[data-testid="equiv-base-amount"]');
    expect(baseAmount).not.toBeNull();
    expect(baseAmount?.textContent).toContain('1 taza (140 g)');

    const names = Array.from(el.querySelectorAll('[data-testid="equiv-item-name"]')).map((n) =>
      n.textContent?.trim(),
    );
    expect(names).toEqual([
      'Aceite vegetal',
      'Arroz blanco o integral cocido',
      'Papa cocida o al horno',
    ]);

    const firstRow = el.querySelectorAll('[data-testid="equiv-item-amount"]')[0];
    expect(firstRow?.querySelector('[data-testid="equiv-item-whole"]')?.textContent?.trim()).toBe('1');
    expect(firstRow?.querySelector('[data-testid="equiv-item-fraction"]')?.textContent?.trim()).toBe('⅓');
    expect(firstRow?.querySelector('[data-testid="equiv-item-unit"]')?.textContent?.trim()).toBe('cucharadas');

    const secondRow = el.querySelectorAll('[data-testid="equiv-item-amount"]')[1];
    expect(secondRow?.querySelector('[data-testid="equiv-item-whole"]')?.textContent?.trim()).toBe('0.1');
    expect(secondRow?.querySelector('[data-testid="equiv-item-unit"]')?.textContent?.trim()).toBe('tza');
    expect(secondRow?.querySelector('[data-testid="equiv-item-note"]')?.textContent?.trim()).toBe('≈ 25g');
  });
});
