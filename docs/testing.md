# Teststrategi – Utpost

*Beslutsdokument, det första av teamets sex. Skrivet i M2, hålls levande. (Det här är ett ifyllt exempel – ert eget ska bygga på er `docs/debt.md` och era egna argument.)*

**Datum:** 2026-10-02
**Beslut:** Vi testar ren logik som enhetstester och vyer som komponenttester med Vue Testing Library. API:et mockas på modulnivå (`vi.mock('../api')`). Inga E2E-tester förrän appen kör i en miljö där de kan köras (M6). Varje buggfix får ett regressionstest.

## Bakgrund
Vi ärvde en klient utan ett enda test och ett API vars kontrakt bara fanns i huvudet på den som skrev det. Pipelinen från M1 kör ett röktest – den behöver något att köra. Sex vyer ska portas till Vue innan M6, och varje portering är en chans att införa en bugg som ingen märker.

## Nivåer
- **Enhet (Vitest):** funktioner utan Vue i sig – `lib/tours.ts` (höjdmeter, formatering), senare validering och datum. Millisekunder, inga mockar.
- **Komponent (Vitest + Vue Testing Library):** vyerna. Rendera, fråga som en användare (`getByRole`, `getByLabelText`), interagera med `user-event`. API-modulen mockad.
- **API (integration, M5):** Vitest i `api/` mot GraphQL-servern via `yoga.fetch`, med riktiga Postgres och MongoDB. Körs lokalt med `npm run test:api` och i pipelinen av jobbet **Integration**.
- **E2E:** inte förrän M6. Då ett smoke-test mot staging.

## Karta: vad testas var

| Del av Utpost | Nivå | Varför just där? | Finns test i dag? |
|---|---|---|---|
| Höjdmeter (`elevationGain`) | enhet | ren beräkning, hade en bugg (saknad höjd = 0) | ja, 3 st inkl. regression |
| Kilometerformatering | enhet | ren funktion | ja |
| Guidevyn (lista + sök) | komponent | beteende i UI: filtrering, tom lista, fel | ja, 4 st |
| Turvyn (tabell) | komponent | nästa vy att porta – test skrivs i samma PR | nej |
| Turdetalj | komponent | beroende av `elevationGain` som redan är testad; kan vänta | nej |
| `api.ts` | ingen egen | tre rader; testas indirekt genom komponenttesterna | – |
| Inloggning (Pinia-store) | enhet på storen | logik utan UI; komponenttest på LoginView när den portas | nej |
| Routern | ingen | Vue Routers beteende är inte vårt att testa | – |
| GraphQL-API:et: N+1, inloggning, Mongo-loggar | integration | bara ett test mot det riktiga API:et ser antalet databasfrågor och att data kommer från rätt databas | ja, 7 st i `api/src/graphql/server.test.js` |

## Regler
- En PR mergas bara när pipelinen är grön **och** ny logik har ett test som visar vad den ska göra.
- En buggfix kommer alltid med ett regressionstest som är rött före fixen. Skuldnumret från `docs/debt.md` står i testnamnet.
- Vi mockar API:et genom `vi.mock('../api')` i komponenttester – och sedan M5 `vi.mock('@urql/vue')` för vyer som läser via GraphQL. Aldrig `fetch` direkt, aldrig nätverket.
- Täckning: inget procentkrav. Ett täckningskrav mäter rader som körts, inte beteende som verifierats – vi hade hellre tio tester som fångar riktiga buggar än 80 % täckning av `console.log`. Vi kör `vitest --coverage` en gång i månaden för att hitta helt otestade filer.
- Testfiler ligger bredvid koden och heter `<fil>.test.ts`. Testnamn på svenska, i hela meningar: `it('hoppar över mätpunkter utan höjd …')`.

## Vad vi medvetet inte testar
Vue Router och Pinia (de har egna tester), CSS och klassnamn, exakt DOM-struktur, `api.ts` isolerat.

## Alternativ vi jämförde
- **Vue Test Utils rakt av** (det röktestet använde): närmare komponenten (`wrapper.vm`), lätt att testa implementation av misstag. Testing Library tvingar oss att fråga som användaren – vi valde den.
- **Täckningskrav 80 %**: ger ett tal att peka på, men belönar meningslösa tester. Valdes bort, se regel ovan.
- **E2E redan nu med Playwright:** hade gett störst trygghet, men appen kör inte någonstans utom lokalt än. Skjuts till M6.

## Konsekvenser
Vi får skriva en label på varje formulärfält (annars hittar inte testet det) – det är en fördel, inte en kostnad. Komponenttester tar sekunder, inte millisekunder: håll dem få och riktade. Den dagen API:et mockas på ett annat sätt (MSW?) skrivs den här filen om.

## Integrationstesterna (M5)

`api/src/graphql/server.test.js`, **7 tester, ca 0,7 s i pipelinen och 2,4 s lokalt** (`Tests 7 passed (7)`):

| Test | Vad det skyddar |
|---|---|
| turlistan med användare kostar två databasfrågor, inte 51 | **regressionstestet för N+1** (skuld 6): `extensions.databasfragor` ska vara 2. Med loadern bortkopplad i `Tour.user`: `expected 51 to be 2` |
| turlistan med alla relationer kostar en fråga per relation | samma sak för `guide`, `photos` och `logs` (högst 5). Utan loadern blev det 54 |
| createTour utan token ger UNAUTHENTICATED och skriver ingenting | **inloggningskravet**, och att inget hamnar i databasen |
| createTour med token skapar turen åt den inloggade | att `user` kommer från token och inte från indata |
| en turs mätpunkter läses ur MongoDB och stämmer med Postgres | att migreringen och `Tour.logs` hänger ihop |
| guide(slug) hittar en guide, och en okänd slug är null | kontraktet: saknas betyder `null`, inte fel |
| ett fält som inte finns i schemat ger errors och ingen data | att schemat är kontraktet |

**Varför riktig databas och inte en mock?** En mockad `query` svarar vad vi säger åt den. Den hade aldrig sett att `Tour.user` gör 50 frågor i stället för en, att `where id = any($1)` returnerar raderna i en annan ordning, eller att loggarna i MongoDB inte stämmer med Postgres. Det är precis de felen de här testerna finns för.

Kräver `ssr.resolve.conditions: ['module', 'node']` i `api/vitest.config.js`. Utan den finns `graphql` i två kopior, och testet för inloggningskravet får `INTERNAL_SERVER_ERROR` i stället för `UNAUTHENTICATED` (provat).

## Kommandon
`npm test` (klientens tester, en gång, som i pipelinen) · `npm run test:watch --workspace=client` · `npm run test:api` (integrationstesterna, kräver `docker compose up -d postgres mongo`, `npm run seed` och `npm run migrate:logs`)
