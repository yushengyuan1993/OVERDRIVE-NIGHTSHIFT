// node tests/daily-challenge.cjs
// 每日挑战客户端逻辑的隔离测试：从 overdrive.html 抽取云模块 IIFE，
// 在最小 DOM / SDK / localStorage stub 下验证资格、持久化与显示口径。
// 不访问网络、不访问云数据库、不生成构建产物。
const assert = require('assert').strict;
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const html = fs.readFileSync(path.join(__dirname, '../overdrive.html'), 'utf8');
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const cloudSrc = scripts.find(s => s.includes('每日挑战云端模块'));
assert(cloudSrc, '未找到云模块脚本');

// 在 IIFE 结束前注入导出，拿到内部函数与可变状态（仅测试期生效，不改源文件）。
const inject = `globalThis.__od={
  submitRecord, onFinish, fatalSubmitError, resultMessage, fmt,
  queueAdd, queueRemove, readQueue, writeQueue, pruneQueue,
  setCtx:o=>{ if('cloud' in o)cloud=o.cloud; if('ready' in o)ready=o.ready;
              if('today' in o)today=o.today; if('pending' in o)pending=o.pending; }
};`;
const at = cloudSrc.lastIndexOf('})();');
assert(at > 0, '未找到 IIFE 结尾');
const runnable = cloudSrc.slice(0, at) + inject + cloudSrc.slice(at);

function makeEl() {
  return {
    textContent: '', hidden: false, disabled: false, open: false, className: '',
    onclick: null, children: [],
    replaceChildren() { this.children = []; },
    append(...x) { this.children.push(...x); },
    showModal() { this.open = true; },
    close() { this.open = false; }
  };
}

function makeEnv({storageThrows = false, rpcImpl = null} = {}) {
  const els = new Map();
  const el = id => { if (!els.has(id)) els.set(id, makeEl()); return els.get(id); };
  const calls = [];
  const store = new Map();
  const localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { if (storageThrows) throw new Error('QuotaExceeded'); store.set(k, String(v)); }
  };
  const cloud = {
    database: {
      rpc(name, params) {
        calls.push({name, params});
        return rpcImpl ? rpcImpl(name, params) : Promise.resolve({data: null, error: null});
      },
      from() { throw new Error('not used in these tests'); }
    }
  };
  const after = [];
  const sandbox = {
    console: {warn() {}, info() {}, error() {}},
    document: {
      getElementById: el,
      createElement: () => makeEl(),
      addEventListener() {},
      head: {appendChild() {}},
      readyState: 'loading'
    },
    window: {
      WorkBuddyCloud: {createWorkBuddyCloud: () => cloud},
      addEventListener() {},
      crypto: {getRandomValues: a => { a[0] = 1; return a; }},
      OD: {_afterChallenge: m => after.push(m)}
    },
    localStorage,
    crypto: {getRandomValues: a => { a[0] = 1; return a; }, randomUUID: () => '11111111-1111-4111-8111-111111111111'},
    Uint8Array, setTimeout: () => 0, clearTimeout() {},
    Date, Math, JSON, RegExp, String, Number, Array, Object, isFinite, Promise
  };
  vm.createContext(sandbox);
  vm.runInContext(runnable, sandbox);
  const od = sandbox.__od;
  od.setCtx({cloud, ready: true});
  return {od, el, calls, after, store, cloud};
}

const rec = (over = {}) => ({
  submission_id: 's1', challenge_id: 3, player_key: 'abcdef0123456789',
  token: 'OLDTOKEN', time_ms: 55123, map_code: 'R1-000LFVI',
  samples: [[0, 0, 0, 0], [55123, 0, 0, 0]], created_at: Date.now(), ...over
});

function test(label, fn) { fn(); console.log('  ok -', label); }
async function atest(label, fn) { await fn(); console.log('  ok -', label); }

(async () => {
  console.log('每日挑战客户端逻辑隔离测试');

  // 1. 资格规则：凭证类业务错误不得触发 claim_entry 重领，直接失败。
  for (const code of ['TOKEN_EXPIRED', 'INVALID_TOKEN', 'TOKEN_CONSUMED']) {
    await atest(`${code} 不重领凭证补交旧圈`, async () => {
      const env = makeEnv({rpcImpl: (name) => name === 'submit_result'
        ? Promise.resolve({data: null, error: new Error(code)})
        : Promise.resolve({data: {token: 'NEW'}, error: null})});
      let msg = null;
      try { await env.od.submitRecord(rec()); } catch (e) { msg = e.message; }
      assert.equal(msg, code, `${code} 应直接抛出`);
      assert.equal(env.calls.length, 1, `${code} 应只调用一次 RPC`);
      assert.equal(env.calls[0].name, 'submit_result', `${code} 不得调用 claim_entry`);
    });
  }

  // 2. 幂等重试：网络层错误保留原 submission_id/token，可由上层重试拿到首次结果。
  await atest('网络错误重试保持原 submission_id 与原 token', async () => {
    const env = makeEnv({rpcImpl: () => Promise.resolve({data: null, error: new Error('network down')})});
    try { await env.od.submitRecord(rec()); } catch (e) {}
    assert.equal(env.calls.length, 1);
    assert.equal(env.calls[0].params.p_submission_id, 's1');
    assert.equal(env.calls[0].params.p_token, 'OLDTOKEN');
  });

  // 3. fatalSubmitError 识别凭证类错误为不可恢复。
  test('fatalSubmitError 覆盖凭证类错误', () => {
    for (const c of ['TOKEN_EXPIRED', 'INVALID_TOKEN', 'TOKEN_CONSUMED',
                     'RULE_VERSION_MISMATCH', 'SUBMISSION_ID_CONFLICT', 'SAMPLES_NONMONOTONIC']) {
      assert(makeEnv().od.fatalSubmitError(c), c);
    }
    assert(!makeEnv().od.fatalSubmitError('network down'));
    assert(!makeEnv().od.fatalSubmitError('timeout'));
  });

  // 4. 时间格式边界 mm:ss.mmm。
  test('时间格式边界', () => {
    const {od} = makeEnv();
    assert.equal(od.fmt(0), '00:00.000');
    assert.equal(od.fmt(55123), '00:55.123');
    assert.equal(od.fmt(59999), '00:59.999');
    assert.equal(od.fmt(60000), '01:00.000');
    assert.equal(od.fmt(NaN), '—');
    assert.equal(od.fmt(-5), '00:00.000');
  });

  // 5. 结果消息。
  test('结果消息', () => {
    const {od} = makeEnv();
    assert.match(od.resultMessage({status: 'rejected'}), /未计入排行榜/);
    assert.match(od.resultMessage({status: 'accepted', rank: 3}), /第 3 名/);
    assert.match(od.resultMessage(null), /已提交/);
  });

  // 6. 队列按 submission_id 去重。
  test('队列按 submission_id 去重', () => {
    const {od} = makeEnv();
    od.queueAdd(rec());
    od.queueAdd(rec({time_ms: 52000}));
    assert.equal(od.readQueue().length, 1);
    assert.equal(od.readQueue()[0].time_ms, 52000);
  });

  // 7. 存储失败返回 saved=false。
  test('存储失败返回 saved=false', () => {
    const r = makeEnv({storageThrows: true}).od.queueAdd(rec());
    assert.equal(r.saved, false);
  });

  // 8. 持久化失败 + 网络错误：提示不得声称已保存。
  await (async () => {
    const env = makeEnv({
      storageThrows: true,
      rpcImpl: () => Promise.resolve({data: null, error: new Error('network down')})
    });
    env.od.setCtx({ready: true, today: {id: 3, version: 1}, pending: {
      submission_id: 's1', player_key: 'abcdef0123456789', token: 'OLDTOKEN'
    }});
    await env.od.onFinish({timeMs: 55123, mapCode: 'R1-000LFVI', samples: [[0,0,0,0],[55123,0,0,0]]});
    const joined = env.after.join(' ');
    assert(!/已在本机保存/.test(joined), '存储失败不应声称已保存');
    assert(/未能保存/.test(joined), '应明确告知未能保存');
    console.log('  ok - 持久化失败不误报“已保存”');
  })();

  console.log('全部客户端隔离测试通过');
})().catch(e => { console.error('FAIL', e); process.exitCode = 1; });
