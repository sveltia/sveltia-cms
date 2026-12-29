#!/usr/bin/env node

/* eslint-disable no-console */

/**
 * Audit the built npm package the way a site installs it.
 *
 * `pnpm audit` checks the dependencies as resolved in this repository, with the lockfile and the
 * `overrides` in `pnpm-workspace.yaml`. Neither is published, so a site can end up with a
 * vulnerable package that the repository has replaced. This script packs the `package` folder and
 * resolves it with npm in an empty folder outside the repository, then audits the result.
 *
 * Usage: node scripts/audit-package.js [folder]. Run `pnpm build` first. The folder defaults to
 * `package`.
 */

import { execFile } from 'child_process';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { promisify } from 'util';

const run = promisify(execFile);
const packageDir = resolve(process.argv[2] ?? 'package');
const workDir = await mkdtemp(join(tmpdir(), 'audit-package-'));

/**
 * Run npm in the temporary folder.
 * @param {string[]} args Arguments.
 * @returns {Promise<string>} Standard output.
 */
const npm = async (args) =>
  (await run('npm', args, { cwd: workDir, maxBuffer: 64 * 1024 * 1024 })).stdout;

/**
 * Audit the resolved dependencies. `npm audit` exits with an error both when it finds a
 * vulnerability and when the registry can’t be reached, so go by the report instead.
 * @returns {Promise<Record<string, any>>} Report.
 */
const audit = async () => {
  try {
    return JSON.parse(await npm(['audit', '--json']));
  } catch (/** @type {any} */ ex) {
    if (!ex.stdout) {
      throw ex;
    }

    return JSON.parse(ex.stdout);
  }
};

try {
  const [{ filename }] = Object.values(
    JSON.parse(await npm(['pack', packageDir, '--json', '--ignore-scripts'])),
  );

  await writeFile(join(workDir, 'package.json'), '{ "private": true }\n');
  // The lockfile is all the audit needs
  await npm(['install', `./${filename}`, '--package-lock-only', '--ignore-scripts', '--no-audit']);

  const { metadata, vulnerabilities, ...error } = await audit();

  if (!metadata) {
    // Don’t fail over an outage of the registry, like `check:audit`
    console.warn('The registry didn’t return an audit report:', error);
  } else if (metadata.vulnerabilities.total) {
    Object.values(vulnerabilities).forEach(({ name, severity, via }) => {
      console.error(`${name} (${severity})`);
      via.forEach((/** @type {any} */ cause) => {
        console.error(
          typeof cause === 'string' ? `  via ${cause}` : `  ${cause.title}: ${cause.url}`,
        );
      });
    });
    console.error(
      `\n${metadata.vulnerabilities.total} vulnerable packages are installed with the npm package.`,
      'An override in this repository doesn’t reach them: bundle, replace or update the dependency.',
    );
    process.exitCode = 1;
  } else {
    console.log(
      `No known vulnerabilities found in the ${metadata.dependencies.total} packages npm resolved.`,
    );
  }
} finally {
  await rm(workDir, { recursive: true, force: true });
}
