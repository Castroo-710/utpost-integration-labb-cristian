import { defineConfig } from 'vitest/config';

// Integrationstester mot GraphQL-API:et. Körs i Node mot riktiga databaser:
// lokalt compose-databaserna (seedade och migrerade), i pipelinen jobbet Integrations services.
export default defineConfig({
  // graphql-paketet har en utvecklingsutgåva (exports-villkoret "development"). Utan den här raden
  // väljer Vitest den för våra filer men inte för graphql-yoga. Då finns GraphQLError i två kopior,
  // yoga känner inte igen vårt fel och svarar INTERNAL_SERVER_ERROR i stället för UNAUTHENTICATED.
  ssr: { resolve: { conditions: ['module', 'node'] } },
  test: {
    environment: 'node',
    include: ['src/**/*.test.js'],
    // Alla testfiler delar samma databas, så de körs efter varandra.
    fileParallelism: false,
    testTimeout: 10000,
  },
});
