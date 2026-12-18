const controls = document.querySelectorAll('.demo-controls button');
const output = document.querySelector('#demo-code');
const status = document.querySelector('#copy-status');
controls.forEach((button) => {
  button.addEventListener('click', () => {
    controls.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    output.textContent = button.dataset.locator;
    status.textContent = '';
  });
});
document.querySelector('#copy-demo').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(output.textContent);
    status.textContent = 'Copied to clipboard.';
  } catch {
    status.textContent = 'Copy unavailable. Select the locator text to copy it.';
  }
});
