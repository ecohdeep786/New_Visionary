import { globalLogoutEnabled } from './auth/firebase-product/session-policy';
import 'reflect-metadata';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { FirebaseProductModule } from './auth/firebase-product/firebase-product.module';
import { FirebaseProductService } from './auth/firebase-product/firebase-product.service';
import { WorkspaceRuntimeConnection } from './overview/workspace-runtime-connection';
import { configureProductionHttp } from './platform/production-http';
import { productPage } from './platform/product-page';
import { productionReadiness } from './platform/production-readiness';
import { ProductProjects } from './projects/product-projects';
import { productionRuntimeSettings, boundProductionHttp, installProductionShutdown } from './platform/production-runtime';
import { liveVoiceEnabled } from './voice/voice-intelligence';
import { VoiceSocket } from './voice/voice-socket';
import { DocumentCollabSocket } from './workspace-apps/document-collab.socket';
import { classroomLivePath, ClassroomLiveSocket } from './classroom/classroom-live.socket';
import { guideClipsEnabled } from './guide/guide-clip.contract';

export async function bootstrapProduct() {
  const app = await NestFactory.create(FirebaseProductModule, { bodyParser: false });
  const config = app.get(ConfigService);
  const marker = join(__dirname, '../../web-realm.sha256');
  const webRealm = existsSync(marker) ? readFileSync(marker, 'utf8').trim() : undefined;
  const runtime = productionRuntimeSettings(config, webRealm);
  const publicRoot = config.get('PUBLIC_ROOT') || '/app/public';
  const origin = config.get<string>('AUTH_PUBLIC_ORIGIN');
  configureProductionHttp(app, {
    publicRoot, origin, render: productPage(app, publicRoot, origin), trustedProxyHops: Number(config.get('AUTH_TRUST_PROXY_HOPS')), firebaseAuthDomain: config.get('FIREBASE_AUTH_DOMAIN'), releaseCommit: config.get('VISIONARY_RELEASE_COMMIT'), globalLogoutEnabled: globalLogoutEnabled(config.get('AUTH_GLOBAL_LOGOUT_ENABLED')),
    readiness: productionReadiness(config, app.get(WorkspaceRuntimeConnection), app.get(FirebaseProductService), app.get(ProductProjects)),
    microphone: liveVoiceEnabled(config),
    classroomLive: config.get('DATA_CLASSROOM_ENABLED') === 'true',
    clipMicrophone: guideClipsEnabled(config),
    requestTelemetry: config.get('PRODUCT_REQUEST_TELEMETRY_ENABLED') === 'true'
      ? event => console.log(JSON.stringify(event))
      : undefined,
  });
  const server = app.getHttpServer();
  const voice = app.get(VoiceSocket);
  const collab = app.get(DocumentCollabSocket);
  const classroom = app.get(ClassroomLiveSocket);
  voice.attach(server);
  collab.attach(server);
  classroom.attach(server);
  const upgradePaths = /^\/api\/workspaces\/[^/?#]+\/(?:voice\/sessions\/[^/?#]+|apps\/items\/[^/?#]+\/collab)$/;
  server.on('upgrade', (request: IncomingMessage, socket: Duplex) => {
    if (!upgradePaths.test(request.url ?? '') && !classroomLivePath.test(request.url ?? '')) socket.destroy();
  });
  boundProductionHttp(server);
  await app.listen(runtime.port, '0.0.0.0');
  installProductionShutdown(server, () => app.close(), () => { voice.stop(); collab.stop(); classroom.stop(); });
  return app;
}
if (require.main === module) bootstrapProduct().catch(() => { console.error('Product server could not start. Verify reviewed production configuration.'); process.exitCode = 1; });
