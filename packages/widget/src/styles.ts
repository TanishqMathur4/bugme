export const styles = `
* { box-sizing: border-box; font: inherit; color: inherit; }
.launcher, dialog { font: 16px/1.5 system-ui, sans-serif; }
.launcher { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; }
button { padding: 8px 16px; border: 1px solid #1d4ed8; border-radius: 8px; background: #1d4ed8; color: #fff; cursor: pointer; }
button.secondary { border-color: #6b7280; background: #fff; color: #111827; }
button:disabled { opacity: 0.6; cursor: default; }
:focus-visible { outline: 3px solid #93c5fd; outline-offset: 2px; }
dialog { width: min(440px, calc(100vw - 32px)); padding: 24px; border: 0; border-radius: 12px; background: #fff; color: #111827; }
dialog::backdrop { background: rgb(0 0 0 / 0.5); }
h2 { margin: 0 0 16px; font-size: 20px; font-weight: 600; }
label { display: block; margin-bottom: 4px; font-weight: 600; }
textarea { display: block; width: 100%; padding: 8px; border: 1px solid #6b7280; border-radius: 8px; background: #fff; resize: vertical; }
p { margin: 8px 0 0; }
.note { font-size: 14px; color: #4b5563; }
.screenshot { margin-top: 16px; }
.preview canvas { display: block; width: 100%; height: auto; max-height: 240px; object-fit: contain; margin: 8px 0; border: 1px solid #d1d5db; border-radius: 8px; background: #f3f4f6; }
.actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
[hidden] { display: none; }
`;
