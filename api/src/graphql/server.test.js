import { describe, it, expect, afterAll } from 'vitest';
import { yoga } from './server.js';
import { pool } from '../db/client.js';
import { mongo } from '../db/mongo.js';
import { sign } from '../lib/auth.js';

// Integrationstester: fråga → schema → resolvers → loaders → Postgres och MongoDB, på riktigt.
// yoga är en fetch-handler, så vi anropar den direkt med samma request som klienten skickar.
// Ingen server, ingen port. Kräver seedad och migrerad databas (npm run seed, npm run migrate:logs).
const graphql = async (query, { variables, token } = {}) => {
  const res = await yoga.fetch('http://utpost/graphql', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ query, variables }),
  });
  return { status: res.status, ...(await res.json()) };
};

afterAll(async () => {
  await pool.end();
  await mongo.close();
});

describe('N+1 (skuld 6)', () => {
  it('turlistan med användare kostar två databasfrågor, inte 51', async () => {
    const { data, errors, extensions } = await graphql(/* GraphQL */ `
      query Turer {
        tours {
          id
          user {
            displayName
          }
        }
      }
    `);
    expect(errors).toBeUndefined();
    expect(data.tours).toHaveLength(50);
    for (const tour of data.tours) expect(tour.user.displayName).toEqual(expect.any(String));
    // Regressionstestet: tas loadern bort ur Tour.user blir siffran 1 + 50 = 51.
    expect(extensions.databasfragor).toBe(2);
  });

  it('turlistan med alla relationer kostar en fråga per relation', async () => {
    const { errors, extensions } = await graphql(/* GraphQL */ `
      query TurerFullt {
        tours {
          id
          user {
            displayName
          }
          guide {
            title
          }
          photos {
            filename
          }
          logs {
            elevationM
          }
        }
      }
    `);
    expect(errors).toBeUndefined();
    // turerna + user + guide + photos (Postgres) + logs (MongoDB)
    expect(extensions.databasfragor).toBeLessThanOrEqual(5);
  });
});

describe('inloggningskravet', () => {
  const createTour = /* GraphQL */ `
    mutation SkapaTur($input: CreateTourInput!) {
      createTour(input: $input) {
        id
        title
        user {
          id
        }
      }
    }
  `;
  const input = { title: 'Integrationstest-tur', startedAt: '2026-10-23T08:00:00Z', distanceM: 1234 };

  it('createTour utan token ger UNAUTHENTICATED och skriver ingenting', async () => {
    const before = (await pool.query('select count(*)::int as n from tours')).rows[0].n;
    const { data, errors } = await graphql(createTour, { variables: { input } });
    expect(data).toBeNull();
    expect(errors[0].extensions.code).toBe('UNAUTHENTICATED');
    const after = (await pool.query('select count(*)::int as n from tours')).rows[0].n;
    expect(after).toBe(before);
  });

  it('createTour med token skapar turen åt den inloggade', async () => {
    const user = (await pool.query('select id, email, role from users order by id limit 1')).rows[0];
    const { data, errors } = await graphql(createTour, { variables: { input }, token: sign(user) });
    expect(errors).toBeUndefined();
    expect(data.createTour.title).toBe(input.title);
    expect(data.createTour.user.id).toBe(String(user.id));
    // Städa efter oss, så att nästa körning ser samma databas.
    await pool.query('delete from tours where id = $1', [data.createTour.id]);
  });
});

describe('data från rätt databas', () => {
  it('en turs mätpunkter läses ur MongoDB och stämmer med Postgres', async () => {
    const { tour_id: id, n } = (
      await pool.query(
        'select tour_id, count(*)::int as n from tour_logs group by tour_id order by tour_id limit 1',
      )
    ).rows[0];
    const { data, errors } = await graphql(
      /* GraphQL */ `
        query Tur($id: ID!) {
          tour(id: $id) {
            id
            logs {
              recordedAt
              lat
              lon
            }
          }
        }
      `,
      { variables: { id: String(id) } },
    );
    expect(errors).toBeUndefined();
    expect(data.tour.logs).toHaveLength(n);
  });

  it('guide(slug) hittar en guide, och en okänd slug är null, inte ett fel', async () => {
    const { slug, title } = (await pool.query('select slug, title from guides order by id limit 1')).rows[0];
    const query = /* GraphQL */ `
      query Guide($slug: String!) {
        guide(slug: $slug) {
          title
        }
      }
    `;
    const found = await graphql(query, { variables: { slug } });
    expect(found.errors).toBeUndefined();
    expect(found.data.guide.title).toBe(title);

    const missing = await graphql(query, { variables: { slug: 'finns-inte' } });
    expect(missing.errors).toBeUndefined();
    expect(missing.data.guide).toBeNull();
  });

  it('ett fält som inte finns i schemat ger errors och ingen data', async () => {
    const { data, errors } = await graphql('{ guides { titel } }');
    expect(data).toBeUndefined();
    expect(errors[0].message).toMatch(/Cannot query field "titel"/);
  });
});
