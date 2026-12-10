import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import fs from 'node:fs';
import path from 'node:path';
import { AppModule } from '../src/app.module.js';
import { configureNightWatchApp } from '../src/nightwatch/configure-app.js';

interface Delivery {
  wave: string;
  block?: number;
  event: Record<string, any>;
  status: number;
  body: Record<string, any>;
}

interface NightFile {
  night: string;
  waves: Array<{ kind: string; order: number[] }>;
  deliveries: Delivery[];
}

function assertMatchesExpected(
  actualStatus: number,
  actualBody: Record<string, any>,
  expected: Delivery,
): void {
  if (actualStatus !== expected.status) {
    throw new Error(
      `seq ${expected.event.seq} (${expected.event.type}) expected ${expected.status}, got ${actualStatus}: ${JSON.stringify(actualBody)}`,
    );
  }
  expect(actualStatus).toBe(expected.status);
  expect(actualBody.decision).toBe(expected.body.decision);
  expect(actualBody.reason_codes).toEqual(expected.body.reason_codes);
  expect(actualBody.matched_rules).toEqual(expected.body.matched_rules);
  expect(actualBody.actions).toEqual(expected.body.actions);

  if (expected.body.balance_after !== undefined) {
    expect(actualBody.balance_after).toBe(expected.body.balance_after);
    expect(typeof actualBody.explanation).toBe('string');
    expect(actualBody.explanation.length).toBeGreaterThan(0);
  }
  if (expected.body.facts !== undefined) {
    expect(actualBody.facts).toEqual(expected.body.facts);
  }
}

describe('Night Watch — Night 0 Verification', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication({ bodyParser: false });
    configureNightWatchApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health returns 200 {"status":"ok"}', async () => {
    const res = await request(app.getHttpServer()).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it(
    'replays Night_Watch_Night_0.json with OOO wave [4, 3] concurrently and matches all fields',
    async () => {
      const nightPath = path.resolve(process.cwd(), 'Night_Watch_Night_0.json');
      const nightData = JSON.parse(
        fs.readFileSync(nightPath, 'utf8'),
      ) as NightFile;

      const deliveries = nightData.deliveries;
      let idx = 0;

      while (idx < deliveries.length) {
        const d = deliveries[idx];
        if (d.wave === 'ooo' && d.block !== undefined) {
          const blockId = d.block;
          const blockDeliveries: Delivery[] = [];
          while (
            idx < deliveries.length &&
            deliveries[idx].wave === 'ooo' &&
            deliveries[idx].block === blockId
          ) {
            blockDeliveries.push(deliveries[idx]);
            idx += 1;
          }

          const order = nightData.waves[blockId]?.order ?? [];
          const bySeq = new Map(blockDeliveries.map((item) => [item.event.seq, item]));
          const orderedDeliveries =
            order.length === blockDeliveries.length
              ? order.map((seq) => bySeq.get(seq)!)
              : blockDeliveries;

          const pendingRequests: Array<
            Promise<{ delivery: Delivery; res: request.Response }>
          > = [];

          for (let i = 0; i < orderedDeliveries.length; i++) {
            const item = orderedDeliveries[i];
            if (i > 0) {
              await new Promise((r) => setTimeout(r, 50));
            }
            const p = request(app.getHttpServer())
              .post('/decide')
              .set('Content-Type', 'application/json')
              .send(JSON.stringify(item.event))
              .then((res) => ({ delivery: item, res }));
            pendingRequests.push(p);
          }

          const results = await Promise.all(pendingRequests);
          for (const { delivery, res } of results) {
            assertMatchesExpected(res.status, res.body, delivery);
          }
        } else {
          const res = await request(app.getHttpServer())
            .post('/decide')
            .set('Content-Type', 'application/json')
            .send(JSON.stringify(d.event));
          assertMatchesExpected(res.status, res.body, d);
          idx += 1;
        }
      }
    },
    25_000,
  );
});
