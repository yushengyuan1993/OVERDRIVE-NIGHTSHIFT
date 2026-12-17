// 账号存档 · 前端纯逻辑隔离验证（覆盖提示 + 本地导出 + 凭证不写 URL）
// 不依赖浏览器与云端；模拟 localStorage / Blob，验证 UI 层判定逻辑。
// 用法：node tests/account-save-ui-logic.cjs
'use strict';
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`);
};

// --- 被测逻辑（与前端接入将使用的函数同源）---
const SAVE_KEYS = ['nightshift-career-v1','nightshift-garage-v1','nightshift-cup-v1','nightshift-record-v1','nightshift-trial-v1','nightshift-maps-v1'];
function exportLocal(memory) {
  const out = { format: 'overdrive-save-v1', exported_at: '2026-12-17T00:00:00Z', data: {} };
  for (const k of SAVE_KEYS) if (memory[k] !== undefined) out.data[k] = memory[k];
  return JSON.stringify(out);
}
function needsOverwritePrompt(localVersion, cloudVersion, cloudUpdatedAt) {
  // 仅当云端存在且与本地版本不同时提示；首次上传(local=0,cloud=0)不提示覆盖
  if (!cloudVersion || cloudVersion === 0) return false;
  return Number(localVersion) !== Number(cloudVersion);
}
function buildRpcCall(fn, params) {
  // RPC 参数走请求体；不拼进任何 URL
  const url = '/cloud/rpc/' + encodeURIComponent(fn);
  return { url, body: params };
}
function urlHasSecret(url, secret) { return url.includes(secret); }

// --- 验证 ---
const mem = {
  'nightshift-career-v1': JSON.stringify({ lv: 7, cash: 1200 }),
  'nightshift-garage-v1': JSON.stringify({ cars: ['a','b'] }),
  'nightshift-record-v1': JSON.stringify({ best: 12345 }),
  'unrelated-key': 'should-not-export',
};
const exported = exportLocal(mem);
const parsed = JSON.parse(exported);
check('本地导出包含全部 nightshift-* 键', ['nightshift-career-v1','nightshift-garage-v1','nightshift-record-v1'].every((k) => k in parsed.data));
check('本地导出排除无关键', !('unrelated-key' in parsed.data));
check('本地导出标记格式与版本', parsed.format === 'overdrive-save-v1' && !!parsed.exported_at);

check('首次上传（云端空）不提示覆盖', needsOverwritePrompt(0, 0, null) === false);
check('云端有存档且与本地版本不同 → 提示覆盖', needsOverwritePrompt(1, 2, '2026-12-17T10:00:00Z') === true);
check('云端与本地版本相同 → 不提示', needsOverwritePrompt(2, 2, '2026-12-17T10:00:00Z') === false);

const secret = 'AbCdEf123456_-abcDEF123456_-abcDEF123456_-xY';
const call = buildRpcCall('account_login', { p_account_no: 10000, p_access_code: secret });
check('凭证进入 RPC body', call.body.p_access_code === secret && call.body.p_access_code !== undefined);
check('凭证不出现在 URL', !urlHasSecret(call.url, secret) && !call.url.includes('access_code'));
const uploadCall = buildRpcCall('save_upload', { p_token: secret, p_payload: { x: 1 } });
check('会话令牌不出现在 URL', !urlHasSecret(uploadCall.url, secret) && Object.keys(uploadCall.body).includes('p_token'));

const failed = results.filter((x) => !x.ok);
console.log(`\n结果：${results.length - failed.length}/${results.length} 通过`);
console.log('边界：纯逻辑隔离验证；未连接浏览器/云端，真机覆盖弹窗与下载行为待浏览器验证。');
if (failed.length) process.exitCode = 1;
