import app from '../../src/worker/index';
import type { Env } from '../../src/worker/env';

export const onRequest: PagesFunction<Env> = (context) => {
  return app.fetch(context.request, context.env, {
    waitUntil: context.waitUntil.bind(context),
    passThroughOnException: context.passThroughOnException.bind(context),
    props: {},
  });
};
