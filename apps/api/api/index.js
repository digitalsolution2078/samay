// Vercel serverless function: all routes are rewritten here (see vercel.json). Built output from `tsup`.
export { default } from '../dist/vercel.js';
export const config = { maxDuration: 30 };
