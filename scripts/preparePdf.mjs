import { mkdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

// Render runs the Node build only. Keep the PDF engine isolated from system Python.
if (process.env.RENDER === 'true') {
  const env = resolve('.venv-pdf');
  const python = resolve(env, 'bin/python');
  execFileSync(process.env.PYTHON_BIN || 'python3', ['-m', 'venv', env], { stdio: 'inherit' });
  execFileSync(python, ['-m', 'pip', 'install', '--only-binary=:all:', 'PyMuPDF==1.26.5', 'tesserocr==2.12.0', 'Pillow==11.3.0'], { stdio: 'inherit' });
  const probe = JSON.parse(execFileSync(python, ['server/pymupdfService.py', 'probe'], { encoding: 'utf8' }));
  if (!probe.available) throw new Error('PyMuPDF probe failed during build');
  const data = resolve(env, 'tessdata');
  mkdirSync(data, {recursive:true});
  for (const [lang, sha] of Object.entries({
    ara:'e3206d3dc87fd50c24a0fb9f01838615911d25168f4e64415244b67d2bb3e729',
    eng:'7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2'
  })) {
    const file = resolve(data, lang + '.traineddata');
    execFileSync('curl', ['-fsSL','--retry','3','--max-time','60','-o',file,
      'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/87416418657359cb625c412a48b6e1d6d41c29bd/' + lang + '.traineddata']);
    if (createHash('sha256').update(readFileSync(file)).digest('hex') !== sha) throw Error('Invalid OCR data ' + lang);
  }
  execFileSync(python, ['-c', 'import sys,tesserocr,PIL; tesserocr.PyTessBaseAPI(path=sys.argv[1],lang="ara+eng").End()', data]);
  console.log('Arabic and English OCR ready');
  console.log('PyMuPDF ready', probe.pymupdfVersion);
}
