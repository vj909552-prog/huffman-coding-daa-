const textInput = document.querySelector('#text-input');
const fileInput = document.querySelector('#file-input');
const compressedInput = document.querySelector('#compressed-input');
const notice = document.querySelector('#notice');
const tableBody = document.querySelector('#code-table');
let currentMode = 'text';
let downloadUrl;

function bytesToBase64(bytes) {
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function formatBytes(value) {
  return new Intl.NumberFormat().format(value);
}

function setNotice(message, type = 'error') {
  notice.textContent = message;
  notice.className = `notice ${type}`;
  notice.hidden = false;
}

function clearNotice() {
  notice.hidden = true;
  notice.textContent = '';
}

function setBusy(button, busy, label) {
  button.disabled = busy;
  if (!button.dataset.label) button.dataset.label = button.textContent.trim();
  button.textContent = busy ? label : button.dataset.label;
}

async function postData(route, bytes) {
  const response = await fetch(route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ data: bytesToBase64(bytes) }),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'The request could not be completed.');
  return payload;
}

function saveBytes(bytes, filename, mimeType = 'application/octet-stream') {
  if (downloadUrl) URL.revokeObjectURL(downloadUrl);
  downloadUrl = URL.createObjectURL(new Blob([bytes], { type: mimeType }));
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = filename;
  link.click();
}

function safeFilename(filename) {
  return filename.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 180) || 'compressed-file';
}

function updateTextCount() {
  document.querySelector('#text-count').textContent = `${formatBytes(textInput.value.length)} characters`;
}

function showCompression(result, sourceName) {
  const { stats } = result;
  document.querySelector('#empty-state').hidden = true;
  document.querySelector('#decompress-content').hidden = true;
  document.querySelector('#result-content').hidden = false;
  document.querySelector('#result-state').textContent = 'ANALYSIS COMPLETE';
  document.querySelector('#original-size').textContent = formatBytes(stats.original_bytes);
  document.querySelector('#compressed-size').textContent = formatBytes(stats.compressed_bytes);
  document.querySelector('#saved-percent').textContent = `${stats.saved_percent.toFixed(1)}%`;
  document.querySelector('#ratio-label').textContent = `compression ratio ${stats.ratio.toFixed(3)}`;
  const fill = stats.original_bytes
    ? Math.max(0, Math.min(100, stats.compressed_bytes / stats.original_bytes * 100))
    : 0;
  document.querySelector('#size-fill').style.width = `${fill}%`;
  document.querySelector('#size-difference').textContent =
    stats.saved_percent >= 0
      ? `${formatBytes(stats.original_bytes - stats.compressed_bytes)} bytes saved`
      : `${formatBytes(stats.compressed_bytes - stats.original_bytes)} bytes added`;
  document.querySelector('#compress-time').textContent = `${result.compress_ms.toFixed(2)} ms`;
  document.querySelector('#decompress-time').textContent = `${result.decompress_ms.toFixed(2)} ms`;
  document.querySelector('#verified-state').textContent = result.verified
    ? '✓ LOSSLESS CHECK PASSED'
    : '! LOSSLESS CHECK FAILED';

  tableBody.replaceChildren();
  if (!result.codes.length) {
    const row = tableBody.insertRow();
    row.className = 'table-empty';
    const cell = row.insertCell();
    cell.colSpan = 5;
    cell.textContent = 'No symbols in the empty input.';
  }
  for (const item of result.codes) {
    const row = tableBody.insertRow();
    const values = [item.label, `0x${item.byte.toString(16).padStart(2, '0')}`, formatBytes(item.frequency), item.code, item.code.length];
    for (const value of values) {
      const cell = row.insertCell();
      cell.textContent = value;
    }
  }
  document.querySelector('#symbol-count').textContent = `${result.codes.length} DISTINCT SYMBOL${result.codes.length === 1 ? '' : 'S'} · ALL SHOWN`;
  const button = document.querySelector('#download-compressed');
  button.hidden = false;
  button.onclick = () => saveBytes(base64ToBytes(result.compressed), `${safeFilename(sourceName)}.huff`);
  document.querySelector('#result-state').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

async function compress() {
  const button = document.querySelector('#compress-button');
  clearNotice();
  setBusy(button, true, 'Compressing…');
  try {
    let data;
    let name = 'text-input';
    if (currentMode === 'text') {
      data = new TextEncoder().encode(textInput.value);
    } else {
      if (!fileInput.files.length) throw new Error('Choose a file to compress first.');
      const file = fileInput.files[0];
      data = new Uint8Array(await file.arrayBuffer());
      name = file.name;
    }
    const result = await postData('/api/compress', data);
    showCompression(result, name);
    setNotice('Compression complete. The original bytes were restored successfully for verification.', 'success');
  } catch (error) {
    setNotice(error.message);
  } finally {
    setBusy(button, false);
  }
}

async function decompress() {
  const button = document.querySelector('#decompress-button');
  clearNotice();
  setBusy(button, true, 'Restoring…');
  try {
    if (!compressedInput.files.length) throw new Error('Choose a .huff file to decompress first.');
    const file = compressedInput.files[0];
    const result = await postData('/api/decompress', new Uint8Array(await file.arrayBuffer()));
    const restored = base64ToBytes(result.data);
    document.querySelector('#empty-state').hidden = true;
    document.querySelector('#result-content').hidden = true;
    document.querySelector('#decompress-content').hidden = false;
    document.querySelector('#result-state').textContent = 'RESTORE COMPLETE';
    document.querySelector('#restored-size').textContent = `${formatBytes(result.bytes)} bytes restored`;
    document.querySelector('#restore-time').textContent = `${result.decompress_ms.toFixed(2)} ms`;
    const preview = new TextDecoder().decode(restored);
    const previewWrap = document.querySelector('#preview-wrap');
    const isText = !preview.includes('\u0000') && !preview.includes('\uFFFD');
    previewWrap.hidden = !isText;
    if (isText) document.querySelector('#restored-preview').textContent = preview.slice(0, 4000);
    const buttonDownload = document.querySelector('#download-restored');
    buttonDownload.hidden = false;
    const originalName = file.name.replace(/\.huff$/i, '') || 'restored-file';
    buttonDownload.onclick = () => saveBytes(restored, safeFilename(originalName));
    setNotice('Decompression complete. The restored file is ready to download.', 'success');
  } catch (error) {
    setNotice(error.message);
  } finally {
    setBusy(button, false);
  }
}

function selectMode(mode) {
  currentMode = mode;
  const textSelected = mode === 'text';
  document.querySelector('#text-mode').classList.toggle('active', textSelected);
  document.querySelector('#text-mode').setAttribute('aria-selected', String(textSelected));
  document.querySelector('#file-mode').classList.toggle('active', !textSelected);
  document.querySelector('#file-mode').setAttribute('aria-selected', String(!textSelected));
  document.querySelector('#text-input-area').hidden = !textSelected;
  document.querySelector('#file-input-area').hidden = textSelected;
  clearNotice();
}

document.querySelector('#text-mode').addEventListener('click', () => selectMode('text'));
document.querySelector('#file-mode').addEventListener('click', () => selectMode('file'));
document.querySelector('#compress-button').addEventListener('click', compress);
document.querySelector('#decompress-button').addEventListener('click', decompress);
textInput.addEventListener('input', updateTextCount);
document.querySelector('#load-sample').addEventListener('click', async () => {
  try {
    const response = await fetch('/sample.txt');
    if (!response.ok) throw new Error('Could not load the sample text.');
    textInput.value = await response.text();
    updateTextCount();
  } catch (error) {
    setNotice(error.message);
  }
});
fileInput.addEventListener('change', () => {
  document.querySelector('#file-selection').textContent = fileInput.files[0]
    ? `${fileInput.files[0].name} · ${formatBytes(fileInput.files[0].size)} bytes`
    : 'No file selected';
});
updateTextCount();
