# Bikes & Brews boekingen (Baserow + n8n)

## Architectuur

```
Landing page  ──GET──►  n8n: Bikes & Brews - Availability  ──►  Baserow (workshop_datums)
Landing page  ──POST─►  n8n: Bikes & Brews - Booking        ──►  Baserow (boekingen + update datums)
                                                          ├──►  Bevestigingsmail naar deelnemer
                                                          └──►  Notificatie naar pieter@polariswebstudio.com
```

## Eenmalige setup

### 1. Baserow credentials (self-hosted)

Je hebt **twee** soorten authenticatie nodig:

| Doel | Credential | Waar te vinden |
|------|------------|----------------|
| Tabellen/velden aanmaken | `BASEROW_USERNAME` + `BASEROW_PASSWORD` | Je Baserow login (JWT) |
| Rijen lezen/schrijven | `BASEROW_API_TOKEN` | Workspace → **Settings** → **Database tokens** |

Database tokens ondersteunen **geen** schema-wijzigingen. Voor `pnpm setup:bookings` op self-hosted zijn beide vereist.

n8n gebruikt de credential **Baserow Local** (zelfde username/password + host `https://baserow.polariswebstudio.com`).

### 2. Environment variables

```bash
cp .env.example .env
```

Vul in `.env`:

- `PUBLIC_N8N_*` URLs (staan al goed voor polariswebstudio)
- `BASEROW_API_TOKEN` (database token)
- `BASEROW_USERNAME` + `BASEROW_PASSWORD` (self-hosted)
- `BASEROW_DATABASE_ID` (bestaande DB) **of** `BASEROW_WORKSPACE_ID` (nieuwe DB)
- `N8N_API_KEY` (voor het setup-script)

### Baserow MCP (Cursor)

De MCP is al gekoppeld in `~/.cursor/mcp.json`:

```
https://baserow.polariswebstudio.com/mcp/<token>/sse
```

Na `pnpm setup:bookings`:

1. **Herstart** de Baserow MCP-server in Cursor (Settings → MCP → refresh)
2. Nieuwe tabellen (`workshop_datums`, `boekingen`) verschijnen als `create_row_table_*` tools
3. `list_tables` toont alle tabellen in de gekoppelde workspace

MCP kan **geen** tabellen aanmaken — alleen rijen in bestaande tabellen. Gebruik het setup-script of de Baserow UI voor schema.

### 3. Setup-script draaien

```bash
pnpm setup:bookings
```

Dit script:

- Maakt tabellen `workshop_datums` en `boekingen` aan in Baserow
- Seedt voorbeelddata (5 donderdagavonden)
- Werkt de table IDs bij in de n8n workflows

### 4. n8n workflows

De workflows zijn al aangemaakt en geactiveerd op `n8n.polariswebstudio.com`:

| Workflow | Webhook |
|----------|---------|
| Bikes & Brews - Availability | `GET /webhook/bikes-brews-availability` |
| Bikes & Brews - Booking | `POST /webhook/bikes-brews-booking` |

Beide gebruiken de bestaande **Baserow account** credential in n8n.

## Dashboard in Baserow

Na setup open je de database **Bikes & Brews**:

### Tabel `workshop_datums`

Beheer je avonden. Kolommen:

| Kolom | Gebruik |
|-------|---------|
| datum_id | Unieke sleutel (`2026-07-02`) |
| label | Weergave op de site |
| max_plaatsen | Altijd 4 |
| geboekt | Wordt automatisch verhoogd bij boeking |
| actief | Zet op `false` om een datum te verbergen |

### Tabel `boekingen`

Alle reserveringen. Handige views om aan te maken:

- **Komende boekingen** (filter: status ≠ geannuleerd)
- **Nog te betalen** (status = nieuw)
- **Vriendengroepen** (type_evenement = group)

## Nieuwe avond toevoegen

Voeg een rij toe in `workshop_datums`:

```
datum_id: 2026-07-16
label: Donderdagavond 16 juli
max_plaatsen: 4
geboekt: 0
actief: true
```

De site toont de datum automatisch bij de volgende page load.

## Zonder setup (lokaal ontwikkelen)

Zonder `.env` of vóór Baserow-setup gebruikt de site **fallback-data** uit `src/lib/booking.ts`. Boekingen falen dan met een duidelijke foutmelding.
