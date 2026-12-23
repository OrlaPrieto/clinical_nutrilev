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

  it('parses replacement strings into emoji, food name, and highlighted quantity', () => {
    expect(component.parseReplacementOption('🌾 Quinoa cocida: 0.2 tza')).toEqual({
      emoji: '🌾',
      name: 'Quinoa cocida',
      amount: '0.2 tza',
    });

    expect(component.parseReplacementOption('🍚 Arroz blanco o integral cocido: 0.1 tza (25g)')).toEqual({
      emoji: '🍚',
      name: 'Arroz blanco o integral cocido',
      amount: '0.1 tza (25g)',
    });

    expect(component.parseReplacementOption('Papa cocida: 1/4 pieza')).toEqual({
      emoji: '',
      name: 'Papa cocida',
      amount: '1/4 pieza',
    });

    expect(component.parseReplacementOption('Verdura libre al gusto')).toEqual({
      emoji: '',
      name: 'Verdura libre al gusto',
      amount: '',
    });
  });

  it('renders Nutrilev-styled equivalents modal with prominent base and substitute quantity badges', () => {
    component.selectedIngredientForReplacement.set({
      nombre: 'Arroz o pasta cocida',
      cantidad: '1 taza (140 g)',
      grupo: 'Cereales',
      reemplazos: [
        '🌾 Quinoa cocida: 0.2 tza',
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
    const amounts = Array.from(el.querySelectorAll('[data-testid="equiv-item-amount"]')).map((a) =>
      a.textContent?.trim(),
    );

    expect(names).toEqual([
      'Quinoa cocida',
      'Arroz blanco o integral cocido',
      'Papa cocida o al horno',
    ]);
    expect(amounts).toEqual(['0.2 tza', '0.1 tza (25g)', '1/4 pieza']);
  });
});
