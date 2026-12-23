import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { EquivalentsModalComponent } from './equivalents-modal';

describe('EquivalentsModalComponent - Modern Nutrilev Redesign', () => {
  let component: EquivalentsModalComponent;
  let fixture: ComponentFixture<EquivalentsModalComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EquivalentsModalComponent, NoopAnimationsModule],
    }).compileComponents();

    fixture = TestBed.createComponent(EquivalentsModalComponent);
    fixture.componentRef.setInput('showModal', true);
    component = fixture.componentInstance;
  });

  it('parses SMAE portion strings into typographic whole, fraction, unit, and gram note', () => {
    expect(component.parsePortionDisplay('2 tazas (90g)')).toEqual({
      raw: '2 tazas (90g)',
      whole: '2',
      fraction: '',
      unit: 'tazas',
      note: '90g',
    });

    expect(component.parsePortionDisplay('1/2 taza (60g)')).toEqual({
      raw: '1/2 taza (60g)',
      whole: '',
      fraction: '½',
      unit: 'taza',
      note: '60g',
    });

    expect(component.parsePortionDisplay('1.5 tazas (150g)')).toEqual({
      raw: '1.5 tazas (150g)',
      whole: '1',
      fraction: '½',
      unit: 'tazas',
      note: '150g',
    });

    expect(component.parsePortionDisplay('1 pieza mediana')).toEqual({
      raw: '1 pieza mediana',
      whole: '1',
      fraction: '',
      unit: 'pieza mediana',
      note: '',
    });
  });

  it('renders SMAE food cards with inline unit and separate approximate gram line', () => {
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const portionBlocks = el.querySelectorAll('[data-testid="smae-item-portion"]');
    expect(portionBlocks.length).toBeGreaterThan(0);

    // First default Verdura is Lechuga: 2 tazas (90g)
    const firstPortion = portionBlocks[0];
    expect(firstPortion.querySelector('[data-testid="smae-item-whole"]')?.textContent?.trim()).toBe('2');
    expect(firstPortion.querySelector('[data-testid="smae-item-unit"]')?.textContent?.trim()).toBe('tazas');
    expect(firstPortion.querySelector('[data-testid="smae-item-note"]')?.textContent?.trim()).toBe('≈ 90g');
  });
});
