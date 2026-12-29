import {createHash, randomBytes} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const read = async file => readFile(file, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
});

// Generate independent credentials on each machine. Never print them to the console.
const env = await read('.dev.vars');
const owner = await read('.local/owner-code');
const sha = value => createHash('sha256').update(value).digest('hex');
if (env === undefined && owner === undefined) {
  const secret = randomBytes(32).toString('hex');
  const claim = randomBytes(32).toString('hex');
  await mkdir('.local', {recursive:true, mode:0o700});
  const options = {flag:'wx', mode:0o600};
  await writeFile('.local/owner-code', claim, options);
  await writeFile('.dev.vars', 'SITE_SECRET='+secret+'\nOWNER_HASH='+sha(claim)+'\n', options);
} else if (!owner || !env?.split(/\r?\n/).includes('OWNER_HASH='+sha(owner))) {
  throw Error('本地配置与站长凭据不匹配。请检查 .dev.vars 和 .local/owner-code。');
}
