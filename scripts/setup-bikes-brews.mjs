#!/usr/bin/env node
/**
 * Maakt Baserow-tabellen aan, seed workshopdata en werkt n8n-workflows bij.
 *
 * Self-hosted Baserow (baserow.polariswebstudio.com):
 *   BASEROW_USERNAME + BASEROW_PASSWORD  → JWT voor tabellen/velden aanmaken
 *   BASEROW_API_TOKEN                    → database token voor rijen seeden
 *
 * Vereist:
 *   N8N_API_KEY
 *
 * Optioneel:
 *   BASEROW_API_URL (default https://api.baserow.io)
 *   BASEROW_DATABASE_ID (bestaande database) of BASEROW_WORKSPACE_ID (nieuwe database)
 *   N8N_API_URL (default https://n8n.polariswebstudio.com)
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

function loadEnvFile() {
	const envPath = resolve(root, '.env');
	if (!existsSync(envPath)) return;
	for (const line of readFileSync(envPath, 'utf8').split('\n')) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		const eq = trimmed.indexOf('=');
		if (eq === -1) continue;
		const key = trimmed.slice(0, eq).trim();
		const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
		if (!process.env[key]) process.env[key] = value;
	}
}

loadEnvFile();

const BASEROW_API_URL = (process.env.BASEROW_API_URL || 'https://api.baserow.io').replace(/\/$/, '');
const BASEROW_API_TOKEN = process.env.BASEROW_API_TOKEN;
const BASEROW_USERNAME = process.env.BASEROW_USERNAME;
const BASEROW_PASSWORD = process.env.BASEROW_PASSWORD;
const BASEROW_DATABASE_ID = process.env.BASEROW_DATABASE_ID;
const BASEROW_WORKSPACE_ID = process.env.BASEROW_WORKSPACE_ID;
const N8N_API_URL = (process.env.N8N_API_URL || 'https://n8n.polariswebstudio.com').replace(/\/$/, '');
const N8N_API_KEY = process.env.N8N_API_KEY;
const IS_SELF_HOSTED = !BASEROW_API_URL.includes('api.baserow.io');

const SEED_DATES = [
	{ datum_id: '2026-06-12', label: 'Donderdagavond 12 juni', max_plaatsen: 4, geboekt: 3, actief: true },
	{ datum_id: '2026-06-19', label: 'Donderdagavond 19 juni', max_plaatsen: 4, geboekt: 1, actief: true },
	{ datum_id: '2026-06-25', label: 'Donderdagavond 25 juni', max_plaatsen: 4, geboekt: 2, actief: true },
	{ datum_id: '2026-07-02', label: 'Donderdagavond 2 juli', max_plaatsen: 4, geboekt: 0, actief: true },
	{ datum_id: '2026-07-09', label: 'Donderdagavond 9 juli', max_plaatsen: 4, geboekt: 4, actief: true },
];

let cachedJwt = null;

async function getJwtToken() {
	if (cachedJwt) return cachedJwt;
	if (!BASEROW_USERNAME || !BASEROW_PASSWORD) {
		throw new Error(
			'BASEROW_USERNAME en BASEROW_PASSWORD zijn vereist om tabellen aan te maken. ' +
				'Database tokens ondersteunen alleen rij-operaties (zie integrations/README.md).',
		);
	}
	const response = await fetch(`${BASEROW_API_URL}/api/user/token-auth/`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ username: BASEROW_USERNAME, password: BASEROW_PASSWORD }),
	});
	const data = await response.json();
	if (!response.ok) {
		throw new Error(`Baserow JWT login ${response.status}: ${JSON.stringify(data)}`);
	}
	if (!data.token) throw new Error('Geen JWT token ontvangen van Baserow');
	cachedJwt = data.token;
	return cachedJwt;
}

async function baserowRequest(path, options = {}, auth = 'auto') {
	const useJwt = auth === 'jwt' || (auth === 'auto' && IS_SELF_HOSTED);
	const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };

	if (useJwt) {
		headers.Authorization = `JWT ${await getJwtToken()}`;
	} else if (BASEROW_API_TOKEN) {
		headers.Authorization = `Token ${BASEROW_API_TOKEN}`;
	} else {
		throw new Error('BASEROW_API_TOKEN ontbreekt');
	}

	const response = await fetch(`${BASEROW_API_URL}${path}`, { ...options, headers });
	const text = await response.text();
	const data = text ? JSON.parse(text) : null;
	if (!response.ok) {
		throw new Error(`Baserow ${response.status}: ${JSON.stringify(data)}`);
	}
	return data;
}

async function baserowDataRequest(path, options = {}) {
	if (!BASEROW_API_TOKEN) {
		throw new Error('BASEROW_API_TOKEN ontbreekt (nodig om rijen te seeden)');
	}
	return baserowRequest(path, options, 'token');
}

async function n8nRequest(path, options = {}) {
	const response = await fetch(`${N8N_API_URL}/api/v1${path}`, {
		...options,
		headers: {
			'X-N8N-API-KEY': N8N_API_KEY,
			'Content-Type': 'application/json',
			...(options.headers || {}),
		},
	});
	const data = await response.json();
	if (!response.ok) {
		throw new Error(`n8n ${response.status}: ${JSON.stringify(data)}`);
	}
	return data;
}

async function createField(tableId, field) {
	return baserowRequest(`/api/database/fields/table/${tableId}/`, {
		method: 'POST',
		body: JSON.stringify(field),
	});
}

async function ensureField(tableId, field) {
	const fields = await baserowRequest(`/api/database/fields/table/${tableId}/`);
	const existing = fields.find((item) => item.name === field.name);
	if (existing) return existing.id;
	const created = await createField(tableId, field);
	return created.id;
}

async function ensureTable(databaseId, name) {
	const tables = await baserowRequest(`/api/database/tables/database/${databaseId}/`);
	const existing = tables.find((table) => table.name === name);
	if (existing) return existing.id;
	const created = await baserowRequest(`/api/database/tables/database/${databaseId}/`, {
		method: 'POST',
		body: JSON.stringify({ name }),
	});
	return created.id;
}

async function ensureDatabase() {
	if (BASEROW_DATABASE_ID) {
		return Number(BASEROW_DATABASE_ID);
	}
	if (!BASEROW_WORKSPACE_ID) {
		throw new Error('Geef BASEROW_DATABASE_ID of BASEROW_WORKSPACE_ID op.');
	}
	const db = await baserowRequest('/api/applications/', {
		method: 'POST',
		body: JSON.stringify({
			name: 'Bikes & Brews',
			type: 'database',
			workspace_id: Number(BASEROW_WORKSPACE_ID),
		}),
	});
	return db.id;
}

async function setupDatesTable(databaseId) {
	const tableId = await ensureTable(databaseId, 'workshop_datums');
	await ensureField(tableId, { name: 'datum_id', type: 'text' });
	await ensureField(tableId, { name: 'label', type: 'text' });
	await ensureField(tableId, { name: 'max_plaatsen', type: 'number', number_decimal_places: 0 });
	await ensureField(tableId, { name: 'geboekt', type: 'number', number_decimal_places: 0 });
	await ensureField(tableId, { name: 'actief', type: 'boolean' });
	return tableId;
}

async function setupBookingsTable(databaseId) {
	const tableId = await ensureTable(databaseId, 'boekingen');
	const textFields = [
		'voornaam',
		'achternaam',
		'email',
		'telefoon',
		'type_evenement',
		'fiets_type',
		'workshop_datum',
		'workshop_label',
		'groepsnaam',
	];
	for (const name of textFields) {
		await ensureField(tableId, { name, type: 'text' });
	}
	await ensureField(tableId, { name: 'deelnemers', type: 'number', number_decimal_places: 0 });
	await ensureField(tableId, { name: 'bedrag', type: 'number', number_decimal_places: 0 });
	await ensureField(tableId, {
		name: 'status',
		type: 'single_select',
		select_options: [
			{ value: 'nieuw', color: 'blue' },
			{ value: 'betaald', color: 'green' },
			{ value: 'bevestigd', color: 'dark-green' },
			{ value: 'geannuleerd', color: 'red' },
		],
	});
	return tableId;
}

async function seedDates(tableId) {
	const existing = await baserowDataRequest(
		`/api/database/rows/table/${tableId}/?user_field_names=true&size=200`,
	);
	const existingIds = new Set((existing.results || []).map((row) => row.datum_id));

	for (const row of SEED_DATES) {
		if (existingIds.has(row.datum_id)) continue;
		await baserowDataRequest(`/api/database/rows/table/${tableId}/?user_field_names=true`, {
			method: 'POST',
			body: JSON.stringify(row),
		});
	}
}

function patchTableIdsInCode(jsCode, datesTableId, bookingsTableId) {
	return jsCode
		.replace(/const DATES_TABLE_ID = \d+;/, `const DATES_TABLE_ID = ${datesTableId};`)
		.replace(/const BOOKINGS_TABLE_ID = \d+;/, `const BOOKINGS_TABLE_ID = ${bookingsTableId};`);
}

function patchBaserowHost(jsCode) {
	return jsCode.replaceAll('https://api.baserow.io', BASEROW_API_URL);
}

function patchHttpUrl(url, datesTableId, bookingsTableId) {
	return url
		.replace('https://api.baserow.io', BASEROW_API_URL)
		.replace('DATES_TABLE_ID', String(datesTableId))
		.replace('BOOKINGS_TABLE_ID', String(bookingsTableId));
}

const BASEROW_CREDENTIAL = {
	httpHeaderAuth: { id: '6Dgjdy0GTABVRAtc', name: 'Bikes & Brews Baserow Token' },
};

const SMTP_CREDENTIAL = {
	smtp: { id: 'oPt4sqxY4aCmq0Ej', name: 'SMTP pieter polariswebstudio' },
};

function buildAvailabilityWorkflow(datesTableId) {
	const fetchUrl = patchHttpUrl(
		`${BASEROW_API_URL}/api/database/rows/table/DATES_TABLE_ID/?user_field_names=true&size=200`,
		datesTableId,
		0,
	);

	return {
		nodes: [
			{
				id: 'webhook-availability',
				name: 'Availability Webhook',
				type: 'n8n-nodes-base.webhook',
				typeVersion: 2.1,
				position: [0, 0],
				parameters: {
					httpMethod: 'GET',
					path: 'bikes-brews-availability',
					responseMode: 'responseNode',
					options: { allowedOrigins: '*' },
				},
				webhookId: '780302cc-5c81-430b-b841-13b863603d6d',
			},
			{
				id: 'fetch-dates',
				name: 'Fetch Dates',
				type: 'n8n-nodes-base.httpRequest',
				typeVersion: 4.4,
				position: [280, 0],
				parameters: {
					method: 'GET',
					url: fetchUrl,
					authentication: 'predefinedCredentialType',
					nodeCredentialType: 'httpHeaderAuth',
					options: {},
				},
				credentials: BASEROW_CREDENTIAL,
			},
			{
				id: 'transform-dates',
				name: 'Transform Dates',
				type: 'n8n-nodes-base.code',
				typeVersion: 2,
				position: [560, 0],
				parameters: {
					jsCode: `const response = $input.first().json;
const rows = response.results || [];
const dates = rows
  .filter((row) => row.actief !== false)
  .map((row) => {
    const max = Number(row.max_plaatsen ?? 4);
    const booked = Number(row.geboekt ?? 0);
    const spots = Math.max(0, max - booked);
    return {
      id: row.datum_id,
      label: row.label,
      spots,
      full: spots === 0,
    };
  })
  .filter((row) => row.id)
  .sort((a, b) => String(a.id).localeCompare(String(b.id)));

return [{ json: { ok: true, dates } }];`,
				},
			},
			{
				id: 'respond-availability',
				name: 'Respond JSON',
				type: 'n8n-nodes-base.respondToWebhook',
				typeVersion: 1.5,
				position: [840, 0],
				parameters: {
					respondWith: 'json',
					responseBody: '={{ $json }}',
					options: {
						responseHeaders: {
							entries: [
								{ name: 'Access-Control-Allow-Origin', value: '*' },
								{ name: 'Cache-Control', value: 'no-store' },
							],
						},
					},
				},
			},
		],
		connections: {
			'Availability Webhook': { main: [[{ node: 'Fetch Dates', type: 'main', index: 0 }]] },
			'Fetch Dates': { main: [[{ node: 'Transform Dates', type: 'main', index: 0 }]] },
			'Transform Dates': { main: [[{ node: 'Respond JSON', type: 'main', index: 0 }]] },
		},
	};
}

function buildBookingWorkflow(datesTableId, bookingsTableId) {
	return {
		nodes: [
			{
				id: 'webhook-booking',
				name: 'Booking Webhook',
				type: 'n8n-nodes-base.webhook',
				typeVersion: 2.1,
				position: [0, 0],
				parameters: {
					httpMethod: 'POST',
					path: 'bikes-brews-booking',
					responseMode: 'responseNode',
					options: { allowedOrigins: '*' },
				},
				webhookId: 'f254672e-a628-4cf7-ae1d-b4150a3fd34e',
			},
			{
				id: 'validate-booking',
				name: 'Validate Booking',
				type: 'n8n-nodes-base.code',
				typeVersion: 2,
				position: [280, 0],
				parameters: {
					jsCode: `const input = $input.first().json;
const body = input.body || input;

function fail(message, code = 400) {
  return [{ json: { ok: false, error: message, code } }];
}

const required = ['eventType', 'bikeType', 'workshopDate', 'firstName', 'lastName', 'email', 'phone'];
for (const key of required) {
  if (!body[key]) return fail(\`Ontbrekend veld: \${key}\`);
}

if (!['open', 'group'].includes(body.eventType)) return fail('Ongeldig type evenement');
if (!['race', 'gravel', 'mtb'].includes(body.bikeType)) return fail('Ongeldig fiets type');

const participants = body.eventType === 'group' ? 4 : 1;
const price = body.eventType === 'group' ? 240 : 60;
const filters = encodeURIComponent(JSON.stringify({
  filter_type: 'AND',
  filters: [{ field: 'datum_id', type: 'equal', value: body.workshopDate }],
}));

return [{
  json: {
    ok: true,
    body,
    participants,
    price,
    filters,
    datesTableId: ${datesTableId},
    bookingsTableId: ${bookingsTableId},
  },
}];`,
				},
			},
			{
				id: 'if-valid',
				name: 'Valid?',
				type: 'n8n-nodes-base.if',
				typeVersion: 2.2,
				position: [520, 0],
				parameters: {
					conditions: {
						options: { version: 2, leftValue: '', caseSensitive: true, typeValidation: 'strict' },
						combinator: 'and',
						conditions: [
							{
								id: 'cond-valid',
								leftValue: '={{ $json.ok }}',
								rightValue: true,
								operator: { type: 'boolean', operation: 'true', singleValue: true },
							},
						],
					},
				},
			},
			{
				id: 'fetch-date',
				name: 'Fetch Date Row',
				type: 'n8n-nodes-base.httpRequest',
				typeVersion: 4.4,
				position: [760, -80],
				parameters: {
					method: 'GET',
					url: `=${BASEROW_API_URL}/api/database/rows/table/{{ $json.datesTableId }}/?user_field_names=true&filters={{ $json.filters }}`,
					authentication: 'predefinedCredentialType',
					nodeCredentialType: 'httpHeaderAuth',
					options: {},
				},
				credentials: BASEROW_CREDENTIAL,
			},
			{
				id: 'process-booking',
				name: 'Process Booking',
				type: 'n8n-nodes-base.code',
				typeVersion: 2,
				position: [1000, -80],
				parameters: {
					jsCode: `const validated = $('Validate Booking').first().json;
const body = validated.body;
const dateResponse = $input.first().json;
const dateRow = (dateResponse.results || [])[0];

function fail(message, code = 400) {
  return [{ json: { ok: false, error: message, code } }];
}

if (!dateRow) return fail('Datum niet gevonden', 404);
if (dateRow.actief === false) return fail('Deze datum is niet meer beschikbaar', 409);

const max = Number(dateRow.max_plaatsen ?? 4);
const booked = Number(dateRow.geboekt ?? 0);
const spotsLeft = Math.max(0, max - booked);
const participants = validated.participants;

if (body.eventType === 'group' && booked > 0) {
  return fail('Deze avond is niet meer leeg voor een vriendengroep', 409);
}
if (participants > spotsLeft) {
  return fail(\`Nog maar \${spotsLeft} plek(ken) beschikbaar\`, 409);
}

return [{
  json: {
    ok: true,
    dateRowId: dateRow.id,
    newGeboekt: booked + participants,
    bookingPayload: {
      voornaam: body.firstName,
      achternaam: body.lastName,
      email: body.email,
      telefoon: body.phone,
      type_evenement: body.eventType,
      fiets_type: body.bikeType,
      workshop_datum: body.workshopDate,
      workshop_label: body.workshopDateLabel || '',
      deelnemers: participants,
      groepsnaam: body.groupName || '',
      bedrag: validated.price,
      status: 'nieuw',
    },
    response: {
      ok: true,
      price: validated.price,
      participants,
      workshopDate: body.workshopDate,
      workshopDateLabel: body.workshopDateLabel || '',
      email: body.email,
      firstName: body.firstName,
      lastName: body.lastName,
      eventType: body.eventType,
    },
    datesTableId: validated.datesTableId,
    bookingsTableId: validated.bookingsTableId,
  },
}];`,
				},
			},
			{
				id: 'if-booking-ok',
				name: 'Booking OK?',
				type: 'n8n-nodes-base.if',
				typeVersion: 2.2,
				position: [1240, -80],
				parameters: {
					conditions: {
						options: { version: 2, leftValue: '', caseSensitive: true, typeValidation: 'strict' },
						combinator: 'and',
						conditions: [
							{
								id: 'cond-ok',
								leftValue: '={{ $json.ok }}',
								rightValue: true,
								operator: { type: 'boolean', operation: 'true', singleValue: true },
							},
						],
					},
				},
			},
			{
				id: 'create-booking',
				name: 'Create Booking Row',
				type: 'n8n-nodes-base.httpRequest',
				typeVersion: 4.4,
				position: [1480, -160],
				parameters: {
					method: 'POST',
					url: `=${BASEROW_API_URL}/api/database/rows/table/{{ $json.bookingsTableId }}/?user_field_names=true`,
					authentication: 'predefinedCredentialType',
					nodeCredentialType: 'httpHeaderAuth',
					sendBody: true,
					specifyBody: 'json',
					jsonBody: '={{ $json.bookingPayload }}',
					options: {},
				},
				credentials: BASEROW_CREDENTIAL,
			},
			{
				id: 'update-date',
				name: 'Update Date Row',
				type: 'n8n-nodes-base.httpRequest',
				typeVersion: 4.4,
				position: [1720, -160],
				parameters: {
					method: 'PATCH',
					url: `=${BASEROW_API_URL}/api/database/rows/table/{{ $('Process Booking').item.json.datesTableId }}/{{ $('Process Booking').item.json.dateRowId }}/?user_field_names=true`,
					authentication: 'predefinedCredentialType',
					nodeCredentialType: 'httpHeaderAuth',
					sendBody: true,
					specifyBody: 'json',
					jsonBody: '={{ { geboekt: $("Process Booking").item.json.newGeboekt } }}',
					options: {},
				},
				credentials: BASEROW_CREDENTIAL,
			},
			{
				id: 'build-emails',
				name: 'Build Email Content',
				type: 'n8n-nodes-base.code',
				typeVersion: 2,
				position: [1840, -240],
				parameters: {
					jsCode: `const booking = $('Process Booking').first().json;
const r = booking.response;
const p = booking.bookingPayload;
const bikeLabels = { race: 'Koersfiets', gravel: 'Gravelbike', mtb: 'MTB' };
const eventLabel = r.eventType === 'group' ? 'Vriendengroep (4 personen)' : 'Open avond';
const dateLabel = r.workshopDateLabel || r.workshopDate;
const participantText = [
  \`Dag \${r.firstName},\`, '', 'Bedankt voor je inschrijving voor Bikes & Brews bij Polaris Bike Lab in Deinze!', '',
  'Jouw boeking:', \`- Avond: \${dateLabel}\`, \`- Type: \${eventLabel}\`,
  \`- Fiets: \${bikeLabels[p.fiets_type] || p.fiets_type}\`, \`- Deelnemers: \${r.participants}\`, \`- Totaalbedrag: EUR \${r.price}\`, '',
  'Je ontvangt binnenkort betalingsinstructies. Je plek is pas definitief na betaling.', '',
  'Wat meebrengen?', '- Je eigen fiets (koers, gravel of MTB)', '- Eventueel specifieke onderdelen waar je vragen over hebt', '',
  'Locatie: Polaris Bike Lab, Deinze', '', 'Vragen? Antwoord gerust op deze mail.', '',
  'Tot in de garage!', 'Pieter', 'Polaris Bike Lab',
].join('\\n');
const adminText = [
  'Nieuwe Bikes & Brews boeking', '', \`Naam: \${r.firstName} \${r.lastName}\`, \`E-mail: \${r.email}\`, \`Telefoon: \${p.telefoon}\`,
  \`Type: \${eventLabel}\`, ...(p.groepsnaam ? [\`Groepsnaam: \${p.groepsnaam}\`] : []),
  \`Fiets: \${bikeLabels[p.fiets_type] || p.fiets_type}\`, \`Datum: \${dateLabel}\`, \`Deelnemers: \${r.participants}\`, \`Bedrag: EUR \${r.price}\`,
  'Status: nieuw (nog te betalen)', '', 'Baserow: database Bikes & Brews → tabel boekingen',
].join('\\n');
return [{ json: { participantTo: r.email, participantSubject: \`Bevestiging Bikes & Brews – \${dateLabel}\`, participantText, adminSubject: \`Nieuwe Bikes & Brews boeking: \${dateLabel}\`, adminText, response: r } }];`,
				},
			},
			{
				id: 'email-confirm',
				name: 'Confirm Participant',
				type: 'n8n-nodes-base.emailSend',
				typeVersion: 2.1,
				position: [2080, -320],
				parameters: {
					fromEmail: 'Polaris Bike Lab <pieter@polariswebstudio.com>',
					toEmail: '={{ $json.participantTo }}',
					subject: '={{ $json.participantSubject }}',
					emailFormat: 'text',
					text: '={{ $json.participantText }}',
				},
				credentials: SMTP_CREDENTIAL,
			},
			{
				id: 'email-notify',
				name: 'Notify Pieter',
				type: 'n8n-nodes-base.emailSend',
				typeVersion: 2.1,
				position: [2320, -160],
				parameters: {
					fromEmail: 'pieter@polariswebstudio.com',
					toEmail: 'pieter@polariswebstudio.com',
					subject: "={{ $('Build Email Content').item.json.adminSubject }}",
					emailFormat: 'text',
					text: "={{ $('Build Email Content').item.json.adminText }}",
				},
				credentials: SMTP_CREDENTIAL,
			},
			{
				id: 'respond-success',
				name: 'Respond Success',
				type: 'n8n-nodes-base.respondToWebhook',
				typeVersion: 1.5,
				position: [2440, -160],
				parameters: {
					respondWith: 'json',
					responseBody: '={{ { ok: true, price: $("Build Email Content").item.json.response.price, participants: $("Build Email Content").item.json.response.participants } }}',
					options: {
						responseHeaders: {
							entries: [{ name: 'Access-Control-Allow-Origin', value: '*' }],
						},
					},
				},
			},
			{
				id: 'respond-error',
				name: 'Respond Error',
				type: 'n8n-nodes-base.respondToWebhook',
				typeVersion: 1.5,
				position: [760, 120],
				parameters: {
					respondWith: 'json',
					responseBody: '={{ { ok: false, error: $json.error } }}',
					options: {
						responseCode: '={{ $json.code || 400 }}',
						responseHeaders: {
							entries: [{ name: 'Access-Control-Allow-Origin', value: '*' }],
						},
					},
				},
			},
		],
		connections: {
			'Booking Webhook': { main: [[{ node: 'Validate Booking', type: 'main', index: 0 }]] },
			'Validate Booking': { main: [[{ node: 'Valid?', type: 'main', index: 0 }]] },
			'Valid?': {
				main: [
					[{ node: 'Fetch Date Row', type: 'main', index: 0 }],
					[{ node: 'Respond Error', type: 'main', index: 0 }],
				],
			},
			'Fetch Date Row': { main: [[{ node: 'Process Booking', type: 'main', index: 0 }]] },
			'Process Booking': { main: [[{ node: 'Booking OK?', type: 'main', index: 0 }]] },
			'Booking OK?': {
				main: [
					[{ node: 'Create Booking Row', type: 'main', index: 0 }],
					[{ node: 'Respond Error', type: 'main', index: 0 }],
				],
			},
			'Create Booking Row': { main: [[{ node: 'Update Date Row', type: 'main', index: 0 }]] },
			'Update Date Row': { main: [[{ node: 'Build Email Content', type: 'main', index: 0 }]] },
			'Build Email Content': { main: [[{ node: 'Confirm Participant', type: 'main', index: 0 }]] },
			'Confirm Participant': { main: [[{ node: 'Notify Pieter', type: 'main', index: 0 }]] },
			'Notify Pieter': { main: [[{ node: 'Respond Success', type: 'main', index: 0 }]] },
		},
	};
}

async function patchN8nWorkflows(datesTableId, bookingsTableId, config) {
	const workflows = await n8nRequest('/workflows?limit=100');
	const targets = [
		{ name: 'Bikes & Brews - Availability', id: 'zK9vd9beYsD4jEiX', build: () => buildAvailabilityWorkflow(datesTableId) },
		{ name: 'Bikes & Brews - Booking', id: 'RADgjosi4Fyh1Bnf', build: () => buildBookingWorkflow(datesTableId, bookingsTableId) },
	];

	for (const target of targets) {
		const wf = workflows.data?.find((w) => w.name === target.name || w.id === target.id);
		if (!wf) {
			console.warn(`Workflow niet gevonden: ${target.name}`);
			continue;
		}
		const full = await n8nRequest(`/workflows/${wf.id}`);
		const built = target.build();
		await n8nRequest(`/workflows/${wf.id}`, {
			method: 'PUT',
			body: JSON.stringify({
				name: full.name,
				nodes: built.nodes,
				connections: built.connections,
				settings: full.settings,
			}),
		});
		if (target.name.includes('Availability')) config.n8n.availabilityWorkflowId = wf.id;
		if (target.name.includes('Booking')) config.n8n.bookingWorkflowId = wf.id;
		console.log(`n8n workflow bijgewerkt: ${target.name} (${wf.id})`);
	}
}

async function main() {
	if (!N8N_API_KEY) throw new Error('N8N_API_KEY ontbreekt');
	if (IS_SELF_HOSTED && (!BASEROW_USERNAME || !BASEROW_PASSWORD)) {
		throw new Error(
			'Self-hosted Baserow: voeg BASEROW_USERNAME en BASEROW_PASSWORD toe aan .env (zelfde login als n8n credential "Baserow Local").',
		);
	}

	console.log('Database aanmaken of gebruiken...');
	const databaseId = await ensureDatabase();
	console.log(`Database ID: ${databaseId}`);

	console.log('Tabellen aanmaken...');
	const datesTableId = await setupDatesTable(databaseId);
	const bookingsTableId = await setupBookingsTable(databaseId);
	console.log(`workshop_datums: ${datesTableId}`);
	console.log(`boekingen: ${bookingsTableId}`);

	console.log('Seed-data schrijven...');
	await seedDates(datesTableId);

	const config = {
		databaseId,
		datesTableId,
		bookingsTableId,
		baserowApiUrl: BASEROW_API_URL,
		n8n: { availabilityWorkflowId: '', bookingWorkflowId: '' },
		mcp: {
			note: 'Herstart Cursor MCP na setup; nieuwe tabellen verschijnen als create_row_table_* tools.',
			endpoint: 'https://baserow.polariswebstudio.com/mcp/<jouw-token>/sse',
		},
	};
	const configPath = resolve(root, 'integrations/baserow/config.json');
	writeFileSync(configPath, JSON.stringify(config, null, 2));
	console.log(`Config opgeslagen: ${configPath}`);

	console.log('n8n workflows patchen...');
	await patchN8nWorkflows(datesTableId, bookingsTableId, config);
	writeFileSync(configPath, JSON.stringify(config, null, 2));

	console.log('\nKlaar!');
	console.log('1. Controleer n8n credential "Baserow Local" (username/password/host)');
	console.log('2. Herstart Baserow MCP in Cursor (nieuwe tabel-tools laden)');
	console.log('3. Test: curl https://n8n.polariswebstudio.com/webhook/bikes-brews-availability');
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
