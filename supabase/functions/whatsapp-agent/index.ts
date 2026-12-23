import { createHandler } from './handler.mjs';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

Deno.serve(createHandler({
  env: (name: string) => Deno.env.get(name),
  waitUntil: (promise: Promise<unknown>) => EdgeRuntime.waitUntil(promise)
}));
