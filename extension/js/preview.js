// This page is declared in manifest.sandbox and has no extension privileges.
// Accept one document from its embedding editor, then discard the receiver.
window.addEventListener('message', function render(event) {
  if (event.source !== parent || event.data?.type !== 'render-html' || typeof event.data.html !== 'string') return;
  window.removeEventListener('message', render);
  document.open();
  document.write(event.data.html);
  document.close();
});
