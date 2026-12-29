import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../../../..');
const FRONTEND_DIR = path.join(REPO_ROOT, 'frontend');

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.next') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

describe('Tier 2 — F5: Frontend Scaffold Boundaries & Phase-2 Exclusions', () => {
  it('frontend/package.json excludes all disallowed dependencies (playwright, zustand, socket.io, canvas, @testing-library/react, etc.)', () => {
    const pkgPath = path.join(FRONTEND_DIR, 'package.json');
    expect(fs.existsSync(pkgPath), `Expected ${pkgPath} to exist`).toBe(true);
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };

    const disallowed = [
      'playwright',
      '@playwright/test',
      'zustand',
      'socket.io',
      'socket.io-client',
      'simple-peer',
      'html2canvas',
      'ffmpeg.wasm',
      '@ffmpeg/ffmpeg',
      'mediapipe',
      '@mediapipe/selfie_segmentation',
      'selenium-webdriver',
      'cypress',
      '@testing-library/react',
      'canvas',
      'vite-tsconfig-paths',
    ];

    for (const pkgName of disallowed) {
      expect(allDeps[pkgName], `Disallowed package found in package.json: ${pkgName}`).toBeUndefined();
    }
  });

  it('frontend/ source tree contains zero Phase-2 feature routes, components, or modules', () => {
    expect(fs.existsSync(FRONTEND_DIR), 'Expected frontend/ directory to exist').toBe(true);
    const sourceFiles = walkFiles(FRONTEND_DIR).filter((f) => /\.(ts|tsx|js|jsx|mjs)$/.test(f));
    expect(sourceFiles.length).toBeGreaterThan(0);

    const forbiddenPathPatterns = [
      /bojeong/i,
      /blind[-_]?reveal/i,
      /reveal[-_]?cam/i,
      /director[-_]?mode/i,
      /split[-_]?mail/i,
      /ffmpeg/i,
      /mediapipe/i,
      /squad/i,
    ];

    for (const filePath of sourceFiles) {
      const rel = path.relative(FRONTEND_DIR, filePath);
      for (const pat of forbiddenPathPatterns) {
        expect(pat.test(rel), `Phase-2 module path forbidden in MVP: ${rel}`).toBe(false);
      }
      if (!rel.startsWith('tests' + path.sep)) {
        const content = fs.readFileSync(filePath, 'utf8');
        expect(content).not.toMatch(/@ffmpeg\/ffmpeg|ffmpeg\.wasm|@mediapipe/i);
      }
    }
  });

  it('no frontend source file requests audio: true in getUserMedia', () => {
    expect(fs.existsSync(FRONTEND_DIR), 'Expected frontend/ directory to exist').toBe(true);
    const sourceFiles = walkFiles(FRONTEND_DIR).filter(
      (f) => /\.(ts|tsx|js|jsx)$/.test(f) && !f.includes(`${path.sep}tests${path.sep}`),
    );
    expect(sourceFiles.length).toBeGreaterThan(0);

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(
        /audio\s*:\s*true/.test(content),
        `Found forbidden audio: true in ${path.relative(FRONTEND_DIR, filePath)}`,
      ).toBe(false);
    }
  });

  it('no .agents/teamwork/ metadata directories or AGENTS.md/GEMINI.md files exist inside d:\\Photobooth', () => {
    expect(fs.existsSync(path.join(REPO_ROOT, '.agents'))).toBe(false);
    expect(fs.existsSync(path.join(FRONTEND_DIR, '.agents'))).toBe(false);
    expect(fs.existsSync(path.join(REPO_ROOT, 'AGENTS.md'))).toBe(false);
    expect(fs.existsSync(path.join(REPO_ROOT, 'GEMINI.md'))).toBe(false);
    expect(fs.existsSync(path.join(FRONTEND_DIR, 'AGENTS.md'))).toBe(false);
    expect(fs.existsSync(path.join(FRONTEND_DIR, 'GEMINI.md'))).toBe(false);
  });

  it('frontend config and source files contain no hardcoded TURN_SECRET or private server secrets', () => {
    expect(fs.existsSync(FRONTEND_DIR), 'Expected frontend/ directory to exist').toBe(true);
    const sourceFiles = walkFiles(FRONTEND_DIR).filter((f) => /\.(ts|tsx|js|jsx|mjs|json)$/.test(f));
    expect(sourceFiles.length).toBeGreaterThan(0);

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      expect(
        /NEXT_PUBLIC_TURN_SECRET/.test(content),
        `TURN secret must never be exposed via NEXT_PUBLIC_ in ${path.relative(FRONTEND_DIR, filePath)}`,
      ).toBe(false);
    }
  });
});
