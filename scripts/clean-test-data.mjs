import fs from 'node:fs';

fs.rmSync('data/e2e-state.json', { force: true });
