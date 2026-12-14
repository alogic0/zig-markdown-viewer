// Run the assertions in a separate Chrome tab. Each awaited operation returns
// one command to the fixture runner, which resumes the test with its result.
let emit, resume;

function request(step) {
  if (resume) throw Error('Await the previous browser operation first');
  return new Promise((resolve, reject) => {
    resume = (value, error) => error ? reject(Error(error)) : resolve(value);
    emit(step);
  });
}

export const command = (method, params = {}, session) => request({ method, params, session });
export const fixture = (action, value) => request({ action, value });
export const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function start(name, config) {
  const { run } = await import('./' + name + '-e2e.js');
  let fail;
  globalThis.nextStep = (value, error) => new Promise((resolve, reject) => {
    emit = resolve;
    fail = reject;
    const previous = resume;
    resume = null;
    if (previous) previous(value, error);
    else run(config).then(result => emit({ done: result ?? true }), error => fail(error));
  });
  return globalThis.nextStep();
}
