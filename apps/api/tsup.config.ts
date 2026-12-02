import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/worker.ts', 'src/vercel.ts', 'src/db/migrate.ts', 'src/db/seed.ts', 'src/db/bootstrap.ts'],
  format: ['esm'],
  target: 'node22',
  clean: true,
  splitting: false,
  // The shared engine ships as TypeScript source; bundle it into the server build.
  noExternal: [/^@samay\/core/],
});
