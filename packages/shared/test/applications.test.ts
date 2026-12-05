import { describe, expect, it } from 'vitest';
import { ApplicationCreateSchema, MeetingProposalSchema, detectSafetyFlags } from '../src/index.js';

describe('application schemas', () => {
  it('needs an introduction of 50 to 1000 characters and at most 6 hours', () => {
    const base = { moveIn: '2027-02-01', desiredMonths: 9, offeredHours: 3 };
    expect(ApplicationCreateSchema.safeParse({ ...base, introMessage: 'Merhaba!' }).success).toBe(
      false,
    );
    expect(
      ApplicationCreateSchema.safeParse({ ...base, introMessage: 'x'.repeat(60) }).success,
    ).toBe(true);
    expect(
      ApplicationCreateSchema.safeParse({ ...base, offeredHours: 8, introMessage: 'x'.repeat(60) })
        .success,
    ).toBe(false);
  });

  it('asks for a place when meeting in person', () => {
    const at = '2027-01-10T14:00:00+03:00';
    const inPerson = MeetingProposalSchema.safeParse({ startsAt: at, format: 'IN_PERSON' });
    expect(inPerson.error?.issues[0]?.message).toBe('LOCATION_REQUIRED');
    expect(MeetingProposalSchema.safeParse({ startsAt: at, format: 'VIDEO' }).success).toBe(true);
  });
});

describe('message safety flags', () => {
  it('spots requests for money, phone numbers, links and moving off the platform', () => {
    expect(detectSafetyFlags('Odayı ayırmak için önce kapora gönderir misiniz?')).toEqual([
      'PAYMENT_REQUEST',
    ]);
    expect(detectSafetyFlags('IBAN: TR12 0006 1005 1978 6457 8413 26')).toContain(
      'PAYMENT_REQUEST',
    );
    expect(detectSafetyFlags('Beni 0532 123 45 67 numaradan arayın')).toEqual(['PHONE_NUMBER']);
    expect(
      detectSafetyFlags('Whatsapp’tan yazalım, fotoğraflar www.example.com/oda adresinde'),
    ).toEqual(['EXTERNAL_LINK', 'OFF_PLATFORM']);
    expect(detectSafetyFlags('Salı günü 15:00 uygun mu? 2 saat kalabilirim.')).toEqual([]);
  });
});
