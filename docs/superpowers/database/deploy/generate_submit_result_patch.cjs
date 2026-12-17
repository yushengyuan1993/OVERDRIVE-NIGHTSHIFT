// node docs/superpowers/database/deploy/generate_submit_result_patch.cjs
// 从本地 002 资产与 git HEAD 基线生成可审阅的 submit_result 部署 SQL 与回滚 SQL。
// 只生成文件，不连接数据库、不执行 SQL、不部署、不提交。
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const root = path.resolve(__dirname, '..');
const project = path.resolve(root, '..', '..', '..');
const srcPath = path.join(root, '002_rpc_functions.sql');
const deployPath = path.join(__dirname, 'submit_result_20261217_lock_recheck.sql');
const rollbackPath = path.join(root, 'rollback', 'submit_result_20261217_pre_lock_recheck.sql');

const sig = 'submit_result(UUID, TEXT, BIGINT, TEXT, INTEGER, TEXT, JSONB)';
const header = (title, notes) => [
  `-- ${title}`,
  '-- 本文件由 generate_submit_result_patch.cjs 从可重建资产生成，供人工审阅后按函数逐条执行。',
  '-- 注意：函数体内单行注释已剔除，避免整行 -- 注释压缩时吞掉函数体。',
  '-- 执行前后 owner/ACL/SECURITY DEFINER/search_path 不变，无需重新 GRANT。',
  ...notes.map(l => '-- ' + l),
  ''
].join('\n');

function extractFunction(sql) {
  const cleaned = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
  const start = cleaned.indexOf('CREATE OR REPLACE FUNCTION submit_result(');
  if (start < 0) throw new Error('未找到 submit_result 定义');
  const endMark = '$$;';
  const end = cleaned.indexOf(endMark, start);
  if (end < 0) throw new Error('未找到函数结束标记');
  return cleaned.slice(start, end + endMark.length).trim();
}

const current = fs.readFileSync(srcPath, 'utf8');
const before = cp.execFileSync('git', ['show', 'HEAD:docs/superpowers/database/002_rpc_functions.sql'],
  {cwd: project, encoding: 'utf8'});

const grants = [
  `REVOKE EXECUTE ON FUNCTION ${sig} FROM PUBLIC;`,
  `GRANT EXECUTE ON FUNCTION ${sig} TO authenticated, anon;`
];

const deployFn = extractFunction(current);
const rollbackFn = extractFunction(before);
if (deployFn === rollbackFn) throw new Error('部署版与回滚版相同，未检测到变更');
const priorCheck = /SELECT \* INTO prior FROM submissions WHERE submission_id = p_submission_id/g;
const deployChecks = (deployFn.match(priorCheck) || []).length;
const rollbackChecks = (rollbackFn.match(priorCheck) || []).length;
if (deployChecks !== 3 || rollbackChecks !== 2) {
  throw new Error(`幂等复查分支数异常：部署 ${deployChecks}、回滚 ${rollbackChecks}（应为 3/2）`);
}

fs.writeFileSync(deployPath, header('部署：submit_result 锁后幂等复查（#9，未执行）', [
  '目标：相同 submission_id 并发请求在持锁方提交后返回首次结果，不再误报 TOKEN_CONSUMED。',
  '验证：隔离 PostgreSQL 18 真实并发 6/6 通过（修复前 4/6，2 项失败已复现）。',
  '状态：仅生成，未部署到任何云端/生产库。'
]));
fs.appendFileSync(deployPath, '\n' + deployFn + '\n' + grants.join('\n') + '\n');

fs.writeFileSync(rollbackPath, header('回滚：恢复 submit_result 至锁后幂等复查修复前', [
  '适用：#9 部署后出现兼容性问题时，恢复为 git HEAD 基线版本。',
  '来源：git HEAD:docs/superpowers/database/002_rpc_functions.sql 提取的函数定义。',
  '注意：本版仍含 ON CONFLICT 一致性校验与 FOR UPDATE 行锁，仅不含锁后幂等复查。'
]));
fs.appendFileSync(rollbackPath, '\n' + rollbackFn + '\n' + grants.join('\n') + '\n');

console.log('生成：', path.relative(project, deployPath));
console.log('生成：', path.relative(project, rollbackPath));
console.log('幂等复查分支数：部署', deployChecks, '回滚', rollbackChecks, '（预期 3/2）');
