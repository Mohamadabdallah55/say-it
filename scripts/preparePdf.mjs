import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

// Render runs the Node build only. Keep the PDF engine isolated from system Python.
if (process.env.RENDER === 'true') {
  const env = resolve('.venv-pdf');
  const python = resolve(env, 'bin/python');
  execFileSync(process.env.PYTHON_BIN || 'python3', ['-m', 'venv', env], { stdio: 'inherit' });
  execFileSync(python, ['-m', 'pip', 'install', '--only-binary=:all:', 'PyMuPDF==1.26.5'], { stdio: 'inherit' });
  const probe = JSON.parse(execFileSync(python, ['server/pymupdfService.py', 'probe'], { encoding: 'utf8' }));
  if (!probe.available) throw new Error('PyMuPDF probe failed during build');
  console.log('PyMuPDF ready', probe.pymupdfVersion);
}
