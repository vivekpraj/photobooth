import fs from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const norm = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p);
const realOrResolve = (p: string) => {
  const resolved = path.resolve(p);
  try {
    return fs.existsSync(resolved) ? fs.realpathSync.native(resolved) : resolved;
  } catch {
    return resolved;
  }
};

const repoRoot = realOrResolve(path.resolve(__dirname, '../..'));
const e2eRoot = realOrResolve(__dirname);
const frontendDir = path.resolve(repoRoot, 'frontend');
const frontendNodeModules = path.join(frontendDir, 'node_modules');
const frontendPackageAnchor = path.join(frontendDir, 'package.json');

const FRONTEND_EXTENSIONS = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mts',
  '.mjs',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
];

function resolveExistingFrontendFile(aliasTarget: string): string | null {
  const relPath = aliasTarget.slice(2).split('?')[0];
  const basePath = path.resolve(frontendDir, relPath);
  for (const ext of FRONTEND_EXTENSIONS) {
    const candidate = `${basePath}${ext}`;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function loadFrontendDependency<T = unknown>(specifier: string): T {
  if (!fs.existsSync(frontendNodeModules)) {
    throw new Error(
      `Missing frontend dependencies at "${frontendNodeModules}". ` +
        `Run "npm install" inside "${frontendDir}" after M2 scaffolds frontend/ before running Vitest E2E tests.`,
    );
  }
  const req = createRequire(import.meta.url);
  let resolvedPath: string;
  try {
    resolvedPath = req.resolve(specifier, { paths: [frontendDir] });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Unable to resolve "${specifier}" from "${frontendDir}". Ensure M2 frontend dependencies are installed. (${reason})`,
    );
  }
  return import(pathToFileURL(resolvedPath).href) as Promise<T> as unknown as T;
}

const VIRTUAL_MISSING_PREFIX = '\0missing-frontend:';

function dualBoothE2EPlugin() {
  return {
    name: 'dualbooth-e2e-resolver',
    enforce: 'pre' as const,
    async resolveId(
      this: {
        resolve: (
          source: string,
          importer?: string,
          options?: { skipSelf?: boolean },
        ) => Promise<{ id: string } | null>;
      },
      source: string,
      importer?: string,
    ) {
      if (source.startsWith('@/')) {
        const existing = resolveExistingFrontendFile(source);
        if (existing) {
          return existing;
        }
        return `${VIRTUAL_MISSING_PREFIX}${source}`;
      }

      if (
        importer &&
        !source.startsWith('.') &&
        !source.startsWith('/') &&
        !source.startsWith('\0') &&
        !source.startsWith('node:') &&
        !builtinModules.includes(source) &&
        !builtinModules.includes(source.replace(/^node:/, '')) &&
        !source.startsWith('vitest') &&
        source !== 'vite' &&
        source !== '@vitest/expect'
      ) {
        const rawImporter = importer.split('?')[0];
        const cleanImporter = realOrResolve(
          rawImporter.startsWith('file://') ? fileURLToPath(rawImporter) : rawImporter,
        );
        const rel = path.relative(norm(e2eRoot), norm(cleanImporter));
        const inE2ERoot = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
        if (inE2ERoot && fs.existsSync(frontendPackageAnchor)) {
          const resolved = await this.resolve(source, frontendPackageAnchor, { skipSelf: true });
          if (resolved) {
            return resolved;
          }
        }
      }

      return null;
    },
    load(id: string) {
      if (id.startsWith(VIRTUAL_MISSING_PREFIX)) {
        const missingTarget = id.slice(VIRTUAL_MISSING_PREFIX.length);
        return `throw new Error(${JSON.stringify(
          `Missing frontend module: ${missingTarget} (expected under ${frontendDir})`,
        )});`;
      }
      return null;
    },
  };
}

export default async function createE2EVitestConfig() {
  const vitestConfigMod = await (loadFrontendDependency('vitest/config') as Promise<{
    defineConfig: (cfg: Record<string, unknown>) => Record<string, unknown>;
  }>);
  const reactPluginMod = await (loadFrontendDependency('@vitejs/plugin-react') as Promise<{
    default: () => unknown;
  }>);

  const defineConfig = vitestConfigMod.defineConfig;
  const reactPlugin = reactPluginMod.default;

  return defineConfig({
    plugins: [dualBoothE2EPlugin(), reactPlugin()],
    resolve: {
      alias: {
        '@': frontendDir,
      },
    },
    server: {
      fs: {
        allow: [repoRoot],
      },
    },
    test: {
      name: 'dualbooth-e2e-frontend',
      environment: 'jsdom',
      globals: false,
      root: e2eRoot,
      include: ['frontend/**/*.test.{ts,tsx}'],
      setupFiles: [path.join(e2eRoot, 'frontend', 'helpers', 'e2eMocks.ts')],
      clearMocks: false,
      restoreMocks: false,
    },
  });
}
