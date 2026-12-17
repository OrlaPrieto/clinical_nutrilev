import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { UpdatePatientDto } from './update-patient.dto';
import { CreateProgressDto } from './create-progress.dto';
import { UpdateProgressDto } from './update-progress.dto';

describe('Patient & Progress DTO Validation Contract', () => {
  // Mirrors the global ValidationPipe configured in src/main.ts
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: false,
    transform: true,
  });

  describe('UpdatePatientDto', () => {
    it('accepts a full Supabase patient row including legacy consent columns without throwing 400', async () => {
      const payload = {
        id: 'd22e963b-f853-44d7-9d34-54164d7381d1',
        nombre: 'Ana García',
        email: 'ana@example.com',
        telefono: '6141234567',
        edad: '29',
        estatura: '1.69',
        acceso_portal: true,
        dado_de_baja: false,
        plan_citas: '4',
        plan_citas_completadas: '2',
        autoriza_compartir_resultados: true,
        fecha_consentimiento_resultados: '2026-12-01T00:00:00Z',
        alcance_consentimiento_resultados: 'iniciales',
        // Simulate an unknown future Supabase column
        future_db_column_xyz: 'should-be-stripped',
      };

      const result = await pipe.transform(payload, {
        type: 'body',
        metatype: UpdatePatientDto,
      });

      expect(result.nombre).toBe('Ana García');
      expect(result.edad).toBe(29);
      expect(result.plan_citas).toBe(4);
      expect((result as any).future_db_column_xyz).toBeUndefined();
    });

    it('rejects invalid email format with 400 BadRequestException', async () => {
      await expect(
        pipe.transform(
          { email: 'not-a-valid-email' },
          { type: 'body', metatype: UpdatePatientDto },
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('CreateProgressDto & UpdateProgressDto', () => {
    it('accepts valid progress payload and strips unknown fields', async () => {
      const payload = {
        patient_id: 'd22e963b-f853-44d7-9d34-54164d7381d1',
        weight: 68.5,
        body_fat: 24.2,
        muscle_mass: 26.8,
        unknown_field: 'strip-me',
      };

      const created = await pipe.transform(payload, {
        type: 'body',
        metatype: CreateProgressDto,
      });
      expect(created.patient_id).toBe(payload.patient_id);
      expect((created as any).unknown_field).toBeUndefined();

      const updated = await pipe.transform(
        { weight: 67.9, unknown_field: 'strip-me' },
        { type: 'body', metatype: UpdateProgressDto },
      );
      expect(updated.weight).toBe(67.9);
      expect((updated as any).unknown_field).toBeUndefined();
    });
  });
});
