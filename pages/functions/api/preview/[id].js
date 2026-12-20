export function onRequest({ request, env }) {
  return env.RESOLVER.fetch(request);
}
