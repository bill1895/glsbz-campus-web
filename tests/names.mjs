import test from 'node:test';
import assert from 'node:assert/strict';
import {username} from '../server/security.mjs';

test('昵称不设保留词，也不拦截以这些词开头的名字',()=>{
 for(const word of ['admin','administrator','system','glsbz','管理员','站长','官方','校园管理','访客','游客']){
  for(const label of [word,word+'01'])assert.deepEqual(username(label),{label,canonical:label});
 }
});

test('昵称仍按原规则归一化并检查长度和字符',()=>{
 assert.deepEqual(username('  AdMiN  '),{label:'AdMiN',canonical:'admin'});
 assert.equal(username('ａｄｍｉｎ').canonical,'admin');
 for(const invalid of ['',null,'a','admin!','a'.repeat(17)])assert.throws(()=>username(invalid));
});
