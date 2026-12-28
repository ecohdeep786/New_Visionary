// Preload only in isolated tests. Middleware-mode Vite can otherwise bind a
// WebSocket listener even with HMR disabled. This guard covers Node TCP and
// UDP listeners in this process, not child executables or external services.
import { Server } from 'node:net';
import { Socket } from 'node:dgram';

function rejectListener() {
  throw Error('This test must run without opening a local listener.');
}

Server.prototype.listen = rejectListener;
Socket.prototype.bind = rejectListener;
