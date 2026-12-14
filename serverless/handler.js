// Vercel serverless entry: the same Nest app as src/main.ts, created once per instance and
// served through its Express adapter instead of listening on a port. `pnpm build:vercel` bundles
// it into one ES module, because Vercel's loader cannot require() the ESM-only Nest 12 packages
// from CommonJS dependencies such as @nestjs/throttler.
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../dist/app.module.js';
import { configureApp } from '../dist/app.setup.js';

let server;

const bootstrap = async () => {
  const app = await NestFactory.create(AppModule, { logger: new ConsoleLogger({ json: true }) });
  configureApp(app);
  await app.init();
  return app.getHttpAdapter().getInstance();
};

export default async function handler(req, res) {
  server ??= bootstrap().catch((error) => {
    server = undefined;
    throw error;
  });
  const app = await server;
  return app(req, res);
}
