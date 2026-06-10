export interface WorkshopDate {
	id: string;
	label: string;
	spots: number;
	full: boolean;
}

export interface BookingPayload {
	eventType: 'open' | 'group';
	bikeType: 'race' | 'gravel' | 'mtb';
	workshopDate: string;
	workshopDateLabel?: string;
	groupName?: string;
	participants?: number;
	firstName: string;
	lastName: string;
	email: string;
	phone: string;
	gdpr: boolean;
	price: number;
	pricePerPerson: number;
	submittedAt: string;
	source: string;
}

export const FALLBACK_DATES: WorkshopDate[] = [
	{ id: '2026-06-12', label: 'Donderdagavond 12 juni', spots: 1, full: false },
	{ id: '2026-06-19', label: 'Donderdagavond 19 juni', spots: 3, full: false },
	{ id: '2026-06-25', label: 'Donderdagavond 25 juni', spots: 2, full: false },
	{ id: '2026-07-02', label: 'Donderdagavond 2 juli', spots: 4, full: false },
	{ id: '2026-07-09', label: 'Donderdagavond 9 juli', spots: 0, full: true },
];

export function getAvailabilityUrl(): string {
	return import.meta.env.PUBLIC_N8N_AVAILABILITY_URL ?? '';
}

export function getBookingUrl(): string {
	return import.meta.env.PUBLIC_N8N_BOOKING_URL ?? '';
}

export async function fetchAvailability(): Promise<WorkshopDate[]> {
	const url = getAvailabilityUrl();
	if (!url) return FALLBACK_DATES;

	try {
		const response = await fetch(url, {
			method: 'GET',
			headers: { Accept: 'application/json' },
		});
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const data = (await response.json()) as { ok?: boolean; dates?: WorkshopDate[] };
		if (!data.ok || !Array.isArray(data.dates) || data.dates.length === 0) {
			throw new Error('Ongeldig antwoord');
		}
		return data.dates;
	} catch {
		return FALLBACK_DATES;
	}
}

export async function submitBooking(payload: BookingPayload): Promise<{ ok: boolean; error?: string }> {
	const url = getBookingUrl();
	if (!url) {
		return { ok: false, error: 'Boekings-URL is niet geconfigureerd.' };
	}

	try {
		const response = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify(payload),
		});
		const data = (await response.json()) as { ok?: boolean; error?: string };
		if (!response.ok || !data.ok) {
			return { ok: false, error: data.error ?? 'Boeking mislukt. Probeer opnieuw of neem contact op.' };
		}
		return { ok: true };
	} catch {
		return { ok: false, error: 'Netwerkfout. Controleer je verbinding en probeer opnieuw.' };
	}
}
