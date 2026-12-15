// クリップボード・トースト通知機能

// ビット列を8ビット区切りでアンダースコア形式に変換
function formatBitsForClipboard(bits) {
  if (!bits || bits.length === 0) return '';
  
  const bitString = bits.join('');
  const chunks = [];
  
  for (let i = 0; i < bitString.length; i += 8) {
    chunks.push(bitString.slice(i, i + 8));
  }
  
  return chunks.join('_');
}

// トースト通知を表示
let toastTimer;
function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  i18n.assign(toast, 'textContent', message);
  toast.className = `toast ${type}`;
  toast.classList.add('show');
  
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('show');
  }, 3000);
}

// クリップボードにコピー
let clipboardVersion = 0;
async function copyToClipboard(text) {
  const version = ++clipboardVersion;
  if (!text) { showToast(i18n.t('copy.empty'), 'error'); return; }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    if (version !== clipboardVersion) return;
    // フォールバック: 古いブラウザ用
    const previous = document.activeElement;
    const textArea = document.createElement('textarea');
    try {
      textArea.value = text;
      document.body.appendChild(textArea);
      textArea.select();
      if (!document.execCommand('copy')) throw new Error('copy');
    } catch {
      showToast(i18n.t('copy.failed'), 'error');
      return;
    } finally {
      textArea.remove();
      previous?.focus({ preventScroll: true });
    }
  }
  if (version === clipboardVersion) showToast(i18n.t('copy.done'));
}

// Parse binary first; hexadecimal is the alternative representation.
function parseClipboardBytes(text) {
  try {
    return OtpCore.bitsToBytes(OtpCore.parseBits(text));
  } catch (e) {
    // Do not reinterpret a malformed binary string as hexadecimal.
    if (/^[01\s_,|\-]+$/.test(text)) throw e;
    return OtpCore.parseHex(text);
  }
}

async function pasteFromClipboard(successCallback, errorCallback) {
  if (!navigator.clipboard || !navigator.clipboard.readText) {
    fallbackPaste(successCallback, errorCallback);
    return;
  }
  let timer;
  let text;
  try {
    text = await Promise.race([
      navigator.clipboard.readText(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 2000); })
    ]);
  } catch {
    fallbackPaste(successCallback, errorCallback);
    return;
  } finally {
    clearTimeout(timer);
  }
  try {
    successCallback(parseClipboardBytes(text));
  } catch (e) {
    errorCallback(inputError(e.message));
  }
}

function fallbackPaste(successCallback, errorCallback) {
  errorCallback(i18n.t('paste.manual'));
}

function setupBitCopyButtons() {
  const sources = {
    copyPlaintextBits: () => encryptionState.plain,
    copyKeyBits: () => encryptionState.key || [],
    copyCipherBits: encryptionCipher,
    copyCiphertextBits: () => decryptionState.cipher,
    copyDecryptKeyBits: () => decryptionState.key || [],
    copyDecryptedBits: decryptionPlain
  };
  for (const [id, source] of Object.entries(sources)) {
    document.getElementById(id).addEventListener('click', () => {
      const bytes = source();
      copyToClipboard(formatBitsForClipboard(OtpCore.bytesToBits(bytes)));
    });
  }
  const targets = {
    pastePlaintextBits: bytes => {
      const decoded = OtpCore.decodeBytes(bytes);
      if (!decoded.valid) throw new Error('invalidUtf8');
      const check = OtpCore.validateText(decoded.text);
      if (!check.ok) throw new Error(inputError(check.reason, check));
      document.getElementById('plaintext').value = decoded.text;
      updatePlaintext();
    },
    pasteKeyBits: setEncryptionKey,
    pasteCiphertextBits: bytes => {
      if (bytes.length > OtpCore.MAX_BYTES) throw new Error('tooLong');
      document.getElementById('ciphertext').value = OtpCore.toHex(bytes);
      updateDecryptionInputs();
    },
    pasteDecryptKeyBits: bytes => {
      if (bytes.length !== decryptionState.cipher.length) throw new Error('lengthMismatch');
      document.getElementById('decryptKey').value = OtpCore.toHex(bytes);
      updateDecryptionInputs();
    }
  };
  // Ignore stale reads, fallback copies and notifications after a permission prompt.
  const cancel = () => { clipboardVersion++; };
  for (const id of ['plaintext', 'ciphertext', 'decryptKey']) {
    document.getElementById(id).addEventListener('input', cancel);
  }
  for (const id of ['generateKey', 'copyFromEncryption', 'generateDecryptKey']) {
    document.getElementById(id).addEventListener('click', cancel);
  }
  for (const [id, accept] of Object.entries(targets)) {
    document.getElementById(id).addEventListener('click', () => {
      const request = ++clipboardVersion;
      pasteFromClipboard(bytes => {
        if (request !== clipboardVersion) return;
        accept(bytes);
        showToast(i18n.t('paste.done'));
      }, message => {
        if (request === clipboardVersion) showToast(message, 'error');
      });
    });
  }
}
