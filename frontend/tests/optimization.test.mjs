import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { ROUTE_ACCESS_BY_PATH } from '../src/config/navigation.js';
import { hasModuleAccess } from '../src/utils/roles.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(frontendRoot, '..');

describe('CampusConnect Subexpression Elimination (CSE) & Dead Code Elimination (DCE) Suite', () => {
  it('enforces Common Subexpression Elimination on shared navigation & RBAC helpers', () => {
    const appSrc = fs.readFileSync(path.join(frontendRoot, 'src', 'App.jsx'), 'utf8');
    const layoutSrc = fs.readFileSync(path.join(frontendRoot, 'src', 'components', 'AppLayout.jsx'), 'utf8');
    const backendAuthSrc = fs.readFileSync(path.join(repoRoot, 'backend', 'src', 'middleware', 'auth.js'), 'utf8');

    // Frontend: App.jsx & AppLayout.jsx share single ROUTE_ACCESS_BY_PATH / NAV_ITEMS module (no duplicate ACL array)
    assert.match(appSrc, /ROUTE_ACCESS_BY_PATH/);
    assert.doesNotMatch(layoutSrc, /const NAV_ITEMS\s*=/, 'AppLayout must import shared NAV_ITEMS instead of duplicating ACL table');

    // Hostel Officer has access to /reports across the unified navigation ACL rule
    const hostelOfficer = { role: 'Staff', staff_designation: 'Student Welfare Officer (Hostel)' };
    assert.equal(hasModuleAccess(hostelOfficer, ROUTE_ACCESS_BY_PATH.reports), true);

    // Scoped Dean – Research accesses /dean-portal via DB permission, blocked from /fees and /hostel
    const deanResearch = {
      role: 'Faculty',
      staff_designation: 'Dean – Research & Innovation',
      dean_scope: 'research',
      permissions: ['deans.research', 'research.manage'],
    };
    assert.equal(hasModuleAccess(deanResearch, ROUTE_ACCESS_BY_PATH['dean-portal']), true);
    assert.equal(hasModuleAccess(deanResearch, ROUTE_ACCESS_BY_PATH.fees), false);
    assert.equal(hasModuleAccess(deanResearch, ROUTE_ACCESS_BY_PATH.hostel), false);

    // Backend auth.js: shared CSE helpers getEffectiveDesignation / matchesStaffPattern reused across role guards
    const getDesigCalls = (backendAuthSrc.match(/getEffectiveDesignation\(/g) || []).length;
    const matchCalls = (backendAuthSrc.match(/matchesStaffPattern\(/g) || []).length;
    assert.ok(getDesigCalls >= 5, `Expected shared getEffectiveDesignation helper reuse, got ${getDesigCalls}`);
    assert.ok(matchCalls >= 8, `Expected shared matchesStaffPattern helper reuse, got ${matchCalls}`);
  });

  it('performs Dead Code Elimination (DCE) & CSE via esbuild optimizer (strips unreachable branches & unused exports)', async () => {
    // Test 1: Verify bundler eliminates unreachable code, if(false) branches, and unused module exports while preserving live CSE math
    const syntheticModule = `
      export const liveCalc = (base, allowance, bonus) => {
        const gross = base + allowance + bonus;
        const tax = gross * 0.1;
        return gross - tax;
      };
      export function unusedDeadHelper() {
        return '__CCMS_UNUSED_EXPORT_MARKER__';
      }
      export function deadBranchProbe(x) {
        if (false) {
          return '__CCMS_DEAD_IF_FALSE_MARKER__';
        }
        return x * 2;
        console.log('__CCMS_UNREACHABLE_AFTER_RETURN_MARKER__');
      }
    `;

    const entryPoint = `
      import { liveCalc, deadBranchProbe } from 'virtual-ccms';
      globalThis.__OUT__ = liveCalc(50000, 10000, 2000) + deadBranchProbe(5);
    `;

    const result = await esbuild.build({
      stdin: {
        contents: entryPoint,
        resolveDir: frontendRoot,
        loader: 'js',
      },
      plugins: [
        {
          name: 'virtual-ccms-dce',
          setup(build) {
            build.onResolve({ filter: /^virtual-ccms$/ }, () => ({ path: 'virtual-ccms', namespace: 'dce' }));
            build.onLoad({ filter: /.*/, namespace: 'dce' }, () => ({ contents: syntheticModule, loader: 'js' }));
          },
        },
      ],
      bundle: true,
      minify: true,
      treeShaking: true,
      write: false,
    });

    const compiledCode = result.outputFiles[0].text;
    assert.equal(compiledCode.includes('__CCMS_UNUSED_EXPORT_MARKER__'), false, 'Unused export must be tree-shaken (DCE)');
    assert.equal(compiledCode.includes('__CCMS_DEAD_IF_FALSE_MARKER__'), false, 'if(false) branch must be eliminated (DCE)');
    assert.equal(compiledCode.includes('__CCMS_UNREACHABLE_AFTER_RETURN_MARKER__'), false, 'Unreachable post-return code must be eliminated (DCE)');
    assert.ok(compiledCode.includes('globalThis.__OUT__'), 'Live code must be preserved');
  });

  it('verifies production dist build strips DEV-only demo credentials & unused modules', (t) => {
    const assetsDir = path.join(frontendRoot, 'dist', 'assets');
    if (!fs.existsSync(assetsDir)) {
      t.skip('dist/assets not built yet');
      return;
    }
    const jsAssets = fs.readdirSync(assetsDir).filter((f) => f.endsWith('.js'));
    assert.ok(jsAssets.length > 0, 'Expected compiled JS chunks in dist/assets');
    for (const file of jsAssets) {
      const content = fs.readFileSync(path.join(assetsDir, file), 'utf8');
      assert.equal(content.includes('Quick Demo Credentials (Local Dev)'), false, `DEV-only credential panel leaked into ${file}`);
      assert.equal(content.includes('accounts.staff@campusconnect.edu'), false, `Demo email leaked into production chunk ${file}`);
    }
  });
});
