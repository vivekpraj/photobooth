import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const FRONTEND_DIR = path.join(REPO_ROOT, 'frontend');

interface PackageJsonShape {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

function readFrontendPackageJson(): PackageJsonShape {
  const pkgPath = path.join(FRONTEND_DIR, 'package.json');
  expect(fs.existsSync(pkgPath), `Expected ${pkgPath} to exist`).toBe(true);
  const raw = fs.readFileSync(pkgPath, 'utf8');
  return JSON.parse(raw) as PackageJsonShape;
}

describe('Tier 1 — F5: Frontend Scaffold & Minimal Dependencies', () => {
  it('frontend/package.json exists and declares required Phase 1 runtime dependencies', () => {
    const pkg = readFrontendPackageJson();
    const deps = pkg.dependencies ?? {};

    expect(deps.next).toBeTruthy();
    expect(deps.react).toBeTruthy();
    expect(deps['react-dom']).toBeTruthy();
    expect(deps['lucide-react']).toBeTruthy();
    expect(deps['framer-motion']).toBeTruthy();
    // framer-motion must target major version 12 for React 19 compatibility
    expect(deps['framer-motion']).toMatch(/(^|\^|~|>=?\s*)12(\.|$)/);
  });

  it('frontend/package.json includes required TypeScript, Tailwind, Vitest devDependencies and scripts', () => {
    const pkg = readFrontendPackageJson();
    const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
    const devDeps = pkg.devDependencies ?? {};
    const scripts = pkg.scripts ?? {};

    expect(allDeps.typescript).toBeTruthy();
    expect(allDeps.tailwindcss || allDeps['@tailwindcss/postcss']).toBeTruthy();
    expect(devDeps.vitest).toBeTruthy();
    expect(devDeps['@vitejs/plugin-react']).toBeTruthy();
    expect(devDeps.jsdom).toBeTruthy();

    expect(scripts.dev).toBeTruthy();
    expect(scripts.build).toBeTruthy();
    expect(scripts.start).toBeTruthy();
    expect(scripts.test).toContain('vitest');
  });

  it('vitest.config.ts, tsconfig.json, and next.config.ts exist and configure jsdom, react plugin, and @/* alias', () => {
    const vitestCfgPath = path.join(FRONTEND_DIR, 'vitest.config.ts');
    const tsconfigPath = path.join(FRONTEND_DIR, 'tsconfig.json');
    const nextCfgTs = path.join(FRONTEND_DIR, 'next.config.ts');
    const nextCfgMjs = path.join(FRONTEND_DIR, 'next.config.mjs');

    expect(fs.existsSync(vitestCfgPath), 'vitest.config.ts must exist').toBe(true);
    expect(fs.existsSync(tsconfigPath), 'tsconfig.json must exist').toBe(true);
    expect(
      fs.existsSync(nextCfgTs) || fs.existsSync(nextCfgMjs),
      'next.config.ts (or .mjs) must exist',
    ).toBe(true);

    const vitestRaw = fs.readFileSync(vitestCfgPath, 'utf8');
    expect(vitestRaw).toContain('jsdom');
    expect(vitestRaw).toContain('plugin-react');

    const tsconfig = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as {
      compilerOptions?: { strict?: boolean; paths?: Record<string, string[]> };
    };
    expect(tsconfig.compilerOptions?.strict).toBe(true);
    expect(tsconfig.compilerOptions?.paths?.['@/*']).toBeTruthy();
  });

  it('all PRD §5.4 App Router pages, layout, and globals.css exist at exact paths', () => {
    const requiredRoutes = [
      'app/layout.tsx',
      'app/globals.css',
      'app/page.tsx',
      'app/create/page.tsx',
      'app/join/[roomId]/page.tsx',
      'app/booth/[roomId]/page.tsx',
    ];
    for (const rel of requiredRoutes) {
      const fullPath = path.join(FRONTEND_DIR, rel);
      expect(fs.existsSync(fullPath), `Missing App Router file: ${fullPath}`).toBe(true);
    }
  });

  it('all 6 components, 4 hooks, 6 core libs, and 5 unit test files exist per PROJECT.md layout', () => {
    const requiredFiles = [
      'components/CameraPreview.tsx',
      'components/DualCameraGrid.tsx',
      'components/CaptureButton.tsx',
      'components/Countdown.tsx',
      'components/PhotoStrip.tsx',
      'components/ThemeSelector.tsx',
      'hooks/useCamera.ts',
      'hooks/useWebRTC.ts',
      'hooks/useRoom.ts',
      'hooks/useCapture.ts',
      'lib/websocket.ts',
      'lib/captureSync.ts',
      'lib/chunkTransfer.ts',
      'lib/webview.ts',
      'lib/designConfig.ts',
      'lib/imageComposer.ts',
      'tests/captureSync.test.ts',
      'tests/designConfig.test.ts',
      'tests/chunkTransfer.test.ts',
      'tests/webview.test.ts',
      'tests/imageComposer.test.ts',
    ];
    for (const rel of requiredFiles) {
      const fullPath = path.join(FRONTEND_DIR, rel);
      expect(fs.existsSync(fullPath), `Missing frontend file: ${fullPath}`).toBe(true);
    }
  });
});
