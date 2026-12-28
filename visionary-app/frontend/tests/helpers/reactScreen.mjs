import { fileURLToPath } from 'node:url';
import { Children, act } from 'react';
import { createRoot } from 'react-dom/client';
import { createServer } from 'vite';

export function screenServer(fixtures) {
  return createServer({
    configFile: false, root: fileURLToPath(new URL('../../', import.meta.url)), appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
    resolve: { alias: { '@': fileURLToPath(new URL('../../src', import.meta.url)) } },
    esbuild: { jsx: 'automatic' },
    ssr: { external: ['lucide-react', 'react-router-dom', '@tanstack/react-query'], resolve: { externalConditions: ['node', 'module-sync'] } },
    plugins: [{ name: 'screen-fixtures', enforce: 'pre', load(id) {
      const path = Object.keys(fixtures).find(key => id.endsWith('/src/' + key));
      return path && fixtures[path];
    } }],
  });
}

// A component that returns null can run its real effects and state transitions
// without a browser. Render captured child elements separately with React SSR.
export function screenRoot(t) {
  globalThis.window = Object.assign(new EventTarget(), { HTMLIFrameElement: class {} });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(Object.assign(new EventTarget(), { nodeType: 1, tagName: 'DIV', ownerDocument: new EventTarget() }));
  t.after(async () => {
    await act(async () => root.unmount());
    delete globalThis.window;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
  });
  return root;
}

export function findElement(children, predicate) {
  for (const child of Children.toArray(children)) {
    if (predicate(child)) return child;
    const match = findElement(child.props?.children, predicate);
    if (match) return match;
  }
}
