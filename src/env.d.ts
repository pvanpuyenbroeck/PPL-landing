/// <reference types="astro/client" />

interface ImportMetaEnv {
	readonly PUBLIC_N8N_AVAILABILITY_URL: string;
	readonly PUBLIC_N8N_BOOKING_URL: string;
}

interface ImportMeta {
	readonly env: ImportMetaEnv;
}
