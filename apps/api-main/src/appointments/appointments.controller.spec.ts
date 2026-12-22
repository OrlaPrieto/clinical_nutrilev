import { HttpException } from '@nestjs/common';
import { AppointmentsController } from './appointments.controller';

describe('AppointmentsController - Google Calendar Business Rules', () => {
  const mockCalendarService = {
    getEvent: jest.fn(),
    getEventsForRange: jest.fn(),
    updateEventColor: jest.fn(),
    updateEventColorAndDescription: jest.fn(),
  };

  const mockPushService = {};
  const mockPatientService = {};
  const mockConfigService = { get: jest.fn() };

  let controller: AppointmentsController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new AppointmentsController(
      mockCalendarService as any,
      mockPushService as any,
      mockPatientService as any,
      mockConfigService as any,
    );
  });

  const makeReq = (email = 'patient@example.com', role = 'patient') => ({
    authUser: { email, role },
  });

  it('maps paid Mint ("2") appointment to Lavender ("3") on confirm', async () => {
    mockCalendarService.getEvent.mockResolvedValue({
      id: 'evt-1',
      colorId: '2',
      description: 'Cita nutrición',
      attendees: [{ email: 'patient@example.com' }],
    });

    const res = await controller.confirmAppointment(
      { email: 'patient@example.com', eventId: 'evt-1' },
      makeReq(),
    );

    expect(res).toEqual({ success: true, status: 'confirmed', colorId: '3' });
    expect(mockCalendarService.updateEventColorAndDescription).toHaveBeenCalledWith(
      'evt-1',
      '3',
      expect.stringContaining('[Cita confirmada'),
    );
  });

  it('maps paid Peacock ("7") appointment to Lavender ("3") on confirm', async () => {
    mockCalendarService.getEvent.mockResolvedValue({
      id: 'evt-2',
      colorId: '7',
      description: '',
      attendees: [{ email: 'patient@example.com' }],
    });

    const res = await controller.confirmAppointment(
      { email: 'patient@example.com', eventId: 'evt-2' },
      makeReq(),
    );

    expect(res.colorId).toBe('3');
  });

  it('maps non-paid appointment color (e.g. "5" or undefined) to Sage ("10") on confirm', async () => {
    mockCalendarService.getEvent.mockResolvedValue({
      id: 'evt-3',
      colorId: '5',
      description: '',
      attendees: [{ email: 'patient@example.com' }],
    });

    const res = await controller.confirmAppointment(
      { email: 'patient@example.com', eventId: 'evt-3' },
      makeReq(),
    );

    expect(res.colorId).toBe('10');
  });

  it('sets colorId to Tomato ("11") on cancel', async () => {
    mockCalendarService.getEvent.mockResolvedValue({
      id: 'evt-4',
      colorId: '2',
      attendees: [{ email: 'patient@example.com' }],
    });

    const res = await controller.cancelAppointment(
      { email: 'patient@example.com', eventId: 'evt-4' },
      makeReq(),
    );

    expect(res).toEqual({ success: true, status: 'cancelled', colorId: '11' });
    expect(mockCalendarService.updateEventColor).toHaveBeenCalledWith('evt-4', '11');
  });

  it('blocks a patient from confirming another patient event', async () => {
    mockCalendarService.getEvent.mockResolvedValue({
      id: 'evt-5',
      colorId: '2',
      attendees: [{ email: 'other@example.com' }],
    });

    await expect(
      controller.confirmAppointment(
        { email: 'patient@example.com', eventId: 'evt-5' },
        makeReq('patient@example.com', 'patient'),
      ),
    ).rejects.toThrow(HttpException);
  });

  it('returns weekly, monthly, and yearly appointment stats from Google Calendar', async () => {
    const nowIso = new Date().toISOString();
    mockCalendarService.getEventsForRange.mockResolvedValue([
      { id: 'a1', status: 'confirmed', colorId: '10', start: { dateTime: nowIso } },
      { id: 'a2', status: 'confirmed', colorId: '11', start: { dateTime: nowIso } },
    ]);

    const res = await controller.getAppointmentStats();

    expect(mockCalendarService.getEventsForRange).toHaveBeenCalledTimes(1);
    expect(res.source).toBe('google_calendar');
    expect(res.weekCount).toBe(1);
    expect(res.monthCount).toBe(1);
    expect(res.yearCount).toBe(1);
    expect(res.monthlyBreakdown).toHaveLength(12);
  });

  it('returns graceful unavailable stats when Google Calendar fails', async () => {
    mockCalendarService.getEventsForRange.mockRejectedValue(
      new Error('Google authentication has not been initialized.'),
    );

    const res = await controller.getAppointmentStats();

    expect(res.source).toBe('unavailable');
    expect(res.weekCount).toBe(0);
    expect(res.monthCount).toBe(0);
    expect(res.yearCount).toBe(0);
    expect(res.monthlyBreakdown).toHaveLength(12);
  });
});
