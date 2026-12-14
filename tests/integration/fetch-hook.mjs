// This module is imported explicitly ONLY by the isolated QA launcher.
// Production code has no alternate Razorpay URL or test transport switch.
const target = process.env.ELAM_QA_FIXTURE_ORIGIN;
if (!target || !/^http:\/\/127\.0\.0\.1:\d+$/.test(target)) throw Error('A loopback QA fixture is required');
const original = globalThis.fetch;
globalThis.fetch = function fixtureFetch(input, init) {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin === 'https://api.razorpay.com') {
    const mapped = target + '/razorpay' + url.pathname + url.search;
    return original(input instanceof Request ? new Request(mapped, input) : mapped, init);
  }
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) throw Error('External network blocked by isolated QA fixture');
  return original(input, init);
};
