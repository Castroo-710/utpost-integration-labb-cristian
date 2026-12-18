# Pipeline – Utpost

*Exempelifyllt facit (M1). Tider är från en riktig körning på mallrepot – teamen fyller i sina egna.*

## Flödet

```mermaid
flowchart LR
  B[branch + commit] --> PR[pull request mot main]
  PR --> Q[Kvalitet<br/>npm ci · lint · format:check · test]
  PR --> BU[Bygg<br/>npm ci · build → artefakt]
  PR --> I[Integration<br/>services: postgres + mongo<br/>npm ci · seed · migrate:logs · test:api]
  I --> S
  Q --> S{status checks<br/>gröna?}
  BU --> S
  S -->|ja| M[merge – knappen är grön]
  S -->|nej| F[fixa, pusha igen<br/>körningen startar om]
  M --> MAIN[main är alltid byggbar]
```

## Vad som körs, och varför

| Steg | Kommando | Fångar | Tar |
|---|---|---|---|
| Lint | `npm run lint` (ESLint på `client/`) | oanvända variabler, fel i Vue-templates, `no-undef` | ~4 s |
| Format | `npm run format:check` (Prettier, bara kontroll) | filer som inte kördes genom Prettier – ändrar inget i CI, det gör man lokalt | ~2 s |
| Test | `npm test` (`vitest run`) | ett röktest på guidevyn den här veckan (M1) – riktiga tester i M2 | ~3 s |
| Bygg | `npm run build` (`vite build` av `client/`) | importfel, trasiga templates, allt som bara syns vid bygge | ~2 s |

`npm ci` (~25 s) dominerar – den installerar alla tre workspaces inklusive React-klientens beroenden. När `web/` tas bort (M6) halveras tiden.

## Integration (M5)

Kör integrationstesterna mot riktiga databaser. Postgres 16 och Mongo 8.2 startas som **services**: containrar bredvid jobbet, med healthcheck så att stegen inte börjar förrän databaserna svarar.

| Steg | Varför | Tid (PR #1) |
|---|---|---|
| Initialize containers | startar postgres och mongo och väntar på healthcheck | 24 s |
| `npm ci` | alla workspaces | 40 s |
| `npm run seed` | databasen är tom när jobbet startar: tabeller och testdata | 1 s |
| `npm run migrate:logs` | turloggarna till MongoDB, som `Tour.logs` läser från | <1 s |
| `npm run test:api` | 7 tester, 717 ms | 2 s |

Hela jobbet tog **78 s på PR #1** och **85 s på `main`**. Det körs parallellt med Kvalitet och Bygg, så det förlänger inte körningen.

**Adressen är `localhost:5432`, inte `postgres:5432`.** Stegen kör direkt på runnern, inte i ett compose-nätverk, så tjänstnamnet `postgres` finns inte där. Services publiceras på runnerns `localhost`, på containerns egen port 5432. Porten 5433 finns bara på våra datorer, där compose mappar om den.

**Beviset:** [PR #2](https://github.com/Castroo-710/utpost-integration-labb-cristian/pull/2) tog bort DataLoader i `Tour.user`. Integration blev rött (`expected 51 to be 2`), merge var blockerad, och PR:en stängdes utan merge.

## Branch protection (ruleset på `main`)

- Kräver PR – ingen pushar direkt till `main`
- Kräver status checks **Kvalitet**, **Bygg**, **Image** och **Integration** gröna innan merge
- 0 godkännare i det här labbrepot (jag gör labben ensam), minst 1 i teamrepot
- Kräver att branchen är uppdaterad mot `main` före merge (annars testas en kod som aldrig kommer att finnas)
- Gäller även admins

## Vanliga fel vi sett

- **Grönt lokalt, rött i CI:** `npm run lint` lokalt är samma kommando som i CI. Kör det innan du pushar. Skillnaden brukar vara en fil som inte är sparad, eller `--fix` lokalt som gömde felet.
- **`format:check` rött:** kör `npm run format --workspace=client` och committa. CI ska aldrig ändra kod, bara säga nej.
- **Status check heter fel i rulesetet:** namnet är jobbets `name:` (Kvalitet, Bygg) – inte filnamnet.
