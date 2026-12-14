import { assert, test, text } from './suite.js';

test('extension settings exclude math macros and clear legacy definitions', async () => {
  const manifest = await text('extension/manifest.json');
  const popup = await text('extension/popup.html');
  const popupScript = await text('extension/js/popup.js');
  const contentScript = await text('extension/js/content.js');
  const wasmBridge = await text('extension/js/wasm.js');
  const background = await text('extension/js/background.js');

  assert.doesNotMatch(manifest, /math-macros\.js/);
  assert.doesNotMatch(popup, /math-macro|Custom math macros/);
  assert.doesNotMatch(popupScript, /mathMacros|configureMathMacros/);
  assert.doesNotMatch(contentScript, /mathMacros|configureMathMacros/);
  assert.doesNotMatch(wasmBridge, /configureMathMacros|allocateMacroConfig/);
  assert.match(background, /chrome\.storage\.local\.remove\('mathMacros'\)/);
});

test('source-file interception has an independent persisted setting', async () => {
  const manifest = await text('extension/manifest.json');
  const popup = await text('extension/popup.html');
  const popupScript = await text('extension/js/popup.js');
  const sourceScript = await text('extension/js/source.js');

  assert.match(manifest, /declarativeNetRequestWithHostAccess/);
  assert.match(manifest, /"matches": \["file:\/\/\/\*"\]/);
  assert.match(manifest, /"js": \["js\/app\.js", "js\/browser\.js", "js\/wasm\.js", "js\/source-languages\.js", "js\/source\.js"\]/);
  assert.match(popup, /id="sourceViewer"/);
  assert.match(popupScript, /app\.settings\(/);
  assert.match(sourceScript, /app\.settings\(/);
  assert.match(sourceScript, /!state\.settings\.enabled \|\| !state\.settings\.sourceViewer/);
  assert.match(sourceScript, /url: viewerPage \? location\.hash\.slice\(1\) : location\.href/);
});
