import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { FreeCondimentsModalComponent } from './free-condiments-modal';

describe('FreeCondimentsModalComponent - Modern Nutrilev Redesign', () => {
  let component: FreeCondimentsModalComponent;
  let fixture: ComponentFixture<FreeCondimentsModalComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FreeCondimentsModalComponent, NoopAnimationsModule],
    }).compileComponents();

    fixture = TestBed.createComponent(FreeCondimentsModalComponent);
    fixture.componentRef.setInput('showModal', true);
    component = fixture.componentInstance;
  });

  it('renders Nutrilev hero header and condiment cards for the active category', () => {
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="condiments-hero-header"]')).not.toBeNull();

    const cards = el.querySelectorAll('[data-testid="condiment-card"]');
    expect(cards.length).toBeGreaterThan(0);
    expect(cards.length).toBe(component.filteredCondiments().length);
  });

  it('opens and closes the detail drawer when selecting a condiment', () => {
    fixture.detectChanges();

    const firstCondiment = component.filteredCondiments()[0];
    component.selectCondiment(firstCondiment);
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const drawer = el.querySelector('[data-testid="condiment-detail-drawer"]');
    expect(drawer).not.toBeNull();
    expect(drawer?.textContent).toContain(firstCondiment.name);
    expect(drawer?.textContent).toContain(firstCondiment.description);

    component.closeDetail();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="condiment-detail-drawer"]')).toBeNull();
  });
});
